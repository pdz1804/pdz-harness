import "./git-env.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { makeGh } from "../scripts/lib/cli.mjs";
import { checkText } from "../scripts/lib/text-check.mjs";
import { main, postComment } from "../scripts/post-comment.mjs";

function withFile(text, fn) {
  const dir = mkdtempSync(join(tmpdir(), "pdz-post-"));
  try {
    const file = join(dir, "comment.md");
    writeFileSync(file, text, "utf8");
    return fn(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// A fake gh: records the POSTed body and answers the re-read with what was posted unless a test overrides it.
function fakeGh({ rereadBody, id = 77 } = {}) {
  const calls = [];
  const state = {};
  const runner = (_cmd, args) => {
    calls.push(args);
    if (args[0] === "api" && args.includes("--method")) {
      assert.equal(args[args.indexOf("--method") + 1], "POST");
      const input = args[args.indexOf("--input") + 1];
      state.posted = JSON.parse(readFileSync(input, "utf8")).body;
      return { code: 0, out: JSON.stringify({ id, body: state.posted, html_url: `https://example.com/c/${id}` }), err: "" };
    }
    if (args[0] === "api" && args[1].endsWith(`/issues/comments/${id}`)) {
      return { code: 0, out: JSON.stringify({ id, body: rereadBody ?? state.posted }), err: "" };
    }
    return { code: 1, out: "", err: "unexpected" };
  };
  return { gh: makeGh(runner), calls, posted: () => state.posted };
}

test("checkText refuses a bell, a backspace and a form feed and names the line and character", () => {
  const bell = checkText("first line\nsecond \u0007 line");
  assert.equal(bell.length, 1);
  assert.match(bell[0], /line 2/);
  assert.match(bell[0], /U\+0007/);
  const back = checkText("a\u0008b");
  assert.match(back[0], /line 1/);
  assert.match(back[0], /U\+0008/);
  const form = checkText("ok\n\nbad\u000c");
  assert.match(form[0], /line 3/);
  assert.match(form[0], /U\+000C/);
});

test("checkText refuses a tab right after a letter", () => {
  const errors = checkText("ok\nfoo\tbar");
  assert.equal(errors.length, 1);
  assert.match(errors[0], /line 2/);
  assert.match(errors[0], /tab after a letter/);
});

test("checkText accepts markdown with backticks, a tab at line start and newlines", () => {
  const text = "See `pdz post-comment`:\n\tindented\n\n```sh\nnode scripts/pdz.mjs --help\n```\n";
  assert.deepEqual(checkText(text), []);
});

test("postComment posts the file and accepts the byte-for-byte re-read", () => {
  withFile("Hello `world`\n\tcode\n", (file) => {
    const { gh, calls, posted } = fakeGh();
    const res = postComment({ pr: 12, file, repo: "owner/name" }, { gh });
    assert.equal(res.status, "ok");
    assert.equal(posted(), "Hello `world`\n\tcode\n");
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0].slice(0, 2), ["api", "repos/owner/name/issues/12/comments"]);
    assert.deepEqual(calls[1], ["api", "repos/owner/name/issues/comments/77"]);
  });
});

test("postComment posts issues through the same route and uses placeholders without --repo", () => {
  withFile("note", (file) => {
    const { gh, calls } = fakeGh({ id: 15 });
    const res = postComment({ issue: 5, file }, { gh });
    assert.equal(res.status, "ok");
    assert.equal(calls[0][1], "repos/{owner}/{repo}/issues/5/comments");
    assert.equal(calls[1][1], "repos/{owner}/{repo}/issues/comments/15");
  });
});

test("a mismatch on re-read blocks with a clear message", () => {
  withFile("line `one`\nline two\n", (file) => {
    const { gh } = fakeGh({ rereadBody: "line tone`\nline two\n" });
    const res = postComment({ pr: 3, file, repo: "owner/name" }, { gh });
    assert.equal(res.status, "blocked");
    assert.match(res.title, /does not match/);
    assert.match(res.reasons[0], /byte/);
    assert.equal(res.url, "https://example.com/c/77");
  });
});

test("postComment refuses a mangled file before calling gh", () => {
  for (const text of ["bell \u0007", "back \u0008", "foo\tbar", "form \u000c"]) {
    withFile(text, (file) => {
      const { gh, calls } = fakeGh();
      const res = postComment({ pr: 1, file, repo: "owner/name" }, { gh });
      assert.equal(res.status, "usage");
      assert.equal(calls.length, 0);
      assert.match(res.reasons[0], /line 1/);
    });
  }
});

test("postComment checks its arguments", () => {
  withFile("ok", (file) => {
    const { gh, calls } = fakeGh();
    assert.equal(postComment({ file, repo: "owner/name" }, { gh }).status, "usage");
    assert.equal(postComment({ pr: 1, issue: 2, file, repo: "owner/name" }, { gh }).status, "usage");
    assert.equal(postComment({ pr: "zero", file, repo: "owner/name" }, { gh }).status, "usage");
    assert.equal(postComment({ pr: 1, file, repo: "not a repo" }, { gh }).status, "usage");
    assert.equal(calls.length, 0);
  });
});

test("postComment refuses a missing file", () => {
  const { gh, calls } = fakeGh();
  const res = postComment({ pr: 1, file: join(tmpdir(), "pdz-missing-comment-file.md"), repo: "owner/name" }, { gh });
  assert.equal(res.status, "usage");
  assert.equal(calls.length, 0);
});

test("main exits 64 on a mangled file and 1 on a re-read mismatch", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pdz-post-main-"));
  const write = process.stdout.write;
  const writeErr = process.stderr.write;
  process.stdout.write = () => true;
  process.stderr.write = () => true;
  try {
    const bad = join(dir, "bad.md");
    writeFileSync(bad, "foo\tbar");
    assert.equal(await main(["--pr", "1", "--file", bad, "--repo", "owner/name"], { gh: fakeGh().gh }), 64);
    const good = join(dir, "good.md");
    writeFileSync(good, "hello");
    const changed = fakeGh({ rereadBody: "hellO" });
    assert.equal(await main(["--pr", "1", "--file", good, "--repo", "owner/name", "--json"], { gh: changed.gh }), 1);
    assert.equal(await main(["--file", good]), 64);
  } finally {
    process.stdout.write = write;
    process.stderr.write = writeErr;
    rmSync(dir, { recursive: true, force: true });
  }
});
