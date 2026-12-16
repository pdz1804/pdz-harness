import "./git-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { board, COLUMNS } from "../scripts/lib/board.mjs";
import { branchMatches, deriveFiles, filesCheck, filesMove, filesRelease, filesStatus, planStart, readGit } from "../scripts/lib/files-tracker.mjs";
import { trackerOf } from "../scripts/lib/settings.mjs";
import { check, derive, findDrift, main, marker, move, parsePlan, readLabels, release, rewritePlan, setMark, status, sync } from "../scripts/track.mjs";

const PLAN = `---
title: v1.2.0, a goal
status: ready
release: v1.2.0
---

## Tasks

| # | Task | Files | Depends on | Tests | Done when | Status |
|---|---|---|---|---|---|---|
| 1 | second | b.mjs | 2 | unit | b works | todo |
| 2 | first | a.mjs | - | unit | a works | todo |
`;

// Answers like gh, from a small in-memory repo, and records every write.
function fake({ issues = [], milestones = [], prs = [] } = {}) {
  const writes = [];
  let next = 100;
  const flag = (args, name) => args[args.indexOf(name) + 1];
  const text = (args) => {
    const line = args.join(" ");
    if (line.startsWith("repo view")) return "o/r\n";
    writes.push(args);
    if (line.startsWith("issue create")) {
      const n = ++next;
      issues.push({ number: n, title: flag(args, "--title"), body: flag(args, "--body"), state: "OPEN", labels: flag(args, "--label").split(",").map((name) => ({ name })), milestone: { title: flag(args, "--milestone") }, linked: args.includes("--parent") });
      return `https://github.com/o/r/issues/${n}\n`;
    }
    if (line.startsWith("api repos/o/r/milestones -f")) milestones.push({ number: 1, title: "v1.2.0", state: "open" });
    return "";
  };
  const json = (args) => {
    const line = args.join(" ");
    if (line.includes("milestones?")) return milestones;
    if (line.startsWith("issue view")) return issues.find((i) => i.number === Number(args[2]));
    if (line.startsWith("issue list")) return issues;
    if (line.startsWith("pr list")) return prs;
    if (line.includes("/sub_issues")) return issues.filter((i) => i.linked);
    throw new Error(`unexpected: ${line}`);
  };
  return { text, json, writes, issues, milestones };
}
const writesOf = (gh, start) => gh.writes.filter((a) => a.join(" ").startsWith(start));

test("parsePlan orders blockers first and refuses bad tables", () => {
  assert.deepEqual(parsePlan(PLAN).tasks.map((t) => t.id), ["2", "1"]);
  assert.throws(() => parsePlan(PLAN.replace("release: v1.2.0", "release: next")), /release: vX\.Y\.Z/);
  assert.throws(() => parsePlan(PLAN.replace("| 2 | unit | b works", "| 9 | unit | b works")), /not in the table/);
  assert.throws(() => parsePlan(PLAN.replace("| a.mjs | - |", "| a.mjs | 1 |")), /circle/);
  assert.throws(() => parsePlan(PLAN.replace("| Status |", "| Owner |")), /"Status" or "Issue"/);
});

test("sync creates a milestone, a parent and sub-issues, and a second run creates nothing", () => {
  const gh = fake();
  const first = sync({ gh, planText: PLAN, planPath: "plans/v1.2.0/plan.md" });
  assert.equal(first.status, "ok");
  assert.equal(writesOf(gh, "issue create").length, 3);
  assert.equal(writesOf(gh, "label create").length, readLabels().length);
  const [parent, blocker, blocked] = gh.issues;
  assert.ok(blocker.body.includes(marker("v1.2.0", "2")));
  assert.ok(blocked.body.includes(`**Depends on:** #${blocker.number}`));
  assert.ok(writesOf(gh, "issue create")[1].includes(String(parent.number)), "task is a sub-issue of the release");
  assert.match(first.text, /\| Done when \| Issue \|/);
  assert.match(first.text, new RegExp(`\\| b works \\| #${blocked.number} \\|`));

  gh.writes.length = 0;
  const again = sync({ gh, planText: first.text, planPath: "plans/v1.2.0/plan.md" });
  assert.equal(again.title, "nothing to create");
  assert.equal(writesOf(gh, "issue create").length, 0);
});

test("sync keeps done rows without an issue, drops them from dependencies, and a second run changes nothing", () => {
  const plan = PLAN.replace("| unit | a works | todo |", "| unit | a works | done |").replace("| 2 | unit | b works", "| 2 | unit | b works");
  const gh = fake();
  const first = sync({ gh, planText: plan, planPath: "p.md" });
  assert.equal(writesOf(gh, "issue create").length, 2, "release issue and the one open task");
  const blocked = gh.issues.find((i) => i.title === "second");
  assert.ok(blocked.body.includes("**Depends on:** nothing"));
  assert.ok(!gh.issues.some((i) => i.title === "first"));
  assert.match(first.text, /\| a works \| done \|/);
  assert.match(first.text, new RegExp(`\\| b works \\| #${blocked.number} \\|`));
  assert.deepEqual(Object.keys(first.numbers), ["1"]);

  gh.writes.length = 0;
  const again = sync({ gh, planText: first.text, planPath: "p.md" });
  assert.equal(again.title, "nothing to create");
  assert.equal(gh.writes.filter((a) => a[0] === "issue").length, 0);
  assert.equal(again.text, first.text);
});

test("sync warns when a done row still has an open issue, and leaves the plan text alone", () => {
  const plan = PLAN.replace("| unit | a works | todo |", "| unit | a works | done |");
  const gh = fake({ issues: [task(50, { body: `${marker("v1.2.0", "2")}\n**Depends on:** nothing`, milestone: { title: "v1.2.0" } })], milestones: [{ number: 1, title: "v1.2.0", state: "open" }] });
  const result = sync({ gh, planText: plan, planPath: "p.md" });
  assert.ok(result.lines.includes("task 2 is marked done but #50 is open: close it"));
  assert.ok(!("2" in result.numbers));
  assert.match(result.text, /\| a works \| done \|/);
});

// status and check read issues only, so a done row without an issue is invisible to them; this guards that.
test("status and check in github mode, after a sync with a done row, report nothing wrong", () => {
  const gh = fake();
  sync({ gh, planText: PLAN.replace("| unit | a works | todo |", "| unit | a works | done |"), planPath: "p.md" });
  assert.equal(status({ gh, release: "v1.2.0" }).tasks.length, 1);
  assert.equal(check({ gh }).status, "ok");
});

test("sync refuses private text, a closed milestone, and writes nothing on a dry run", () => {
  const gh = fake();
  const leaked = sync({ gh, planText: PLAN.replace("a works", "mail bob@corp.io"), planPath: "p.md" }); // pdz-private-ok
  assert.equal(leaked.status, "blocked");
  const closed = sync({ gh: fake({ milestones: [{ number: 1, title: "v1.2.0", state: "closed" }] }), planText: PLAN, planPath: "p.md" });
  assert.equal(closed.status, "blocked");
  assert.equal(sync({ gh, planText: PLAN, planPath: "p.md", dryRun: true }).title, "would create");
  assert.equal(gh.writes.length, 0);
});

const task = (number, extra = {}) => ({ number, title: `t${number}`, state: "OPEN", body: `${marker("v1.2.0", String(number))}\n**Depends on:** nothing`, labels: [], ...extra });
const label = (name) => ({ labels: [{ name }] });

test("state comes from GitHub facts alone", () => {
  const issues = [
    task(1, { state: "CLOSED" }),
    task(2),
    task(3, { body: `${marker("v1.2.0", "3")}\n**Depends on:** #2` }),
    task(4, label("status:in-progress")),
    task(5, label("human-only")),
    task(6, label("status:in-progress")),
    task(7, { body: marker("v1.2.0", "release") }),
  ];
  const rows = derive(issues, [{ number: 50, closingIssuesReferences: [{ number: 6 }] }]);
  assert.deepEqual(rows.map((r) => [r.number, r.state]), [[1, "done"], [2, "ready"], [3, "blocked"], [4, "in-progress"], [5, "human"], [6, "review"]]);
});

test("move refuses a taken, waiting, closed or person-only task", () => {
  const gh = fake({ issues: [task(1, label("status:in-progress")), task(2, label("human-only")), task(3, { state: "CLOSED" }), task(4, { body: "**Depends on:** #1" }), task(5)] });
  for (const number of [1, 2, 3, 4]) assert.equal(move({ gh, number, to: "in-progress" }).status, "blocked", `#${number}`);
  assert.equal(move({ gh, number: 5, to: "blocked" }).status, "blocked", "a block needs a reason");
  assert.equal(gh.writes.length, 0);
  assert.equal(move({ gh, number: 5, to: "in-progress" }).status, "ok");
  assert.ok(gh.writes[0].includes("status:in-progress"));
  assert.throws(() => move({ gh, number: 5, to: "done" }), /state must be one of/);
});

test("a release with an open task is refused, and closing closes parent and milestone", () => {
  const parent = task(9, { body: marker("v1.2.0", "release") });
  const milestones = [{ number: 3, title: "v1.2.0", state: "open" }];
  const open = release({ gh: fake({ issues: [parent, task(1)], milestones }), version: "v1.2.0", close: true });
  assert.equal(open.status, "blocked");
  const gh = fake({ issues: [parent, task(1, { state: "CLOSED" })], milestones });
  assert.equal(release({ gh, version: "v1.2.0", close: true }).status, "ok");
  assert.equal(writesOf(gh, "issue close 9").length, 1);
  assert.ok(gh.writes.some((a) => a.join(" ").includes("milestones/3 -f state=closed")));
  assert.equal(release({ gh, version: "v9.9.9" }).status, "blocked");
});

test("drift names each record somebody forgot", () => {
  const found = findDrift({
    issues: [task(1, { body: marker("v1.2.0", "release"), state: "CLOSED" }), task(2), task(3, { state: "CLOSED", ...label("status:blocked") })],
    milestones: [{ title: "v1.1.0", state: "open", open_issues: 0, closed_issues: 4 }],
    merged: [
      { number: 8, mergedAt: "2026-02-01", labels: [], closingIssuesReferences: [] },
      { number: 7, mergedAt: "2026-02-01", labels: [{ name: "no-issue" }], closingIssuesReferences: [] },
      { number: 6, mergedAt: "2025-01-01", labels: [], closingIssuesReferences: [] },
    ],
    since: "2026-01-01",
  });
  assert.equal(found.length, 4);
  assert.ok(found.some((l) => l.includes("#8")));
  assert.equal(check({ gh: fake() }).status, "ok");
});

test("the board is skipped, not failed, when the token has no project scope", () => {
  const gh = {
    text: () => "o/r\n",
    json: () => {
      throw new Error("error: your authentication token is missing required scopes [read:project]");
    },
  };
  const r = board({ gh });
  assert.equal(r.status, "blocked");
  assert.match(r.reasons[0], /gh auth refresh -s project/);
});

test("the board never rewrites the columns of a board that exists", () => {
  const writes = [];
  const gh = {
    text: (a) => (a[0] === "repo" ? "o/r\n" : (writes.push(a), "")),
    json: (a) => (a[1] === "list" ? { projects: [{ number: 1, title: "r delivery", id: "P" }] } : { fields: [{ name: "Status", id: "F", options: [{ name: "Todo", id: "1" }] }] }),
    graphql: () => assert.fail("columns must not be replaced"),
  };
  assert.equal(board({ gh }).status, "blocked");
  assert.equal(writes.length, 0);
  assert.equal(COLUMNS.length, 5);
});

test("a task that lost its parent is linked again, not created again", () => {
  const gh = fake();
  const first = sync({ gh, planText: PLAN, planPath: "p.md" });
  gh.issues[2].linked = false;
  gh.writes.length = 0;
  sync({ gh, planText: first.text, planPath: "p.md" });
  assert.equal(writesOf(gh, "issue create").length, 0);
  assert.deepEqual(writesOf(gh, "issue edit").map((a) => a[2]), [String(gh.issues[2].number)]);
});

test("a task moved to another release or parent is left where it is", () => {
  const gh = fake();
  const first = sync({ gh, planText: PLAN, planPath: "p.md" });
  Object.assign(gh.issues[1], { linked: false, milestone: { title: "v1.3.0" } });
  Object.assign(gh.issues[2], { linked: false, parent: { number: 999 } });
  gh.writes.length = 0;
  sync({ gh, planText: first.text, planPath: "p.md" });
  assert.equal(writesOf(gh, "issue edit").length, 0);
});

test("reading a large repo is not refused", () => {
  const gh = fake({ issues: Array.from({ length: 1500 }, (_, i) => ({ number: i, body: "", state: "OPEN", labels: [] })) });
  assert.equal(check({ gh }).status, "ok");
  assert.equal(status({ gh }).status, "ok");
});

test("a cut-off issue list stops the sync, and odd task numbers are refused", () => {
  const gh = fake({ milestones: [{ number: 1, title: "v1.2.0", state: "open" }], issues: Array.from({ length: 1000 }, (_, i) => ({ number: i, body: "" })) });
  assert.throws(() => sync({ gh, planText: PLAN, planPath: "p.md" }), /incomplete/);
  assert.equal(gh.writes.length, 0);
  assert.throws(() => parsePlan(PLAN.replace("| 1 | second", "| 1.1 | second")), /may hold only/);
});

test("drift starts at the first marked issue, not at any issue that mentions the words", () => {
  const gh = fake({
    issues: [{ number: 1, body: "about a pdz task", state: "OPEN", labels: [], createdAt: "2025-01-01" }, task(2, { createdAt: "2026-03-01" })],
    prs: [{ number: 9, mergedAt: "2026-02-01", labels: [], closingIssuesReferences: [] }],
  });
  assert.equal(check({ gh }).status, "ok");
});

test("an empty board left half made is finished, with organization views", () => {
  const calls = [];
  let options = ["Todo", "In Progress", "Done"];
  const gh = {
    text: (a) => (a[0] === "repo" ? "acme/r\n" : (calls.push(a.join(" ")), "")),
    json: (a) => {
      if (a[0] === "api") return { type: "Organization", id: 1 };
      if (a[0] === "project" && a[1] === "list") return { projects: [{ number: 1, title: "r delivery", id: "P" }] };
      if (a[1] === "field-list") return { fields: [{ name: "Status", id: "F", options: options.map((name) => ({ name, id: name })) }] };
      if (a[1] === "item-list") return { items: [] };
      return [];
    },
    graphql: () => (options = COLUMNS.map((c) => c.name)),
  };
  assert.equal(board({ gh }).status, "ok");
  assert.equal(calls.filter((c) => c.includes("orgs/acme/projectsV2/1/views")).length, 3);
});

// ---- tracker setting ----

test("trackerOf accepts only exact values and fails closed on the rest", () => {
  assert.equal(trackerOf(null), "files");
  assert.equal(trackerOf({}), "files");
  assert.equal(trackerOf({ tracker: "files" }), "files");
  assert.equal(trackerOf({ tracker: "github" }), "github");
  assert.equal(trackerOf({ tracking: true }), "github");
  assert.equal(trackerOf({ tracking: false }), "files");
  assert.equal(trackerOf({ tracker: "github", tracking: true }), "github", "agreeing keys are allowed");
  assert.equal(trackerOf({ tracker: "files", tracking: false }), "files");
  for (const bad of [{ tracker: "Github" }, { tracker: "GITHUB" }, { tracker: true }, { tracker: null }, { tracker: "" }, { tracker: "gitlab" }, { tracking: "true" }, { tracking: "false" }, { tracking: 1 }, { tracking: null }, { tracker: "files", tracking: true }, { tracker: "github", tracking: false }]) {
    assert.throws(() => trackerOf(bad), /\.pdz\/config\.json/, JSON.stringify(bad));
  }
});

// ---- files mode ----

const FILES_PLAN = `---
title: v1.2.0, a goal
status: in-progress
release: v1.2.0
created: 2026-12-01
---

## Tasks

| # | Task | Files | Depends on | Tests | Done when | Note | Status |
|---|---|---|---|---|---|---|---|
| T1 | first | a.mjs | - | unit | a works |  | todo |
| T2 | second | b.mjs | T1 | unit | b works | waits for review | todo |
| T10 | tenth | c.mjs | - | unit | c works |  | done |
`;
const filesPlan = () => parsePlan(FILES_PLAN);
const SINCE = "2026-12-01T00:00:00Z";
const nothing = { branches: [], worktrees: [] };
const pr = (number, head, base = "main", extra = {}) => ({ number, headRefName: head, baseRefName: base, mergedAt: "2026-12-10T10:00:00Z", ...extra });

// Answers like gh for a pull request search; the search is loose on purpose, as GitHub's is.
function filesGh({ base = "main", merged = [], open = [], failBase = false, missing = false } = {}) {
  const calls = [];
  const json = (args) => {
    if (missing) throw new Error("spawnSync gh ENOENT");
    const line = args.join(" ");
    calls.push(line);
    if (line.startsWith("repo view --json defaultBranchRef")) {
      if (failBase) throw new Error("gh repo view failed: network");
      return { defaultBranchRef: { name: base } };
    }
    assert.ok(line.startsWith("pr list --state"), `unexpected gh call: ${line}`);
    const state = args[args.indexOf("--state") + 1];
    const term = args[args.indexOf("--search") + 1].replace("head:", "");
    assert.ok(["merged", "open"].includes(state), `only merged and open are asked for, not ${state}`);
    assert.equal(args[args.indexOf("--limit") + 1], "100");
    return (state === "merged" ? merged : open).filter((p) => p.headRefName.includes(term));
  };
  return { json, text: () => assert.fail("files mode never writes to GitHub"), calls };
}
const derived = (over = {}) => Object.fromEntries(deriveFiles({ tasks: filesPlan().tasks, git: nothing, since: SINCE, ...over }).map((r) => [r.id, r]));

test("parsePlan accepts a Note column before Status and a mark can be written back", () => {
  const plan = filesPlan();
  assert.equal(plan.tasks[1].note, "waits for review");
  assert.equal(plan.tasks[1].status, "todo");
  const text = setMark(plan, "T2", "done");
  assert.match(text, /\| T2 \| second .* \| waits for review \| done \|/);
  assert.equal(text.split("\n").length, FILES_PLAN.split("\n").length);
  assert.throws(() => parsePlan(FILES_PLAN.replace("| Note | Status |", "| Status | Note |")), /"Status" or "Issue"/);
  assert.equal(parsePlan(PLAN).tasks[0].note, "", "a plan without Note still parses");
});

test("a task's branch is its lowercase id or the id and a dash, so t1 never matches t10", () => {
  assert.ok(branchMatches("task/t1", "T1"));
  assert.ok(branchMatches("task/t1-tracker", "T1"));
  assert.ok(!branchMatches("task/t10-miner", "T1"));
  assert.ok(!branchMatches("task/t1x", "T1"));
  assert.ok(!branchMatches("plan/v0.3.0", "T1"));
  assert.ok(!branchMatches("feature/t1-x", "T1"));
  const rows = derived({ gh: filesGh({ merged: [pr(9, "task/t10-miner")] }), git: { branches: ["task/t10-miner"], worktrees: [] } });
  assert.equal(rows.T10.state, "done");
  assert.equal(rows.T1.state, "todo", "a t10 pull request and branch say nothing about t1");
});

test("state precedence is merged, then open, then worktree or branch, then todo", () => {
  const git = { branches: ["task/t1-a", "task/t2-b"], worktrees: [{ path: "/w/t10", branch: "task/t10-c" }] };
  const gh = filesGh({ merged: [pr(5, "task/t1-a")], open: [pr(6, "task/t1-a-fix"), pr(7, "task/t2-b")] });
  const rows = derived({ gh, git });
  assert.deepEqual([rows.T1.state, rows.T1.pr], ["done", 5]);
  assert.deepEqual([rows.T2.state, rows.T2.pr], ["review", 7]);
  assert.equal(rows.T10.state, "in-progress", "a worktree alone");
  const none = derived({ gh: filesGh() });
  assert.deepEqual([none.T1.state, none.T2.state, none.T10.state], ["todo", "todo", "todo"]);
  assert.equal(derived({ gh: filesGh(), git: { branches: ["task/t2-b"], worktrees: [] } }).T2.state, "in-progress", "a branch alone");
});

test("a closed pull request that was not merged is never asked for, so it is not done", () => {
  const gh = filesGh();
  derived({ gh });
  assert.ok(gh.calls.every((c) => !c.includes("--state closed") && !c.includes("--state all")));
  assert.ok(gh.calls.some((c) => c.includes("--state merged") && c.includes("--search head:task/t1 ") && c.includes("--json number,headRefName,baseRefName,mergedAt --limit 100")));
  assert.ok(gh.calls.some((c) => c.includes("--state open")));
});

test("a merge into any base but the default branch is not done", () => {
  const rows = derived({ gh: filesGh({ base: "main", merged: [pr(5, "task/t1-a", "release/next")] }) });
  assert.equal(rows.T1.state, "todo");
  assert.equal(derived({ gh: filesGh({ base: "trunk", merged: [pr(5, "task/t1-a", "trunk")] }) }).T1.state, "done", "the default branch is read, not assumed to be main");
});

test("a failed default-branch lookup is unknown, never a guess of main", () => {
  const gh = filesGh({ failBase: true, merged: [pr(5, "task/t1-a", "main")] });
  const rows = derived({ gh, git: { branches: ["task/t1-a"], worktrees: [] } });
  assert.deepEqual([rows.T1.state, rows.T2.state, rows.T10.state], ["unknown", "unknown", "unknown"]);
  assert.equal(rows.T1.local, "in-progress");
  assert.ok(gh.calls.every((c) => !c.startsWith("pr list")), "no pull request is judged without a base");
  const plan = filesPlan();
  const result = filesCheck({ plan, rows: Object.values(rows), git: nothing });
  assert.equal(result.status, "blocked");
  assert.ok(result.reasons.every((r) => r.startsWith("cannot verify")));
});

test("without gh the state is unknown, status says review is unknown, check and release cannot verify", () => {
  const plan = filesPlan();
  const rows = deriveFiles({ tasks: plan.tasks, git: { branches: ["task/t2-b"], worktrees: [] }, gh: filesGh({ missing: true }) });
  assert.ok(rows.every((r) => r.state === "unknown"));
  const shown = filesStatus({ plan, rows });
  assert.match(shown.lines[1], /unknown .*review unknown, local: in-progress/);
  assert.match(filesCheck({ plan, rows, git: nothing }).reasons[0], /^cannot verify T1/);
  const rel = filesRelease({ plan, rows });
  assert.equal(rel.status, "blocked");
  assert.match(rel.reasons[0], /^cannot verify/);
});

test("exactly 100 rows may be cut short, so the state is unknown; 99 is fine", () => {
  const fill = (n) => Array.from({ length: n }, (_, i) => pr(1000 + i, `task/t1x-${i}`));
  assert.equal(derived({ gh: filesGh({ merged: fill(100) }) }).T1.state, "unknown");
  assert.equal(derived({ gh: filesGh({ open: fill(100) }) }).T1.state, "unknown");
  assert.match(derived({ gh: filesGh({ merged: fill(100) }) }).T1.why, /cut short/);
  assert.equal(derived({ gh: filesGh({ merged: fill(99) }) }).T1.state, "todo");
});

test("a pull request merged before the plan was created does not mark a reused task id done", () => {
  const old = pr(3, "task/t1-old", "main", { mergedAt: "2026-11-30T23:00:00Z" });
  assert.equal(derived({ gh: filesGh({ merged: [old] }) }).T1.state, "todo");
  const same = pr(4, "task/t1-new", "main", { mergedAt: "2026-12-01T00:30:00Z" });
  assert.equal(derived({ gh: filesGh({ merged: [old, same] }) }).T1.state, "done");
  const blind = derived({ gh: filesGh({ merged: [old] }), since: undefined });
  assert.equal(blind.T1.state, "unknown", "no cut-off: an old merge cannot be told from this release's");
  assert.match(blind.T1.why, /not known/);
  assert.equal(derived({ gh: filesGh({ merged: [{ ...same, mergedAt: null }] }) }).T1.state, "unknown", "no merge time");
  assert.equal(derived({ gh: filesGh() }).T1.state, "todo", "nothing merged needs no cut-off");
  assert.equal(derived({ gh: filesGh({ merged: [{ ...same, mergedAt: SINCE }] }) }).T1.state, "done", "a merge at the cut-off itself counts");
  assert.equal(derived({ gh: filesGh({ merged: [same] }), since: "2026-12-01T07:00:00+07:00" }).T1.state, "done", "offsets compare as times");
  assert.equal(derived({ gh: filesGh({ merged: [same] }), since: "2026-12-01T09:00:00+00:00" }).T1.state, "todo", "a same-day release is separated by time");
});

test("planStart is the oldest commit that added the plan, and null when it cannot be read", () => {
  const ask = (out, code = 0, shallow = "false") =>
    planStart("/r", "plans/v1/plan.md", (cmd, args) => {
      if (args[0] === "rev-parse") {
        assert.deepEqual(args, ["rev-parse", "--is-shallow-repository"]);
        return { code: 0, out: `${shallow}\n`, err: "" };
      }
      assert.deepEqual(args, ["log", "--diff-filter=A", "--format=%cI", "--", "plans/v1/plan.md"]);
      return { code, out, err: "" };
    });
  assert.equal(ask("2026-12-02T10:00:00+07:00\n2026-12-01T10:00:00+07:00\n"), "2026-12-01T10:00:00+07:00");
  assert.equal(ask(""), null, "not committed yet");
  assert.equal(ask("", 128), null);
  assert.equal(ask("garbage\n"), null);
  assert.equal(ask("2026-12-01T10:00:00+07:00\n", 0, "true"), null, "a shallow clone may hide the first commit");
  assert.equal(ask("2026-12-01T10:00:00+07:00\n", 0, "unknown"), null);
});

test("ids T1 and T1-fix: the longest plan id owns a branch and a pull request", () => {
  const plan = parsePlan(FILES_PLAN.replace("| T10 | tenth | c.mjs | - | unit | c works |  | done |", "| T1-fix | fix | c.mjs | - | unit | c works |  | todo |"));
  const ids = plan.tasks.map((t) => t.id);
  assert.ok(!branchMatches("task/t1-fix-login", "T1", ids));
  assert.ok(branchMatches("task/t1-fix-login", "T1-fix", ids));
  assert.ok(branchMatches("task/t1-other", "T1", ids));
  const rows = (over) => Object.fromEntries(deriveFiles({ tasks: plan.tasks, git: nothing, since: SINCE, ...over }).map((r) => [r.id, r.state]));
  assert.deepEqual(rows({ gh: filesGh({ merged: [pr(5, "task/t1-fix-login")] }) }), { T1: "todo", "T1-fix": "done", T2: "todo" });
  assert.deepEqual(rows({ gh: filesGh({ open: [pr(5, "task/t1-fix-login")] }) }), { T1: "todo", "T1-fix": "review", T2: "todo" });
  assert.deepEqual(rows({ gh: filesGh(), git: { branches: ["task/t1-fix-login"], worktrees: [] } }), { T1: "todo", "T1-fix": "in-progress", T2: "todo" });
  assert.deepEqual(rows({ gh: filesGh(), git: { branches: [], worktrees: [{ path: "/w", branch: "task/t1-fix" }] } }), { T1: "todo", "T1-fix": "in-progress", T2: "todo" });
  assert.deepEqual(rows({ gh: filesGh({ merged: [pr(6, "task/t1-a")] }) }), { T1: "done", "T1-fix": "todo", T2: "todo" });
  const git = { branches: [], worktrees: [{ path: "/w/fix", branch: "task/t1-fix-login" }] };
  const all = deriveFiles({ tasks: plan.tasks, git, gh: filesGh({ merged: [pr(5, "task/t1-fix-login")] }), since: SINCE });
  assert.ok(filesCheck({ plan, rows: all, git }).reasons.some((r) => r.includes("/w/fix") && r.includes("T1-fix, which is done")));
});

test("readGit lists task branches and worktrees without reading any registry", () => {
  const calls = [];
  const runner = (cmd, args) => {
    calls.push(args.join(" "));
    if (args[0] === "branch") return { code: 0, out: "task/t1-a\ntask/t2-b\n" };
    return { code: 0, out: "worktree /repo\nHEAD abc\nbranch refs/heads/main\n\nworktree /wt/t1\nHEAD def\nbranch refs/heads/task/t1-a\n\nworktree /wt/x\nHEAD 123\ndetached\n" };
  };
  const git = readGit("/repo", runner);
  assert.deepEqual(git.branches, ["task/t1-a", "task/t2-b"]);
  assert.deepEqual(git.worktrees.map((w) => w.branch), ["main", "task/t1-a", undefined]);
  assert.ok(calls[0].startsWith('branch --list task/*'));
  assert.throws(() => readGit("/repo", () => ({ code: 128, out: "", err: "not a repo" })), /not a repo/);
});

test("check lists merged tasks whose marks are not written, wrong done marks and stale worktrees", () => {
  const plan = filesPlan();
  const git = { branches: [], worktrees: [{ path: "/wt/t1", branch: "task/t1-a" }, { path: "/wt/t2", branch: "task/t2-b" }] };
  const rows = deriveFiles({ tasks: plan.tasks, git, gh: filesGh({ merged: [pr(5, "task/t1-a")] }), since: SINCE });
  const r = filesCheck({ plan, rows, git });
  assert.equal(r.status, "blocked");
  assert.ok(r.reasons.some((x) => x.startsWith("T1 is merged (pull request #5)")), "merged, mark not written");
  assert.ok(r.reasons.some((x) => x.startsWith("T10 is marked done but no merged")), "done with nothing merged");
  assert.ok(r.reasons.some((x) => x.includes("/wt/t1") && x.includes("T1, which is done")), "stale worktree");
  assert.ok(!r.reasons.some((x) => x.includes("T2") || x.includes("/wt/t2")), "in progress against todo is no disagreement");
  const written = parsePlan(setMark(plan, "T10", "todo").replace("| T1 | first | a.mjs | - | unit | a works |  | todo |", "| T1 | first | a.mjs | - | unit | a works |  | done |"));
  const after = filesCheck({ plan: written, rows, git: { branches: [], worktrees: [{ path: "/wt/t2", branch: "task/t2-b" }] } });
  assert.equal(after.status, "ok", JSON.stringify(after.reasons));
});

test("release passes only once every task is merged and its mark is written", () => {
  const plan = filesPlan();
  const rows = (merged) => deriveFiles({ tasks: plan.tasks, git: nothing, gh: filesGh({ merged }), since: SINCE });
  const all = [pr(1, "task/t1-a"), pr(2, "task/t2-b"), pr(3, "task/t10-c")];
  assert.equal(filesRelease({ plan, rows: rows(all) }).status, "blocked", "T1 and T2 are still marked todo");
  const marked = parsePlan(setMark(parsePlan(setMark(plan, "T1", "done")), "T2", "done"));
  assert.equal(filesRelease({ plan: marked, rows: rows(all), close: true }).status, "ok");
  const early = filesRelease({ plan: marked, rows: rows(all.slice(1)) });
  assert.equal(early.status, "blocked");
  assert.match(early.reasons[0], /^T1 is not done/);
});

test("move takes a task id and refuses the derived states and unproven done", () => {
  const plan = filesPlan();
  const rows = deriveFiles({ tasks: plan.tasks, git: nothing, gh: filesGh({ merged: [pr(5, "task/t1-a")] }), since: SINCE });
  const row = (id) => rows.find((r) => r.id === id);
  for (const to of ["in-progress", "review", "blocked", "needs-detail"]) {
    const r = filesMove({ plan, id: "T1", to, row: row("T1") });
    assert.equal(r.status, "blocked", to);
    assert.match(r.reasons[0], /never written/);
  }
  assert.throws(() => filesMove({ plan, id: "T1", to: "ready", row: row("T1") }), /todo or done/);
  assert.equal(filesMove({ plan, id: "T1", to: "done", row: row("T1") }).status, "ok");
  assert.equal(filesMove({ plan, id: "T2", to: "done", row: row("T2") }).status, "blocked", "nothing merged for T2");
  assert.equal(filesMove({ plan, id: "T1", to: "done", row: row("T1"), note: "x" }).status, "blocked");
  assert.equal(filesMove({ plan, id: "T9", to: "todo", row: undefined }).status, "blocked");
  assert.equal(filesMove({ plan, id: "T2", to: "todo", row: row("T2") }).status, "ok");
  const unknown = filesMove({ plan, id: "T1", to: "done", row: { id: "T1", state: "unknown", why: "no gh" } });
  assert.match(unknown.reasons[0], /cannot verify T1/);
});

async function capture(fn) {
  const write = process.stdout.write.bind(process.stdout);
  let out = "";
  process.stdout.write = (s) => ((out += s), true);
  try {
    return { code: await fn(), out };
  } finally {
    process.stdout.write = write;
  }
}

async function inRepo(planText, fn) {
  const root = mkdtempSync(join(tmpdir(), "pdz-track-"));
  try {
    mkdirSync(join(root, "plans", "v1.2.0"), { recursive: true });
    const file = join(root, "plans", "v1.2.0", "plan.md");
    writeFileSync(file, planText);
    return await fn(root, file);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("main in files mode refuses sync, labels and board and names the setting", async () => {
  await inRepo(FILES_PLAN, async (root, file) => {
    const gh = filesGh();
    for (const config of [null, {}, { tracker: "files" }, { tracking: false }]) {
      for (const argv of [["labels"], ["sync", "plans/v1.2.0/plan.md"], ["board"]]) {
        const r = await capture(() => main(argv, { gh, root, config }));
        assert.equal(r.code, 1, `${argv[0]} ${JSON.stringify(config)}`);
        assert.match(r.out, /"tracker": "github"/);
      }
    }
    assert.equal(readFileSync(file, "utf8"), FILES_PLAN, "nothing was rewritten");
    assert.deepEqual(gh.calls, [], "and gh was never called");
  });
});

test("main stops on a bad setting instead of picking a mode", async () => {
  await inRepo(FILES_PLAN, async (root) => {
    for (const config of [{ tracker: "Github" }, { tracking: "true" }, { tracker: "files", tracking: true }]) {
      for (const cmd of ["status", "sync", "labels", "move", "check", "release", "board"]) {
        await assert.rejects(() => main([cmd, "T1", "done", "--release", "v1.2.0"], { gh: filesGh(), root, config, git: nothing }), /\.pdz\/config\.json/, `${cmd} ${JSON.stringify(config)}`);
      }
    }
  });
});

test("main in files mode: status, move done, check and release work on the plan", async () => {
  await inRepo(FILES_PLAN, async (root, file) => {
    const gh = filesGh({ merged: [pr(5, "task/t1-a"), pr(6, "task/t2-b")] });
    const deps = { gh, root, config: { tracker: "files" }, git: nothing, since: SINCE };
    const shown = await capture(() => main(["status", "--release", "v1.2.0"], deps));
    assert.equal(shown.code, 0);
    assert.match(shown.out, /T1\s+done\s+first\s+\(pull request #5; plan says todo\)/);
    assert.match((await capture(() => main(["check", "--release", "v1.2.0"], deps))).out, /T1 is merged/);
    assert.equal((await capture(() => main(["release", "v1.2.0"], deps))).code, 1);
    assert.equal((await capture(() => main(["move", "T10", "done", "--release", "v1.2.0"], deps))).code, 1, "T10 has no merged pull request here");
    assert.equal((await capture(() => main(["move", "T2", "in-progress", "--release", "v1.2.0"], deps))).code, 1);
    for (const id of ["T1", "T2"]) assert.equal((await capture(() => main(["move", id, "done", "--release", "v1.2.0"], deps))).code, 0);
    const text = readFileSync(file, "utf8");
    assert.match(text, /\| a works \|  \| done \|/);
    assert.match(text, /\| waits for review \| done \|/);
    assert.equal(parsePlan(text).tasks.find((t) => t.id === "T10").status, "done", "other rows are untouched");
    const mergedAll = filesGh({ merged: [pr(5, "task/t1-a"), pr(6, "task/t2-b"), pr(7, "task/t10-c")] });
    assert.equal((await capture(() => main(["check", "--release", "v1.2.0"], { ...deps, gh: mergedAll }))).code, 0);
    assert.equal((await capture(() => main(["release", "v1.2.0"], { ...deps, gh: mergedAll }))).code, 0);
    // With no release named, the one plan that is in progress is used.
    assert.equal((await capture(() => main(["status"], deps))).code, 0);
  });
});

test("main without gh prints unknown for files mode status and cannot verify for release", async () => {
  await inRepo(FILES_PLAN, async (root) => {
    const deps = { gh: filesGh({ missing: true }), root, config: null, git: nothing, since: SINCE };
    const shown = await capture(() => main(["status"], deps));
    assert.match(shown.out, /unknown/);
    const rel = await capture(() => main(["release", "v1.2.0"], deps));
    assert.equal(rel.code, 1);
    assert.match(rel.out, /cannot verify/);
  });
});

test("main without a committed plan cannot tell old merges from new ones", async () => {
  await inRepo(FILES_PLAN, async (root) => {
    const deps = { gh: filesGh({ merged: [pr(5, "task/t1-a")] }), root, config: null, git: nothing };
    const r = await capture(() => main(["check", "--release", "v1.2.0"], deps));
    assert.equal(r.code, 1);
    assert.match(r.out, /cannot verify T1: when the plan entered git is not known/);
  });
});

test("a plan copied from an earlier plan starts when the copy was committed", () => {
  const root = mkdtempSync(join(tmpdir(), "pdz-start-"));
  const git = (args, date) => {
    const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: root, encoding: "utf8", env: { ...process.env, GIT_COMMITTER_DATE: date, GIT_AUTHOR_DATE: date } });
    assert.equal(r.status, 0, r.stderr);
  };
  try {
    git(["init", "-q"], "2026-12-01T10:00:00Z");
    mkdirSync(join(root, "plans", "v1"), { recursive: true });
    mkdirSync(join(root, "plans", "v2"), { recursive: true });
    writeFileSync(join(root, "plans", "v1", "plan.md"), "one\ntwo\nthree\nfour\n");
    git(["add", "."], "2026-12-01T10:00:00Z");
    git(["commit", "-qm", "docs: v1 plan"], "2026-12-01T10:00:00Z");
    writeFileSync(join(root, "plans", "v2", "plan.md"), "one\ntwo\nthree\nfour\nfive\n");
    git(["add", "."], "2026-12-10T10:00:00Z");
    git(["commit", "-qm", "docs: v2 plan"], "2026-12-10T10:00:00Z");
    assert.equal(Date.parse(planStart(root, "plans/v1/plan.md")), Date.parse("2026-12-01T10:00:00Z"));
    assert.equal(Date.parse(planStart(root, "plans/v2/plan.md")), Date.parse("2026-12-10T10:00:00Z"));
    assert.equal(planStart(root, "plans/v3/plan.md"), null, "not committed");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
