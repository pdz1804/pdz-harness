import "./git-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { CommandTimeoutError, makeGh, run as runCommand } from "../scripts/lib/cli.mjs";
import { parseJsonStream } from "../scripts/lib/json-stream.mjs";
import { lastVerdict } from "../scripts/lib/verdict.mjs";
import { check, evaluate, gather, main } from "../scripts/merge-gate.mjs";

const SHA = "a".repeat(40);
const OLD = "b".repeat(40);
const NOW = Date.parse("2026-12-12T12:00:00Z");
const ago = (min) => new Date(NOW - min * 60_000).toISOString();
const marker = (verdict = "ready", sha = SHA, reviewer = "agent") => `<!-- pdz-verdict: ${verdict} sha=${sha}${reviewer ? ` reviewer=${reviewer}` : ""} -->`;
const cleanLog = Array.from({ length: 25 }, (_, i) => `2026-12-12T11:00:0${i % 10}Z step ${i} ok`).join("\n");
const BOT = { trigger: "@helper review", login: "some-bot[bot]" };

const step = (name, conclusion = "success") => ({ name, status: "completed", conclusion });
const boilerplateSteps = () => [
  step("Set up job"),
  step("Run actions/checkout@v4"),
  step("Run actions/setup-node@v4"),
  step("Run pnpm install --frozen-lockfile"),
  step("Post Run actions/setup-node@v4"),
  step("Post Run actions/checkout@v4"),
  step("Complete job"),
];
const job = (id, name, steps) => ({ id, name, status: "completed", conclusion: "success", steps });
const run = (id, name, extra = {}) => ({ id, name, status: "completed", conclusion: "success", app: { slug: "github-actions" }, details_url: `https://github.com/owner/repo/actions/runs/100/job/${id}`, ...extra });
const jobsPath = "api --paginate repos/owner/repo/actions/runs/100/jobs?per_page=100";
const jobsAnswer = () =>
  JSON.stringify({
    total_count: 3,
    jobs: [
      job(1, "test", [...boilerplateSteps(), step("Run tests")]),
      job(2, "lint", [...boilerplateSteps(), step("Run lint")]),
      job(3, "gate", [step("Run gate")]),
    ],
  });

// A pull request that passes every rule; each test spoils one thing.
function good(over = {}) {
  return {
    pr: { number: 7, state: "OPEN", isDraft: false, headRefOid: SHA, baseRefName: "main", baseRefOid: OLD, mergeable: "MERGEABLE", author: { login: "author" }, url: "https://example.com/pr/7", body: "" },
    compare: { behind_by: 0 },
    checks: [run(1, "test"), run(2, "lint"), run(3, "gate")],
    logs: { 1: cleanLog, 2: cleanLog, 3: cleanLog },
    annotations: {},
    threads: [],
    reviews: [],
    comments: [{ user: { login: "author" }, body: `Looks fine ${marker()}`, created_at: ago(30), html_url: "https://example.com/c/1" }],
    headDate: ago(60),
    config: { requiredChecks: ["test", "lint"], gateJob: "gate", skippable: {}, stepsMayAllSkip: [], knownLogLines: [], humanApproval: false, reviewBot: false },
    settings: {},
    now: NOW,
    ...over,
  };
}
const withConfig = (c) => ({ config: { ...good().config, ...c } });
const logOf = (...lines) => [...lines, ...Array.from({ length: 22 }, (_, i) => `line ${i}`)].join("\n");
const has = (r, text) => assert.ok(r.reasons.some((x) => x.includes(text)), `expected a reason with "${text}", got: ${JSON.stringify(r.reasons)}`);

test("all good gives ready and names the head", () => {
  const r = evaluate(good());
  assert.equal(r.status, "ready");
  assert.deepEqual(r.reasons, []);
  assert.equal(r.sha, SHA);
});

test("no config blocks", () => {
  const r = evaluate(good({ config: null }));
  assert.equal(r.status, "blocked");
  has(r, "no .pdz/config.json: run pdz-setup");
});

test("pull request: draft, closed and conflicts block, unknown waits", () => {
  const pr = good().pr;
  has(evaluate(good({ pr: { ...pr, isDraft: true } })), "draft");
  has(evaluate(good({ pr: { ...pr, state: "MERGED" } })), "not open");
  has(evaluate(good({ pr: { ...pr, mergeable: "CONFLICTING" } })), "conflicts");
  assert.equal(evaluate(good({ pr: { ...pr, mergeable: "UNKNOWN" } })).status, "unfinished");
});

test("a branch behind main blocks", () => {
  const r = evaluate(good({ compare: { behind_by: 3 } }));
  assert.equal(r.status, "blocked");
  has(r, "3 commits behind main");
});

test("an empty required list blocks", () => {
  const r = evaluate(good(withConfig({ requiredChecks: [] })));
  assert.equal(r.status, "blocked");
  has(r, "no required checks listed");
});

test("a missing check is unfinished before 10 minutes and blocked after", () => {
  const checks = [run(1, "test")];
  assert.equal(evaluate(good({ checks, headDate: ago(5) })).status, "unfinished");
  const late = evaluate(good({ checks, headDate: ago(11) }));
  assert.equal(late.status, "blocked");
  has(late, '"lint" is missing');
});

test("the gate job is ignored, even when it fails", () => {
  const checks = [run(1, "test"), run(2, "lint"), run(3, "gate", { conclusion: "failure", status: "in_progress" })];
  assert.equal(evaluate(good({ checks })).status, "ready");
});

test("a running job is unfinished", () => {
  const checks = [run(1, "test"), run(2, "lint", { status: "in_progress", conclusion: null })];
  const r = evaluate(good({ checks }));
  assert.equal(r.status, "unfinished");
  has(r, "still running");
});

test("a failed job blocks, even one nobody required", () => {
  const checks = [run(1, "test"), run(2, "lint"), run(4, "extra", { conclusion: "failure" })];
  const r = evaluate(good({ checks, logs: { 1: cleanLog, 2: cleanLog, 4: cleanLog } }));
  assert.equal(r.status, "blocked");
  has(r, '"extra" failure');
});

test("a skipped job needs a reason in skippable", () => {
  const checks = [run(1, "test"), run(2, "lint", { conclusion: "skipped" })];
  const bad = evaluate(good({ checks }));
  assert.equal(bad.status, "blocked");
  has(bad, "skipped");
  const ok = evaluate(good({ checks, ...withConfig({ skippable: { lint: "docs-only change" } }) }));
  assert.equal(ok.status, "ready");
});

test("an error line in a log blocks", () => {
  const r = evaluate(good({ logs: { 1: logOf("##[error]Process completed with exit code 1"), 2: cleanLog } }));
  assert.equal(r.status, "blocked");
  has(r, '"test": ##[error]');
});

test("the other problem patterns block", () => {
  for (const line of ["##[warning]Node 18 is deprecated", "Traceback (most recent call last):", "ValueError: bad input", "Got an internal error", "2 flaky"]) {
    const r = evaluate(good({ logs: { 1: logOf(line), 2: cleanLog } }));
    assert.equal(r.status, "blocked", line);
  }
});

test("a line a test causes on purpose passes", () => {
  const r = evaluate(good({ logs: { 1: logOf("ValueError: boom (expected, a test causes this on purpose)"), 2: cleanLog } }));
  assert.equal(r.status, "ready");
});

test("a known log line passes until its date and blocks after", () => {
  const logs = { 1: logOf("##[warning]Node 20 actions are deprecated"), 2: cleanLog };
  const known = (until) => withConfig({ knownLogLines: [{ pattern: "Node 20 actions are deprecated", reason: "upstream", until }] });
  assert.equal(evaluate(good({ logs, ...known("2026-12-31") })).status, "ready");
  assert.equal(evaluate(good({ logs, ...known("2026-12-12") })).status, "ready");
  const expired = evaluate(good({ logs, ...known("2026-12-01") }));
  assert.equal(expired.status, "blocked");
  has(expired, "expired on 2026-12-01");
  has(expired, "Node 20 actions are deprecated");
});

test("a malformed known log line blocks with the entry and key named", () => {
  const missingUntil = evaluate(good(withConfig({ knownLogLines: [{ pattern: "Node 20 actions are deprecated", reason: "upstream" }] })));
  assert.equal(missingUntil.status, "blocked");
  has(missingUntil, "knownLogLines[0].until");
  assert.ok(!missingUntil.reasons.some((r) => r.includes("expired on undefined")));
  const missingPattern = evaluate(good(withConfig({ knownLogLines: [{ reason: "upstream", until: "2026-12-31" }] })));
  assert.equal(missingPattern.status, "blocked");
  has(missingPattern, "knownLogLines[0].pattern");
  const badUntil = evaluate(good(withConfig({ knownLogLines: [{ pattern: "x", until: "soon" }] })));
  assert.equal(badUntil.status, "blocked");
  has(badUntil, "knownLogLines[0].until");
  for (const until of ["2026-02-30", "2026-13-01", "2026-1-5", "31-12-2026"]) {
    const bad = evaluate(good(withConfig({ knownLogLines: [{ pattern: "x", until }] })));
    assert.equal(bad.status, "blocked", until);
    has(bad, `knownLogLines[0].until" must be a YYYY-MM-DD date, not ${JSON.stringify(until)}`);
  }
});

test("a known log line list that is not a list or holds a non-object blocks", () => {
  const notList = evaluate(good(withConfig({ knownLogLines: { pattern: "x", until: "2026-12-31" } })));
  assert.equal(notList.status, "blocked");
  has(notList, '"knownLogLines" must be a list');
  const notObject = evaluate(good(withConfig({ knownLogLines: ["Node 20 actions are deprecated"] })));
  assert.equal(notObject.status, "blocked");
  has(notObject, '"knownLogLines[0]" must be an object');
});

test("a short log blocks", () => {
  const r = evaluate(good({ logs: { 1: "one\ntwo\n", 2: cleanLog } }));
  assert.equal(r.status, "blocked");
  has(r, "log too short to trust");
});

test("a log that cannot be read blocks with a next step", () => {
  const r = evaluate(good({ logs: { 1: { error: "HTTP 403" }, 2: cleanLog } }));
  assert.equal(r.status, "blocked");
  has(r, "cannot read its log");
  has(r, "approve the workflow run");
});

test("a required job whose only successful steps are boilerplate and that skipped a step blocks and names it", () => {
  const steps = { 1: [...boilerplateSteps(), step("Run unit tests", "skipped"), step("Run browser tests", "skipped")] };
  const r = evaluate(good({ steps }));
  assert.equal(r.status, "blocked");
  has(r, 'job "test"');
  has(r, "Run unit tests");
  has(r, "Run browser tests");
});

test("a matrix job with some skipped steps and one successful real step passes", () => {
  const steps = { 1: [...boilerplateSteps(), step("Run tests (windows-latest)", "skipped"), step("Run tests (ubuntu-latest)")] };
  assert.equal(evaluate(good({ steps })).status, "ready");
});

test("a job whose steps all ran passes", () => {
  const steps = { 1: [...boilerplateSteps(), step("Run tests")], 2: [...boilerplateSteps(), step("Run lint")] };
  assert.equal(evaluate(good({ steps })).status, "ready");
});

test("stepsMayAllSkip lets a listed job skip every real step", () => {
  const steps = { 1: [...boilerplateSteps(), step("Run tests", "skipped")] };
  assert.equal(evaluate(good({ steps })).status, "blocked");
  assert.equal(evaluate(good({ steps, ...withConfig({ stepsMayAllSkip: ["test"] }) })).status, "ready");
  assert.equal(evaluate(good({ steps, ...withConfig({ stepsMayAllSkip: ["lint"] }) })).status, "blocked");
});

test("a check that is not GitHub Actions is ignored by the skipped-step rule", () => {
  const checks = [run(1, "test", { app: { slug: "other-ci" } }), run(2, "lint")];
  const steps = { 1: { error: "not a GitHub Actions job" } };
  assert.equal(evaluate(good({ checks, steps })).status, "ready");
});

test("a steps call that fails blocks with a next step", () => {
  const r = evaluate(good({ steps: { 1: { error: "HTTP 403" } } }));
  assert.equal(r.status, "blocked");
  has(r, "cannot read its steps");
  has(r, "approve the workflow run");
});

test("a warning annotation blocks and a notice does not", () => {
  const warn = evaluate(good({ annotations: { 1: [{ annotation_level: "warning", message: "Deprecated thing", path: "a.yml", start_line: 4 }] } }));
  assert.equal(warn.status, "blocked");
  has(warn, "annotation (warning)");
  assert.equal(evaluate(good({ annotations: { 1: [{ annotation_level: "notice", message: "fyi" }] } })).status, "ready");
});

test("at most 3 problem lines per job, each cut to 160 characters", () => {
  const long = `##[error]${"x".repeat(400)}`;
  const r = evaluate(good({ logs: { 1: logOf(long, "##[error]2", "##[error]3", "##[error]4", "##[error]5"), 2: cleanLog } }));
  const mine = r.reasons.filter((x) => x.startsWith('job "test"'));
  assert.equal(mine.length, 4);
  assert.ok(mine.every((x) => x.length <= 160 + 'job "test": '.length));
  has(r, "and 2 more");
});

test("an unresolved thread blocks, even an outdated one", () => {
  const threads = [{ isResolved: false, isOutdated: true, path: "src/a.js", line: 12, comments: { nodes: [{ author: { login: "rev" }, body: "Must fix before merge: this leaks" }] } }];
  const r = evaluate(good({ threads }));
  assert.equal(r.status, "blocked");
  has(r, "src/a.js:12 rev: Must fix before merge");
  assert.equal(evaluate(good({ threads: [{ ...threads[0], isResolved: true }] })).status, "ready");
});

test("changes requested blocks until the same person approves", () => {
  const cr = { user: { login: "rev" }, state: "CHANGES_REQUESTED", body: "", submitted_at: ago(20) };
  assert.equal(evaluate(good({ reviews: [cr] })).status, "blocked");
  const later = { user: { login: "rev" }, state: "APPROVED", body: "", submitted_at: ago(10) };
  assert.equal(evaluate(good({ reviews: [cr, later] })).status, "ready");
  const comment = { user: { login: "rev" }, state: "COMMENTED", body: "hm", submitted_at: ago(5) };
  assert.equal(evaluate(good({ reviews: [cr, comment] })).status, "blocked");
});

test("humanApproval needs an approval from someone else", () => {
  const cfg = withConfig({ humanApproval: true });
  const own = { user: { login: "author" }, state: "APPROVED", body: "", submitted_at: ago(5) };
  const botApproval = { user: { login: "some-bot[bot]", type: "Bot" }, state: "APPROVED", body: "", submitted_at: ago(5) };
  const settings = { reviewBot: BOT };
  assert.equal(evaluate(good({ ...cfg })).status, "blocked");
  assert.equal(evaluate(good({ ...cfg, reviews: [own, botApproval], settings })).status, "blocked");
  const other = { user: { login: "friend" }, state: "APPROVED", body: "", submitted_at: ago(5) };
  assert.equal(evaluate(good({ ...cfg, reviews: [other] })).status, "ready");
});

test("no agent verdict blocks", () => {
  const r = evaluate(good({ comments: [{ user: { login: "author" }, body: "looks fine to me", created_at: ago(5) }] }));
  assert.equal(r.status, "blocked");
  has(r, "no agent verdict");
});

test("an agent verdict for an old commit blocks", () => {
  const r = evaluate(good({ comments: [{ user: { login: "author" }, body: marker("ready", OLD), created_at: ago(5) }] }));
  assert.equal(r.status, "blocked");
  has(r, "older commit");
});

test("the newest agent verdict wins, and must-fix blocks", () => {
  const comments = [
    { user: { login: "author" }, body: marker("ready"), created_at: ago(30) },
    { user: { login: "author" }, body: marker("must-fix"), created_at: ago(10) },
  ];
  const r = evaluate(good({ comments }));
  assert.equal(r.status, "blocked");
  has(r, "must-fix");
});

test("a verdict in a review body counts", () => {
  const reviews = [{ user: { login: "author" }, state: "COMMENTED", body: marker(), submitted_at: ago(5) }];
  assert.equal(evaluate(good({ comments: [], reviews })).status, "ready");
});

test("a ready marker from a stranger is ignored and named", () => {
  const comments = [{ user: { login: "stranger" }, body: marker(), created_at: ago(5) }];
  const r = evaluate(good({ comments }));
  assert.equal(r.status, "blocked");
  has(r, "ignored a verdict from stranger: not a trusted reviewer");
});

test("a stranger cannot cancel a trusted verdict, only fail to supply one", () => {
  const comments = [...good().comments, { user: { login: "stranger" }, body: marker("must-fix"), created_at: ago(1) }];
  assert.equal(evaluate(good({ comments })).status, "ready");
});

test("a marker from a trusted reviewer in config or settings passes", () => {
  const comments = [{ user: { login: "Friend" }, body: marker(), created_at: ago(5) }];
  assert.equal(evaluate(good({ comments, ...withConfig({ trustedReviewers: ["friend"] }) })).status, "ready");
  assert.equal(evaluate(good({ comments, settings: { trustedReviewers: ["friend"] } })).status, "ready");
});

test("an agent marker without reviewer=agent blocks", () => {
  for (const reviewer of [null, "bot", "human"]) {
    const comments = [{ user: { login: "author" }, body: marker("ready", SHA, reviewer), created_at: ago(5) }];
    const r = evaluate(good({ comments }));
    assert.equal(r.status, "blocked", String(reviewer));
    has(r, "does not say reviewer=agent");
  }
});

test("a bot marker that says reviewer=agent blocks", () => {
  has(evaluate(botCase([ask(20), answer(10, marker("ready", SHA, "agent"))])), "not bot");
});

test("the bot's own verdict does not stand in for the agent's", () => {
  const settings = { reviewBot: BOT };
  const comments = [{ user: { login: "some-bot[bot]" }, body: marker(), created_at: ago(5) }];
  const r = evaluate(good({ comments, settings }));
  has(r, "no agent verdict");
});

const botCase = (comments, settings = { reviewBot: BOT }) => good({ ...withConfig({ reviewBot: true }), settings, comments: [...good().comments, ...comments] });
const ask = (min) => ({ user: { login: "owner" }, body: BOT.trigger, created_at: ago(min) });
const answer = (min, body) => ({ user: { login: BOT.login }, body, created_at: ago(min), html_url: "https://example.com/bot/1" });

test("bot not yet asked blocks with the command to post", () => {
  const r = evaluate(botCase([]));
  assert.equal(r.status, "blocked");
  has(r, "ask the bot: comment `@helper review`");
});

test("a trigger older than the head commit does not count", () => {
  const r = evaluate(botCase([ask(120)]));
  assert.equal(r.status, "blocked");
  has(r, "ask the bot");
});

test("bot asked 5 minutes ago is unfinished", () => {
  const r = evaluate(botCase([ask(5)]));
  assert.equal(r.status, "unfinished");
  has(r, "waiting for the bot (5 min)");
});

test("bot asked 40 minutes ago with no answer blocks", () => {
  const r = evaluate(botCase([ask(40)]));
  assert.equal(r.status, "blocked");
  has(r, "no answer from the bot after 30 min");
});

test("a bot answer without a marker blocks and links the comment", () => {
  const r = evaluate(botCase([ask(20), answer(10, "Looks good to me!")]));
  assert.equal(r.status, "blocked");
  has(r, "without a verdict line");
  has(r, "https://example.com/bot/1");
});

test("a bot answer with a ready marker for the head passes", () => {
  const r = evaluate(botCase([ask(20), answer(10, `All clear ${marker("ready", SHA, "bot")}`)]));
  assert.equal(r.status, "ready");
});

test("a bot marker for an old commit or must-fix blocks", () => {
  has(evaluate(botCase([ask(20), answer(10, marker("ready", OLD, "bot"))])), "older commit");
  has(evaluate(botCase([ask(20), answer(10, marker("must-fix", SHA, "bot"))])), "bot verdict is must-fix");
});

test("a bot answer before the trigger does not count", () => {
  const r = evaluate(botCase([answer(25, marker("ready", SHA, "bot")), ask(20)]));
  assert.equal(r.status, "unfinished");
});

test("reviewBot set but no bot in the user settings blocks", () => {
  const r = evaluate(botCase([ask(5)], {}));
  assert.equal(r.status, "blocked");
  has(r, "settings name none");
});

test("botReview off in config removes the bot reason and says so in the output", async () => {
  const r = evaluate(good({ ...withConfig({ reviewBot: true, botReview: "off" }), settings: {} }));
  assert.equal(r.status, "ready");
  assert.ok(!r.reasons.some((x) => x.includes("ask the bot")));
  assert.ok(r.notes.includes("bot review off by config"));

  await inTempRepo({ ...good().config, reviewBot: true, botReview: "off" }, async () => {
    const out = await capture(() => main(["--pr", "7"], { gh: fakeGh().gh, now: () => NOW }));
    assert.equal(out.code, 0, out.out);
    assert.match(out.out, /bot review off by config/);
  });
});

test("botReview off in user settings removes the bot reason", () => {
  const r = evaluate(good({ ...withConfig({ reviewBot: true }), settings: { botReview: "off" } }));
  assert.equal(r.status, "ready");
  assert.ok(r.notes.includes("bot review off by config"));
});

test("botReview defaults to on and accepts on", () => {
  has(evaluate(botCase([])), "ask the bot");
  has(evaluate(botCase([], { reviewBot: BOT, botReview: "on" })), "ask the bot");
  has(evaluate(good({ ...withConfig({ reviewBot: true, botReview: "on" }), settings: { reviewBot: BOT } })), "ask the bot");
});

test("a botReview value other than on or off blocks naming the key", () => {
  for (const bad of ["maybe", true, "", "OFF", 1, null]) {
    const fromConfig = evaluate(good(withConfig({ botReview: bad })));
    assert.equal(fromConfig.status, "blocked", String(bad));
    has(fromConfig, ".pdz/config.json");
    has(fromConfig, '"botReview"');
    has(fromConfig, "must be exactly");
    const fromSettings = evaluate(good({ ...withConfig({}), settings: { botReview: bad } }));
    assert.equal(fromSettings.status, "blocked", String(bad));
    has(fromSettings, "settings.json");
    has(fromSettings, '"botReview"');
  }
});

test("other reasons still block when bot review is off", () => {
  const off = { ...withConfig({ reviewBot: true, botReview: "off" }), settings: {}, comments: [] };
  const draft = evaluate(good({ ...off, pr: { ...good().pr, isDraft: true } }));
  assert.equal(draft.status, "blocked");
  has(draft, "draft");
  assert.ok(!draft.reasons.some((x) => x.includes("ask the bot")));
  const noVerdict = evaluate(good(off));
  assert.equal(noVerdict.status, "blocked");
  has(noVerdict, "no agent verdict");
  assert.ok(!noVerdict.reasons.some((x) => x.includes("ask the bot")));
});

test("main: a bad botReview setting exits 1 naming the key even when everything else is ready", async () => {
  await inTempRepo({ ...good().config, botReview: "paused" }, async () => {
    const r = await capture(() => main(["--pr", "7", "--json"], { gh: fakeGh().gh, now: () => NOW }));
    assert.equal(r.code, 1);
    assert.match(r.out, /botReview/);
  });
});

test("every reason is collected, not just the first", () => {
  const r = evaluate(good({ pr: { ...good().pr, isDraft: true }, compare: { behind_by: 1 }, comments: [], ...withConfig({ requiredChecks: [] }) }));
  assert.equal(r.status, "blocked");
  assert.ok(r.reasons.length >= 4);
});

test("parseJsonStream reads glued pages and braces inside strings", () => {
  const got = parseJsonStream('{"a":"}{"}{"b":[1,2]}[3][4]\n');
  assert.deepEqual(got, [{ a: "}{" }, { b: [1, 2] }, [3], [4]]);
  assert.deepEqual(parseJsonStream(""), []);
  assert.throws(() => parseJsonStream('{"a":'), /stops half way/);
});

test("truncated paginated JSON throws for every consumer", async () => {
  const truncated = '{"total_count":3,"check_runs":[';
  const { gh } = fakeGh({ [`api --paginate repos/owner/repo/commits/${SHA}/check-runs?per_page=100`]: truncated });
  assert.throws(() => gather({ gh, number: 7, config: good().config }), /stops half way/);

  const { publish } = await import("../scripts/track.mjs");
  const trackGh = { text: () => truncated, json: () => { throw new Error("unexpected"); }, graphql: () => { throw new Error("unexpected"); } };
  assert.throws(() => publish({ gh: trackGh, slug: "owner/repo", root: ".", config: {}, words: [], now: NOW }), /stops half way/);
});

// A fake gh: answers by the exact arguments, and records every call.
function fakeGh(overrides = {}) {
  const calls = [];
  const pr = good().pr;
  const table = {
    "pr view 7 --json number,state,isDraft,headRefOid,baseRefName,baseRefOid,mergeable,author,url,labels,closingIssuesReferences,body": JSON.stringify(pr),
    "repo view --json nameWithOwner -q .nameWithOwner": "owner/repo\n",
    [`api repos/owner/repo/compare/main...${SHA}`]: JSON.stringify({ behind_by: 0, ahead_by: 2 }),
    [`api repos/owner/repo/commits/${SHA}`]: JSON.stringify({ commit: { committer: { date: ago(60) } } }),
    // two pages glued together, as gh --paginate prints them
    [`api --paginate repos/owner/repo/commits/${SHA}/check-runs?per_page=100`]:
      JSON.stringify({ total_count: 3, check_runs: [run(1, "test"), run(3, "gate")] }) + JSON.stringify({ total_count: 3, check_runs: [run(2, "lint")] }),
    [jobsPath]: jobsAnswer(),
    "api repos/owner/repo/actions/jobs/1/logs": cleanLog,
    "api repos/owner/repo/actions/jobs/2/logs": cleanLog,
    "api --paginate repos/owner/repo/check-runs/1/annotations?per_page=100": "[]",
    "api --paginate repos/owner/repo/check-runs/2/annotations?per_page=100": "[]",
    "api --paginate repos/owner/repo/pulls/7/reviews?per_page=100": "[]",
    "api --paginate repos/owner/repo/issues/7/comments?per_page=100": JSON.stringify([{ user: { login: "author" }, body: marker(), created_at: ago(30) }]),
    "api graphql": JSON.stringify({ data: { repository: { pullRequest: { reviewThreads: { pageInfo: { hasNextPage: false }, nodes: [] } } } } }),
    ...overrides,
  };
  const runner = (cmd, args) => {
    calls.push(args.join(" "));
    assert.equal(cmd, "gh");
    const key = args[0] === "api" && args[1] === "graphql" ? "api graphql" : args.join(" ");
    if (!(key in table)) return { code: 1, out: "", err: `no answer for: ${key}` };
    const v = typeof table[key] === "function" ? table[key]() : table[key];
    if (v instanceof CommandTimeoutError) throw v;
    if (v instanceof Error) return { code: 1, out: "", err: v.message };
    return { code: 0, out: v, err: "" };
  };
  return { gh: makeGh(runner), calls };
}

test("fetch layer: fills every input from gh and the result is ready", () => {
  const { gh, calls } = fakeGh();
  const config = good().config;
  const inputs = gather({ gh, number: 7, config });
  assert.equal(inputs.checks.length, 3);
  assert.ok(!calls.some((c) => c.includes("jobs/3/logs")), "the gate job's log is never read");
  const r = check({ gh, number: 7, config, settings: {}, now: NOW });
  assert.equal(r.status, "ready");
  assert.ok(calls.some((c) => c.startsWith("api graphql")));
});

test("progress lines name each step on stderr", async () => {
  await inTempRepo(good().config, async () => {
    const r = await capture(() => main(["--pr", "7"], { gh: fakeGh().gh, now: () => NOW }));
    assert.equal(r.code, 0, r.out);
    const lines = r.err.split("\n").filter(Boolean);
    for (const step of ["checks", "CI logs", "threads", "verdicts"]) {
      assert.ok(lines.some((l) => l.includes(step)), `expected a progress line for ${step}, got: ${JSON.stringify(lines)}`);
    }
    assert.ok(!r.out.includes("CI logs"), "progress lines must not go to stdout");
  });
});

test("fetch layer: --no-logs makes no log call and a failing check still blocks with logs not read", () => {
  const checks = [run(1, "test"), run(2, "lint", { conclusion: "failure" })];
  const key = `api --paginate repos/owner/repo/commits/${SHA}/check-runs?per_page=100`;
  const { gh, calls } = fakeGh({ [key]: JSON.stringify({ total_count: 2, check_runs: checks }) });
  const r = check({ gh, number: 7, config: good().config, settings: {}, now: NOW, noLogs: true });
  assert.equal(r.status, "blocked");
  assert.ok(!calls.some((c) => c.includes("/logs")), `expected no log calls, got: ${JSON.stringify(calls)}`);
  has(r, '"lint" failure');
  has(r, "logs not read");
});

test("evaluate with noLogs skips log rules while a failing check still blocks with logs not read", () => {
  assert.equal(evaluate(good({ logs: {}, noLogs: true })).status, "ready");
  const failed = evaluate(good({ logs: {}, noLogs: true, checks: [run(1, "test"), run(2, "lint", { conclusion: "failure" })] }));
  assert.equal(failed.status, "blocked");
  has(failed, "logs not read");
});

test("main: --no-logs skips log calls and blocks a failed check with logs not read", async () => {
  await inTempRepo(good().config, async () => {
    const key = `api --paginate repos/owner/repo/commits/${SHA}/check-runs?per_page=100`;
    const checks = [run(1, "test"), run(2, "lint", { conclusion: "failure" })];
    const { gh, calls } = fakeGh({ [key]: JSON.stringify({ total_count: 2, check_runs: checks }) });
    const r = await capture(() => main(["--pr", "7", "--no-logs"], { gh, now: () => NOW }));
    assert.equal(r.code, 1);
    assert.ok(!calls.some((c) => c.includes("/logs")));
    assert.match(r.out, /logs not read/);
  });
});

test("fetch layer: an unreadable log becomes a block with a next step", () => {
  const { gh } = fakeGh({ "api repos/owner/repo/actions/jobs/1/logs": new Error("HTTP 403: Resource not accessible") });
  const r = check({ gh, number: 7, config: good().config, settings: {}, now: NOW });
  assert.equal(r.status, "blocked");
  has(r, "cannot read its log");
});

test("fetch layer: reads the jobs of one run in one call", () => {
  const { gh, calls } = fakeGh();
  const inputs = gather({ gh, number: 7, config: good().config });
  const jobCalls = calls.filter((c) => c.startsWith("api --paginate repos/owner/repo/actions/runs/"));
  assert.deepEqual(jobCalls, [jobsPath]);
  assert.ok(Array.isArray(inputs.steps[1]));
  assert.ok(Array.isArray(inputs.steps[2]));
});

test("fetch layer: a failed steps call becomes a block with a next step", () => {
  const { gh } = fakeGh({ [jobsPath]: new Error("HTTP 403: Resource not accessible") });
  const r = check({ gh, number: 7, config: good().config, settings: {}, now: NOW });
  assert.equal(r.status, "blocked");
  has(r, "cannot read its steps");
  has(r, "approve the workflow run");
});

test("fetch layer: a job with only boilerplate and a skipped step blocks and names the step", () => {
  const jobs = JSON.stringify({
    total_count: 3,
    jobs: [
      job(1, "test", [...boilerplateSteps(), step("Run browser tests", "skipped")]),
      job(2, "lint", [...boilerplateSteps(), step("Run lint")]),
      job(3, "gate", [step("Run gate")]),
    ],
  });
  const { gh } = fakeGh({ [jobsPath]: jobs });
  const r = check({ gh, number: 7, config: good().config, settings: {}, now: NOW });
  assert.equal(r.status, "blocked");
  has(r, "Run browser tests");
});

test("fetch layer: a closing reference to another repository does not satisfy the linked-issue rule", () => {
  const pr = { ...good().pr, closingIssuesReferences: [{ number: 3, repository: { name: "other", owner: { login: "other" } } }] };
  const key = "pr view 7 --json number,state,isDraft,headRefOid,baseRefName,baseRefOid,mergeable,author,url,labels,closingIssuesReferences,body";
  const { gh } = fakeGh({ [key]: JSON.stringify(pr) });
  const r = check({ gh, number: 7, config: { ...good().config, tracker: "github" }, settings: {}, now: NOW });
  assert.equal(r.status, "blocked");
  has(r, "no linked issue");
});

test("fetch layer: --repo is passed on to gh pr view", () => {
  const { gh, calls } = fakeGh({
    "pr view 7 --json number,state,isDraft,headRefOid,baseRefName,baseRefOid,mergeable,author,url,labels,closingIssuesReferences,body --repo owner/repo": JSON.stringify(good().pr),
  });
  check({ gh, number: 7, repo: "owner/repo", config: good().config, settings: {}, now: NOW });
  assert.ok(calls.some((c) => c.endsWith("--repo owner/repo")));
  assert.ok(!calls.some((c) => c.startsWith("repo view")));
});

// main() reads the repo config from the current folder, so give it a real temporary repo.
async function inTempRepo(config, fn) {
  const dir = mkdtempSync(join(tmpdir(), "pdz-gate-"));
  const prevCwd = process.cwd();
  const prevHome = process.env.PDZ_HOME;
  try {
    const home = join(dir, "home");
    mkdirSync(home);
    process.env.PDZ_HOME = home;
    const repo = join(dir, "repo");
    mkdirSync(join(repo, ".pdz"), { recursive: true });
    if (config) writeFileSync(join(repo, ".pdz", "config.json"), JSON.stringify(config));
    assert.equal(spawnGitInit(repo), 0);
    process.chdir(repo);
    return await fn();
  } finally {
    process.chdir(prevCwd);
    if (prevHome === undefined) delete process.env.PDZ_HOME;
    else process.env.PDZ_HOME = prevHome;
    rmSync(dir, { recursive: true, force: true });
  }
}
const spawnGitInit = (cwd) => spawnSync("git", ["init", "-q"], { cwd, shell: false }).status;

// A folder with no git repo above it, to prove --repo needs no clone.
async function inTempFolder(fn) {
  const dir = mkdtempSync(join(tmpdir(), "pdz-gate-"));
  const prevCwd = process.cwd();
  const prevHome = process.env.PDZ_HOME;
  try {
    const home = join(dir, "home");
    mkdirSync(home);
    process.env.PDZ_HOME = home;
    const cwd = join(dir, "plain");
    mkdirSync(cwd);
    process.chdir(cwd);
    return await fn();
  } finally {
    process.chdir(prevCwd);
    if (prevHome === undefined) delete process.env.PDZ_HOME;
    else process.env.PDZ_HOME = prevHome;
    rmSync(dir, { recursive: true, force: true });
  }
}

async function capture(fn) {
  const write = process.stdout.write.bind(process.stdout);
  const writeErr = process.stderr.write.bind(process.stderr);
  let out = "";
  let err = "";
  process.stdout.write = (s) => ((out += s), true);
  process.stderr.write = (s) => ((err += s), true);
  try {
    return { code: await fn(), out, err };
  } finally {
    process.stdout.write = write;
    process.stderr.write = writeErr;
  }
}

test("main: no config file exits 1, a bad pr number exits 64", async () => {
  await inTempRepo(null, async () => {
    const { gh } = fakeGh();
    const r = await capture(() => main(["--pr", "7", "--json"], { gh, now: () => NOW }));
    assert.equal(r.code, 1);
    assert.match(r.out, /run pdz-setup/);
  });
  assert.equal(await main(["--pr", "abc"]), 64);
  assert.equal(await main([]), 64);
});

test("main: ready exits 0 and prints the exact merge command", async () => {
  await inTempRepo(good().config, async () => {
    const { gh } = fakeGh();
    const r = await capture(() => main(["--pr", "7"], { gh, now: () => NOW }));
    assert.equal(r.code, 0);
    assert.match(r.out, new RegExp(`gh pr merge 7 --squash --match-head-commit ${SHA}`));
  });
});

test("main: unfinished exits 2, and --wait polls until it settles", async () => {
  await inTempRepo(good().config, async () => {
    const running = JSON.stringify({ total_count: 2, check_runs: [run(1, "test"), run(2, "lint", { status: "in_progress", conclusion: null })] });
    const key = `api --paginate repos/owner/repo/commits/${SHA}/check-runs?per_page=100`;
    const first = fakeGh({ [key]: running });
    const r1 = await capture(() => main(["--pr", "7"], { gh: first.gh, now: () => NOW }));
    assert.equal(r1.code, 2);

    // The job finishes after two looks; the fake clock moves 20 s per nap.
    let clock = NOW;
    let looks = 0;
    const done = JSON.stringify({ total_count: 2, check_runs: [run(1, "test"), run(2, "lint")] });
    const gh = fakeGh({ [key]: () => (++looks >= 3 ? done : running) }).gh;
    const naps = [];
    const r2 = await capture(() => main(["--pr", "7", "--wait", "5"], { gh, now: () => clock, sleep: async (t) => { naps.push(t); clock += t; } }));
    assert.equal(r2.code, 0, r2.out);
    assert.deepEqual(naps, [20_000, 20_000]);

    // Never settles: gives up after the wait and still reports unfinished.
    clock = NOW;
    const stuck = fakeGh({ [key]: running });
    const r3 = await capture(() => main(["--pr", "7", "--wait", "1"], { gh: stuck.gh, now: () => clock, sleep: async (t) => { clock += t; } }));
    assert.equal(r3.code, 2);
  });
});

test("with tracking on, a pull request needs a linked issue or the no-issue label", () => {
  const pr = good().pr;
  has(evaluate(good(withConfig({ tracking: true }))), "no linked issue");
  assert.equal(evaluate(good({ ...withConfig({ tracking: true }), pr: { ...pr, closingIssuesReferences: [{ number: 3 }] } })).status, "ready");
  assert.equal(evaluate(good({ ...withConfig({ tracking: true }), pr: { ...pr, labels: [{ name: "no-issue" }] } })).status, "ready");
  assert.equal(evaluate(good()).status, "ready");
});

const needsIssue = (cfg) => evaluate(good(withConfig(cfg)));
const linked = (cfg) => evaluate({ ...good(withConfig(cfg)), pr: { ...good().pr, closingIssuesReferences: [{ number: 3 }] } });

test("the github tracker asks for a linked issue however it is spelled, and files does not", () => {
  for (const cfg of [{ tracker: "github" }, { tracking: true }, { tracker: "github", tracking: true }]) {
    has(needsIssue(cfg), "no linked issue");
    assert.equal(linked(cfg).status, "ready");
  }
  for (const cfg of [{ tracker: "files" }, { tracking: false }, { tracker: "files", tracking: false }, {}]) assert.equal(needsIssue(cfg).status, "ready", JSON.stringify(cfg));
});

const bodyLinked = (body) => evaluate(good({ ...withConfig({ tracking: true }), pr: { ...good().pr, body } }));

test("the github tracker accepts Refs and Part of in the body, and closing keywords stay accepted", () => {
  for (const body of ["Refs #3", "refs #3", "Part of #3", "PART OF #3", "Refs #3 and Part of #4", "Closes #3", "Fixes #3", "Resolves #3"]) {
    assert.equal(bodyLinked(body).status, "ready", body);
  }
});

test("the github tracker refuses a bare number, a cross-repository link and a link in code", () => {
  for (const body of ["#3", "see #3", "Refs other/repo#3", "Part of other/repo#3", "Refs https://github.com/other/repo/issues/3", "`Refs #3`", "`\nRefs #3\n`", "``\nPart of #3\n``", "```\nRefs #3\n```", "~~~\nPart of #3\n~~~"]) {
    const r = bodyLinked(body);
    assert.equal(r.status, "blocked", body);
    has(r, "no linked issue");
  }
});

test("the github tracker ignores a closing reference to another repository", () => {
  const base = { ...withConfig({ tracker: "github" }), repo: "owner/repo" };
  const pr = good().pr;
  const cross = evaluate(good({ ...base, pr: { ...pr, closingIssuesReferences: [{ number: 3, repository: { name: "other", owner: { login: "other" } } }] } }));
  assert.equal(cross.status, "blocked");
  has(cross, "no linked issue");
  const here = evaluate(good({ ...base, pr: { ...pr, closingIssuesReferences: [{ number: 3, repository: { name: "Repo", owner: { login: "Owner" } } }] } }));
  assert.equal(here.status, "ready");
});

test("the no-linked-issue message names every accepted form", () => {
  const r = needsIssue({ tracker: "github" });
  for (const form of ["Closes", "Fixes", "Resolves", "Refs", "Part of"]) has(r, form);
});

test("a bad tracker setting stops the gate instead of choosing a mode", () => {
  for (const cfg of [{ tracker: "Github" }, { tracker: true }, { tracker: "" }, { tracking: "true" }, { tracking: 1 }, { tracker: "files", tracking: true }, { tracker: "github", tracking: false }]) {
    const r = needsIssue(cfg);
    assert.equal(r.status, "blocked", JSON.stringify(cfg));
    has(r, ".pdz/config.json");
  }
});

test("main: a bad tracker setting exits 1 even when everything else is ready", async () => {
  await inTempRepo({ ...good().config, tracker: "Github" }, async () => {
    const r = await capture(() => main(["--pr", "7", "--json"], { gh: fakeGh().gh, now: () => NOW }));
    assert.equal(r.code, 1);
    assert.match(r.out, /must be exactly/);
  });
});

const REPO_PR_VIEW = "pr view 7 --json number,state,isDraft,headRefOid,baseRefName,baseRefOid,mergeable,author,url,labels,closingIssuesReferences,body --repo owner/repo";
const BASE_REF_VIEW = "pr view 7 --json baseRefName --repo owner/repo";
const configCall = (ref = "main") => `api repos/owner/repo/contents/.pdz/config.json?ref=${ref}`;
const contents = (config) => JSON.stringify({ type: "file", encoding: "base64", content: Buffer.from(JSON.stringify(config)).toString("base64") });
const baseRepoGh = (configResponse) =>
  fakeGh({
    [REPO_PR_VIEW]: JSON.stringify(good().pr),
    [BASE_REF_VIEW]: JSON.stringify({ baseRefName: "main" }),
    [configCall("main")]: configResponse instanceof Error || typeof configResponse === "string" ? configResponse : JSON.stringify(configResponse),
  });

test("main: --repo outside a git repo reads the config from the base branch on GitHub", async () => {
  await inTempFolder(async () => {
    const { gh, calls } = baseRepoGh(contents(good().config));
    const r = await capture(() => main(["--pr", "7", "--repo", "owner/repo"], { gh, now: () => NOW }));
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, new RegExp(`gh pr merge 7 --squash --match-head-commit ${SHA}`));
    assert.ok(calls.includes(configCall("main")));
    assert.ok(!calls.some((c) => c.includes("contents") && c.includes(SHA)), "the pull request head must never supply the config");
  });
});

test("main: --repo with no config on the base branch blocks with the no-config message", async () => {
  await inTempFolder(async () => {
    const { gh } = baseRepoGh(new Error(`gh api ${configCall("main")} failed: gh: Not Found (HTTP 404)`));
    const r = await capture(() => main(["--pr", "7", "--repo", "owner/repo", "--json"], { gh, now: () => NOW }));
    assert.equal(r.code, 1);
    assert.match(r.out, /run pdz-setup/);
  });
});

test("main: --repo never falls back to a local config when the base branch has none", async () => {
  await inTempRepo(good().config, async () => {
    const { gh, calls } = baseRepoGh(new Error(`gh api ${configCall("main")} failed: gh: Not Found (HTTP 404)`));
    const r = await capture(() => main(["--pr", "7", "--repo", "owner/repo", "--json"], { gh, now: () => NOW }));
    assert.equal(r.code, 1);
    assert.match(r.out, /run pdz-setup/);
    assert.ok(calls.includes(configCall("main")));
  });
});

test("main: --repo with a bad tracker setting on the base branch blocks", async () => {
  await inTempFolder(async () => {
    const { gh } = baseRepoGh(contents({ ...good().config, tracker: "Github" }));
    const r = await capture(() => main(["--pr", "7", "--repo", "owner/repo", "--json"], { gh, now: () => NOW }));
    assert.equal(r.code, 1);
    assert.match(r.out, /must be exactly/);
  });
});

test("main: --repo ends with a named timeout error when a gh call hangs", async () => {
  await inTempFolder(async () => {
    const hung = new CommandTimeoutError("gh", ["api", configCall("main")], 120_000);
    const { gh } = baseRepoGh(hung);
    await assert.rejects(
      () => capture(() => main(["--pr", "7", "--repo", "owner/repo"], { gh, now: () => NOW })),
      (e) => e instanceof CommandTimeoutError && e.name === "CommandTimeoutError" && /did not return within/.test(e.message),
    );
  });
});

test("a command that outlives its timeout throws a named error", () => {
  assert.throws(
    () => runCommand(process.execPath, ["-e", "setTimeout(() => {}, 10_000)"], { timeout: 200 }),
    (e) => e instanceof CommandTimeoutError && e.name === "CommandTimeoutError" && /did not return within/.test(e.message),
  );
});

test("the verdict marker reader takes the last whole line and needs a full sha", () => {
  assert.deepEqual(lastVerdict(`${marker("must-fix", OLD)}\n${marker("ready")}`), { verdict: "ready", sha: SHA, reviewer: "agent" });
  assert.equal(lastVerdict(marker("ready", "abc123")), null);
  assert.equal(lastVerdict("ready"), null);
});

const CARRY_SH = "c".repeat(40);
const CARRY_M = "d".repeat(40);
const CARRY_BASE = "f".repeat(40);
const CARRY_PATCH = "@@ -1,2 +1,2 @@\n same\n-old\n+new";
const CARRY_SHIFTED = "@@ -9,10 +11,12 @@\n same\n-old\n+new";
const CARRY_COMMENTS = "api --paginate repos/owner/repo/issues/7/comments?per_page=100";
const CARRY_CHECKS = `api --paginate repos/owner/repo/commits/${SHA}/check-runs?per_page=100`;
const carryCommit = (sha, parents) => ({ sha, parents: parents.map((p) => ({ sha: p })) });
const carryFiles = (patch = CARRY_PATCH) => [{ filename: "src/a.js", status: "modified", patch }];
const carryConfig = (extra = {}) => ({ ...good().config, carryVerdictOverBaseMerge: true, ...extra });
const carryBaseToVerdict = (files = carryFiles(CARRY_SHIFTED)) => ({
  status: "ahead",
  behind_by: 0,
  ahead_by: 1,
  total_commits: 1,
  commits: [carryCommit(CARRY_SH, [OLD])],
  files,
});
const carryComments = (list) => JSON.stringify(list.map(([login, verdict, sha, min, reviewer = "agent"]) => ({ user: { login }, body: marker(verdict, sha, reviewer), created_at: ago(min), html_url: "https://example.com/c/1" })));

function carryTable(over = {}) {
  return {
    [`api repos/owner/repo/compare/main...${SHA}`]: JSON.stringify({
      status: "ahead",
      behind_by: 0,
      ahead_by: 2,
      total_commits: 2,
      commits: [carryCommit(CARRY_SH, [OLD]), carryCommit(SHA, [CARRY_SH, OLD])],
      files: carryFiles(),
    }),
    [`api repos/owner/repo/compare/${CARRY_SH}...${SHA}`]: JSON.stringify({
      status: "ahead",
      behind_by: 0,
      ahead_by: 1,
      total_commits: 1,
      commits: [carryCommit(SHA, [CARRY_SH, OLD])],
    }),
    [`api repos/owner/repo/compare/main...${CARRY_SH}`]: JSON.stringify(carryBaseToVerdict()),
    [`api repos/owner/repo/compare/main...${OLD}`]: JSON.stringify({ status: "identical", behind_by: 0, ahead_by: 0 }),
    [CARRY_COMMENTS]: carryComments([["author", "ready", CARRY_SH, 30]]),
    ...over,
  };
}

function carryTwoTable(over = {}) {
  return {
    [`api repos/owner/repo/compare/main...${SHA}`]: JSON.stringify({
      status: "ahead",
      behind_by: 0,
      ahead_by: 3,
      total_commits: 3,
      commits: [carryCommit(CARRY_SH, [OLD]), carryCommit(CARRY_M, [CARRY_SH, OLD]), carryCommit(SHA, [CARRY_M, CARRY_BASE])],
      files: carryFiles(),
    }),
    [`api repos/owner/repo/compare/${CARRY_SH}...${SHA}`]: JSON.stringify({
      status: "ahead",
      behind_by: 0,
      ahead_by: 2,
      total_commits: 2,
      commits: [carryCommit(CARRY_M, [CARRY_SH, OLD]), carryCommit(SHA, [CARRY_M, CARRY_BASE])],
    }),
    [`api repos/owner/repo/compare/main...${CARRY_SH}`]: JSON.stringify({
      status: "diverged",
      behind_by: 1,
      ahead_by: 1,
      total_commits: 1,
      commits: [carryCommit(CARRY_SH, [OLD])],
      files: carryFiles(CARRY_SHIFTED),
    }),
    [`api repos/owner/repo/compare/main...${OLD}`]: JSON.stringify({ status: "behind", behind_by: 1, ahead_by: 0 }),
    [`api repos/owner/repo/compare/main...${CARRY_BASE}`]: JSON.stringify({ status: "identical", behind_by: 0, ahead_by: 0 }),
    [CARRY_COMMENTS]: carryComments([["author", "ready", CARRY_SH, 30]]),
    ...over,
  };
}

test("fetch layer: a ready verdict on an ancestor commit carries over one clean base merge", () => {
  const { gh } = fakeGh(carryTable());
  const r = check({ gh, number: 7, config: carryConfig(), settings: {}, now: NOW });
  assert.equal(r.status, "ready", JSON.stringify(r.reasons));
  assert.deepEqual(r.reasons, []);
  assert.equal(r.carried, `verdict carried from ${CARRY_SH} over 1 base merge`);
});

test("fetch layer: two chained clean base merges carry the verdict over 2 base merges", () => {
  const { gh } = fakeGh(carryTwoTable());
  const r = check({ gh, number: 7, config: carryConfig(), settings: {}, now: NOW });
  assert.equal(r.status, "ready", JSON.stringify(r.reasons));
  assert.equal(r.carried, `verdict carried from ${CARRY_SH} over 2 base merges`);
});

test("fetch layer: extra compare data is read only when the flag is on and the verdict names another commit", () => {
  const off = fakeGh(carryTable());
  const offResult = check({ gh: off.gh, number: 7, config: { ...carryConfig(), carryVerdictOverBaseMerge: false }, settings: {}, now: NOW });
  assert.equal(offResult.status, "blocked");
  has(offResult, "older commit");
  assert.ok(!off.calls.some((c) => c.includes(`compare/${CARRY_SH}...`) || c.includes(`compare/main...${CARRY_SH}`)));

  const onHead = fakeGh();
  const headResult = check({ gh: onHead.gh, number: 7, config: carryConfig(), settings: {}, now: NOW });
  assert.equal(headResult.status, "ready");
  assert.equal(headResult.carried, undefined);
  assert.ok(!onHead.calls.some((c) => c.includes(`compare/${CARRY_SH}...`) || c.includes(`compare/main...${CARRY_SH}`)));
});

test("a refused carry keeps the older-commit block and adds the reason", () => {
  const conflict = { ...carryBaseToVerdict(), files: [{ filename: "src/a.js", status: "modified", patch: "@@ -1,2 +1,2 @@\n same\n-old\n+other" }] };
  const { gh } = fakeGh(carryTable({ [`api repos/owner/repo/compare/main...${CARRY_SH}`]: JSON.stringify(conflict) }));
  const r = check({ gh, number: 7, config: carryConfig(), settings: {}, now: NOW });
  assert.equal(r.status, "blocked");
  has(r, "older commit");
  has(r, 'patch for "src/a.js" against main differs');
  const missing = fakeGh(carryTable({ [`api repos/owner/repo/compare/main...${SHA}`]: JSON.stringify({ status: "ahead", behind_by: 0, ahead_by: 2, total_commits: 2, commits: [carryCommit(CARRY_SH, [OLD]), carryCommit(SHA, [CARRY_SH, OLD])] }) }));
  const cut = check({ gh: missing.gh, number: 7, config: carryConfig(), settings: {}, now: NOW });
  assert.equal(cut.status, "blocked");
  has(cut, "older commit");
  has(cut, "patch against main is missing");
});

test("fetch layer: an API error in any carry compare fails closed", () => {
  const cases = [
    [`api repos/owner/repo/compare/${CARRY_SH}...${SHA}`, "cannot compare", "HTTP 500"],
    [`api repos/owner/repo/compare/main...${CARRY_SH}`, "cannot read the judged commit list", "HTTP 502"],
    [`api repos/owner/repo/compare/main...${OLD}`, "cannot tell whether", "HTTP 503"],
  ];
  for (const [key, expected, error] of cases) {
    const { gh } = fakeGh(carryTable({ [key]: new Error(error) }));
    const r = check({ gh, number: 7, config: carryConfig(), settings: {}, now: NOW });
    assert.equal(r.status, "blocked", key);
    has(r, "older commit");
    has(r, expected);
    has(r, error);
    assert.equal(r.carried, undefined);
  }
});

test("fetch layer: an empty answer for any carry compare fails closed", () => {
  const cases = [
    [`api repos/owner/repo/compare/${CARRY_SH}...${SHA}`, "cannot compare"],
    [`api repos/owner/repo/compare/main...${CARRY_SH}`, "cannot read the judged commit list"],
    [`api repos/owner/repo/compare/main...${OLD}`, "cannot tell whether"],
  ];
  for (const [key, expected] of cases) {
    const { gh } = fakeGh(carryTable({ [key]: null }));
    const r = check({ gh, number: 7, config: carryConfig(), settings: {}, now: NOW });
    assert.equal(r.status, "blocked", key);
    has(r, "older commit");
    has(r, expected);
    has(r, "no compare answer");
    assert.equal(r.carried, undefined);
  }
});

test("the carry flag off keeps the old block and a non-boolean flag blocks as invalid config", () => {
  const { gh } = fakeGh(carryTable());
  const off = check({ gh, number: 7, config: { ...good().config, carryVerdictOverBaseMerge: false }, settings: {}, now: NOW });
  assert.equal(off.status, "blocked");
  has(off, "older commit");
  assert.ok(!off.reasons.some((x) => x.includes("not ready")));
  const bad = check({ gh, number: 7, config: { ...good().config, carryVerdictOverBaseMerge: "yes" }, settings: {}, now: NOW });
  assert.equal(bad.status, "blocked");
  has(bad, "carryVerdictOverBaseMerge");
  has(bad, "must be true or false");
});

test("a must-fix or cannot-verify verdict on the judged commit refuses to carry", () => {
  for (const verdict of ["must-fix", "cannot-verify"]) {
    const { gh } = fakeGh(carryTable({ [CARRY_COMMENTS]: carryComments([["author", verdict, CARRY_SH, 30]]) }));
    const r = check({ gh, number: 7, config: carryConfig(), settings: {}, now: NOW });
    assert.equal(r.status, "blocked", verdict);
    has(r, "older commit");
    has(r, `is ${verdict}, not ready`);
  }
});

test("a verdict from an untrusted author cannot be carried", () => {
  const { gh, calls } = fakeGh(carryTable({ [CARRY_COMMENTS]: carryComments([["stranger", "ready", CARRY_SH, 30]]) }));
  const r = check({ gh, number: 7, config: carryConfig(), settings: {}, now: NOW });
  assert.equal(r.status, "blocked");
  has(r, "ignored a verdict from stranger: not a trusted reviewer");
  has(r, "no agent verdict");
  assert.equal(r.carried, undefined);
  assert.ok(!calls.some((c) => c.includes(`compare/${CARRY_SH}...`)));
});

test("red CI on the head refuses the carry and blocks the check", () => {
  const checks = JSON.stringify({ total_count: 3, check_runs: [run(1, "test", { conclusion: "failure" }), run(2, "lint"), run(3, "gate")] });
  const { gh } = fakeGh(carryTable({ [CARRY_CHECKS]: checks }));
  const r = check({ gh, number: 7, config: carryConfig(), settings: {}, now: NOW });
  assert.equal(r.status, "blocked");
  has(r, '"test" failure');
  has(r, "older commit");
  has(r, "required checks are not green");
  assert.equal(r.carried, undefined);
});

test("pending CI on the head leaves a carried verdict unfinished instead of blocked", () => {
  const checks = JSON.stringify({ total_count: 3, check_runs: [run(1, "test", { status: "in_progress", conclusion: null }), run(2, "lint"), run(3, "gate")] });
  const { gh } = fakeGh(carryTable({ [CARRY_CHECKS]: checks }));
  const r = check({ gh, number: 7, config: carryConfig(), settings: {}, now: NOW });
  assert.equal(r.status, "unfinished", JSON.stringify(r.reasons));
  has(r, '"test" is still running');
  assert.ok(!r.reasons.some((x) => x.includes("older commit")), `a pending check must not refuse the carry: ${JSON.stringify(r.reasons)}`);
  assert.ok(!r.reasons.some((x) => x.includes("required checks are not green")), JSON.stringify(r.reasons));
  assert.equal(r.carried, undefined);
});

test("a failed required check refuses the carry and blocks while another check is still running", () => {
  const checks = JSON.stringify({ total_count: 3, check_runs: [run(1, "test", { status: "in_progress", conclusion: null }), run(2, "lint", { conclusion: "failure" }), run(3, "gate")] });
  const { gh } = fakeGh(carryTable({ [CARRY_CHECKS]: checks }));
  const r = check({ gh, number: 7, config: carryConfig(), settings: {}, now: NOW });
  assert.equal(r.status, "blocked", JSON.stringify(r.reasons));
  has(r, '"lint" failure');
  has(r, "older commit");
  has(r, "required checks are not green");
  assert.equal(r.carried, undefined);
});

test("the review bot still must be asked after the head commit and answer for the head", () => {
  const settings = { reviewBot: BOT };
  const config = carryConfig({ reviewBot: true });
  const noAsk = fakeGh(carryTable({
    [CARRY_COMMENTS]: carryComments([["author", "ready", CARRY_SH, 30]]),
  }));
  const r1 = check({ gh: noAsk.gh, number: 7, config, settings, now: NOW });
  assert.equal(r1.status, "blocked");
  has(r1, "ask the bot");
  const oldAnswer = fakeGh(carryTable({
    [CARRY_COMMENTS]: JSON.stringify([
      ...JSON.parse(carryComments([["author", "ready", CARRY_SH, 30]])),
      ask(20),
      answer(10, marker("ready", CARRY_SH, "bot")),
    ]),
  }));
  const r2 = check({ gh: oldAnswer.gh, number: 7, config, settings, now: NOW });
  assert.equal(r2.status, "blocked");
  has(r2, "bot verdict is for an older commit");
});

test("main: a carried verdict is printed on a ready gate", async () => {
  await inTempRepo(carryConfig(), async () => {
    const { gh } = fakeGh(carryTable());
    const r = await capture(() => main(["--pr", "7"], { gh, now: () => NOW }));
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, new RegExp(`verdict carried from ${CARRY_SH} over 1 base merge`));
    assert.match(r.out, new RegExp(`gh pr merge 7 --squash --match-head-commit ${SHA}`));
  });
});
