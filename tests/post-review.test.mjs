import "./git-env.mjs";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { makeGh } from "../scripts/lib/cli.mjs";
import { buildReview, changedLines, main, parsePatch, postReview, validateInput } from "../scripts/post-review.mjs";

const SHA = "a".repeat(40);

const PATCH = [
  "@@ -1,4 +1,5 @@",
  " keep one",
  "-removed",
  "+added one",
  "+added two",
  " keep two",
  "@@ -20,2 +30,3 @@",
  " ctx",
  "+late add",
  " tail",
  "\\ No newline at end of file",
].join("\n");

const input = (over = {}) => ({
  repo: "owner/name",
  pr: 12,
  commit: SHA,
  verdict: "must-fix",
  reviewer: "agent",
  summary: "Looks risky.",
  comments: [],
  ...over,
});

// A fake gh: answers the three calls the script makes and records the rest.
function fakeGh({ head = SHA, files = [{ filename: "src/a.js", patch: PATCH }], pages = null } = {}) {
  const calls = [];
  const runner = (_cmd, args) => {
    calls.push(args);
    if (args[0] === "pr" && args[1] === "view") return { code: 0, out: JSON.stringify({ headRefOid: head }), err: "" };
    if (args[0] === "api" && args[1].endsWith("/files")) {
      return { code: 0, out: pages ?? JSON.stringify(files), err: "" };
    }
    if (args[0] === "api" && args[1].endsWith("/reviews")) {
      const file = args[args.indexOf("--input") + 1];
      calls.posted = JSON.parse(readFileSync(file, "utf8"));
      return { code: 0, out: JSON.stringify({ html_url: "https://example.com/r/1" }), err: "" };
    }
    return { code: 1, out: "", err: "unexpected" };
  };
  return { gh: makeGh(runner), calls };
}

test("parsePatch keeps added and context lines, drops deleted ones, handles several hunks", () => {
  const set = parsePatch(PATCH);
  assert.deepEqual([...set], [1, 2, 3, 4, 30, 31, 32]);
  assert.equal(set.has(5), false);
});

test("parsePatch of an empty or missing patch is empty", () => {
  assert.equal(parsePatch("").size, 0);
  assert.equal(parsePatch(undefined).size, 0);
});

test("postReview reads every files page printed back to back", () => {
  const pages = '[{"filename":"src/a.js","patch":"@@ -1,0 +1,1 @@\\n+x ] [ y"}]\n[{"filename":"src/b.js","patch":"@@ -1,0 +1,1 @@\\n+y"}]';
  const { gh, calls } = fakeGh({ pages });
  const res = postReview(input({ comments: [{ path: "src/b.js", line: 1, severity: "must-fix", body: "On the second page." }] }), { gh, dryRun: true });
  assert.equal(res.status, "ok");
  assert.equal(res.payload.comments.length, 1);
  assert.equal(res.payload.comments[0].path, "src/b.js");
  assert.equal(calls.some((a) => a.includes("--method")), false);
});

test("postReview refuses truncated files JSON instead of reviewing a partial list", () => {
  const { gh, calls } = fakeGh({ pages: '[{"filename":"src/a.js","patch":"@@ -1,0 +1,1 @@\\n+x"' });
  assert.throws(() => postReview(input(), { gh, dryRun: true }), /stops half way/);
  assert.equal(calls.some((a) => a.includes("--method")), false);
});

test("a comment inside the diff stays a line comment with a severity prefix", () => {
  const { payload, moved } = buildReview(
    input({ comments: [{ path: "src/a.js", line: 3, severity: "must-fix", body: "Wrong." }] }),
    changedLines([{ filename: "src/a.js", patch: PATCH }]),
  );
  assert.equal(moved.length, 0);
  assert.deepEqual(payload.comments, [{ path: "src/a.js", line: 3, side: "RIGHT", body: "**must-fix** Wrong." }]);
  assert.equal(payload.event, "COMMENT");
  assert.equal(payload.commit_id, SHA);
});

test("a moved finding with several paragraphs stays inside its list item", () => {
  const body = "**Problem:** wrong.\n\n**Fix:**\n\n```suggestion\nconst x = 1;\n```";
  const { payload } = buildReview(
    input({ comments: [{ path: "src/other.js", line: 1, severity: "should-fix", body }] }),
    changedLines([{ filename: "src/a.js", patch: PATCH }]),
  );
  // Markdown ends a list item at an unindented line; every later line of the body must be indented under the bullet.
  assert.match(payload.body, /- \*\*should-fix\*\* `src\/other\.js:1`: \*\*Problem:\*\* wrong\.\n\n  \*\*Fix:\*\*\n\n  ```suggestion\n  const x = 1;\n  ```/);
});

test("a comment outside the diff moves into the summary and still counts", () => {
  const { payload, moved } = buildReview(
    input({
      comments: [
        { path: "src/a.js", line: 3, severity: "must-fix", body: "In." },
        { path: "src/a.js", line: 99, severity: "should-fix", body: "Out of range." },
        { path: "src/other.js", line: 1, severity: "nit", body: "Not in the change." },
      ],
    }),
    changedLines([{ filename: "src/a.js", patch: PATCH }]),
  );
  assert.equal(moved.length, 2);
  assert.equal(payload.comments.length, 1);
  const [outside, nits] = payload.body.split("### Nits");
  assert.match(outside, /### Findings outside the changed lines/);
  assert.match(outside, /`src\/a\.js:99`/);
  assert.doesNotMatch(outside, /`src\/other\.js:1`/);
  assert.match(nits, /`src\/other\.js:1`/);
  assert.match(payload.body, /1 must fix, 1 should fix, 1 nit\b/);
});

test("a multi-line comment carries start_line and start_side", () => {
  const { payload } = buildReview(
    input({ comments: [{ path: "src/a.js", line: 4, startLine: 2, severity: "should-fix", body: "Range." }] }),
    changedLines([{ filename: "src/a.js", patch: PATCH }]),
  );
  assert.deepEqual(payload.comments[0], { path: "src/a.js", line: 4, side: "RIGHT", start_line: 2, start_side: "RIGHT", body: "**should-fix** Range." });
});

test("a range that crosses a gap between hunks moves to the summary", () => {
  const { payload, moved } = buildReview(
    input({ comments: [{ path: "src/a.js", line: 31, startLine: 3, severity: "should-fix", body: "Spans hunks." }] }),
    changedLines([{ filename: "src/a.js", patch: PATCH }]),
  );
  assert.equal(moved.length, 1);
  assert.equal(payload.comments.length, 0);
  assert.match(payload.body, /### Findings outside the changed lines/);
});

test("a single-line comment does not carry start_line", () => {
  const { payload } = buildReview(
    input({ comments: [{ path: "src/a.js", line: 3, startLine: 3, severity: "should-fix", body: "One." }] }),
    changedLines([{ filename: "src/a.js", patch: PATCH }]),
  );
  assert.equal("start_line" in payload.comments[0], false);
});

test("a nit on a changed line goes under the Nits heading and never becomes an inline comment", () => {
  const { payload, moved } = buildReview(
    input({
      comments: [
        { path: "src/a.js", line: 3, severity: "must-fix", body: "Wrong." },
        { path: "src/a.js", line: 4, severity: "nit", body: "Rename this." },
      ],
    }),
    changedLines([{ filename: "src/a.js", patch: PATCH }]),
  );
  assert.deepEqual(payload.comments, [{ path: "src/a.js", line: 3, side: "RIGHT", body: "**must-fix** Wrong." }]);
  assert.equal(moved.length, 1);
  assert.match(payload.body, /### Nits\n\n- \*\*nit\*\* `src\/a\.js:4`: Rename this\./);
  assert.match(payload.body, /1 must fix, 0 should fix, 1 nit\b/);
});

test("a should-fix on a changed line stays an inline thread", () => {
  const { payload, moved } = buildReview(
    input({ comments: [{ path: "src/a.js", line: 3, severity: "should-fix", body: "Tighten this." }] }),
    changedLines([{ filename: "src/a.js", patch: PATCH }]),
  );
  assert.equal(moved.length, 0);
  assert.deepEqual(payload.comments, [{ path: "src/a.js", line: 3, side: "RIGHT", body: "**should-fix** Tighten this." }]);
  assert.doesNotMatch(payload.body, /### Nits/);
});

test("a review of only nits is valid and posts no inline comments", () => {
  const only = input({
    verdict: "ready",
    comments: [
      { path: "src/a.js", line: 3, severity: "nit", body: "Tidy one." },
      { path: "src/a.js", line: 4, severity: "nit", body: "Tidy two." },
    ],
  });
  assert.deepEqual(validateInput(only), []);
  const { gh, calls } = fakeGh();
  const res = postReview(only, { gh });
  assert.equal(res.status, "ok");
  assert.deepEqual(calls.posted.comments, []);
  assert.match(calls.posted.body, /### Nits\n\n- \*\*nit\*\* `src\/a\.js:3`: Tidy one\.\n- \*\*nit\*\* `src\/a\.js:4`: Tidy two\./);
  assert.match(calls.posted.body, /0 must fix, 0 should fix, 2 nits/);
  assert.match(calls.posted.body, /pdz-verdict: ready/);
});

test("nits do not take inline slots from findings that need a thread", () => {
  const patch = `@@ -1,0 +1,55 @@\n${Array.from({ length: 55 }, (_, i) => `+l${i}`).join("\n")}`;
  const comments = [
    ...Array.from({ length: 50 }, (_, i) => ({ path: "a.js", line: i + 1, severity: "should-fix", body: `s${i}` })),
    ...Array.from({ length: 5 }, (_, i) => ({ path: "a.js", line: i + 51, severity: "nit", body: `n${i}` })),
  ];
  const { payload, moved } = buildReview(input({ comments }), changedLines([{ filename: "a.js", patch }]));
  assert.equal(payload.comments.length, 50);
  assert.equal(payload.comments.every((c) => c.body.startsWith("**should-fix**")), true);
  assert.equal(moved.length, 5);
  assert.doesNotMatch(payload.body, /### More findings/);
  const nits = payload.body.split("### Nits")[1];
  assert.equal(nits.match(/^- \*\*nit\*\* `a\.js:\d+`/gm).length, 5);
  assert.match(payload.body, /0 must fix, 50 should fix, 5 nits/);
});

test("more than 50 inline comments: the least severe overflow into More findings", () => {
  const patch = `@@ -1,0 +1,60 @@\n${Array.from({ length: 60 }, (_, i) => `+l${i}`).join("\n")}`;
  const sev = (i) => (i < 5 ? "must-fix" : "should-fix");
  // Reverse the order so severity ranking, not input order, decides what is kept.
  const comments = Array.from({ length: 60 }, (_, i) => ({ path: "a.js", line: i + 1, severity: sev(i), body: `c${i}` })).reverse();
  const { payload, moved } = buildReview(input({ comments }), changedLines([{ filename: "a.js", patch }]));
  assert.equal(payload.comments.length, 50);
  assert.equal(moved.length, 10);
  assert.equal(payload.comments.filter((c) => c.body.startsWith("**must-fix**")).length, 5);
  assert.equal(payload.comments.filter((c) => c.body.startsWith("**should-fix**")).length, 45);
  const more = payload.body.split("### More findings")[1];
  assert.equal(more.match(/^- \*\*should-fix\*\* `a\.js:\d+`/gm).length, 10);
  assert.match(payload.body, /5 must fix, 55 should fix, 0 nits/);
  assert.doesNotMatch(payload.body, /Findings outside the changed lines/);
});

test("the body ends with the verdict marker", () => {
  const { payload } = buildReview(input({ verdict: "ready", reviewer: "bot" }), new Map());
  assert.ok(payload.body.startsWith("Looks risky."));
  assert.match(payload.body, /0 must fix, 0 should fix, 0 nits/);
  assert.ok(payload.body.trimEnd().endsWith(`<!-- pdz-verdict: ready sha=${SHA} reviewer=bot -->`));
});

test("postReview posts one COMMENT review through a temp file", () => {
  const { gh, calls } = fakeGh();
  const res = postReview(input({ comments: [{ path: "src/a.js", line: 3, severity: "must-fix", body: "Wrong." }] }), { gh });
  assert.equal(res.status, "ok");
  assert.equal(calls.posted.event, "COMMENT");
  assert.equal(calls.posted.comments.length, 1);
  const post = calls.find((a) => a.includes("--method"));
  assert.deepEqual(post.slice(0, 4), ["api", "repos/owner/name/pulls/12/reviews", "--method", "POST"]);
});

test("dry run prints the payload and posts nothing", () => {
  const { gh, calls } = fakeGh();
  const res = postReview(input(), { gh, dryRun: true });
  assert.equal(res.status, "ok");
  assert.ok(res.payload.body.includes("pdz-verdict"));
  assert.equal(calls.some((a) => a.includes("--method")), false);
});

test("a stale head is refused and nothing is posted", () => {
  const { gh, calls } = fakeGh({ head: "b".repeat(40) });
  const res = postReview(input(), { gh });
  assert.equal(res.status, "blocked");
  assert.match(res.reasons[0], /head is now b{40}/);
  assert.equal(calls.some((a) => a.includes("--method")), false);
});

test("a bad verdict, a missing sha and an empty summary are refused", () => {
  assert.ok(validateInput(input({ verdict: "approved" })).some((e) => /verdict/.test(e)));
  assert.ok(validateInput(input({ commit: "abc" })).some((e) => /commit/.test(e)));
  assert.ok(validateInput(input({ commit: undefined })).some((e) => /commit/.test(e)));
  assert.ok(validateInput(input({ summary: "  " })).some((e) => /summary/.test(e)));
  const { gh, calls } = fakeGh();
  const res = postReview(input({ verdict: "approved" }), { gh });
  assert.equal(res.status, "usage");
  assert.equal(calls.length, 0);
});

test("a good input has no errors; bad comment fields are named", () => {
  assert.deepEqual(validateInput(input({ comments: [{ path: "a", line: 1, severity: "nit", body: "x" }] })), []);
  const errs = validateInput(input({ comments: [{ path: "a", line: 0, severity: "huge", body: "" }] }));
  assert.equal(errs.length, 3);
});

test("a summary or comment body with a control character or a tab after a letter is refused with its line and character", () => {
  const summary = validateInput(input({ summary: "line one\nline two \u0007" }));
  assert.ok(summary.some((e) => /"summary"/.test(e) && /line 2/.test(e) && /U\+0007/.test(e)));
  const tab = validateInput(input({ comments: [{ path: "a", line: 1, severity: "nit", body: "ok\nfoo\tbar" }] }));
  assert.ok(tab.some((e) => /comments\[0\]\.body/.test(e) && /line 2/.test(e) && /tab after a letter/.test(e)));
  const form = validateInput(input({ comments: [{ path: "a", line: 1, severity: "nit", body: "bad\u000c" }] }));
  assert.ok(form.some((e) => /U\+000C/.test(e)));
  const back = validateInput(input({ comments: [{ path: "a", line: 1, severity: "nit", body: "bad\u0008" }] }));
  assert.ok(back.some((e) => /U\+0008/.test(e)));
});

test("a summary and comment body with backticks, a leading tab and newlines are accepted", () => {
  const clean = input({
    summary: "See `pdz post-comment`:\n\tindented",
    comments: [{ path: "a", line: 1, severity: "nit", body: "`base_url` and `thinking`\n\n\tcode" }],
  });
  assert.deepEqual(validateInput(clean), []);
});

test("main exits 64 on an invalid review file", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pdz-pr-"));
  try {
    const file = join(dir, "review.json");
    writeFileSync(file, JSON.stringify(input({ verdict: "nope" })));
    const write = process.stdout.write;
    process.stdout.write = () => true;
    try {
      assert.equal(await main(["--input", file, "--dry-run"]), 64);
    } finally {
      process.stdout.write = write;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
