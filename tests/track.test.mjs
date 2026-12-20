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
import { check, derive, findDrift, main, marker, move, parsePlan, readLabels, release, rewritePlan, setMark, spliceStatus, status, statusTable, sync, timeLine } from "../scripts/track.mjs";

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
  const calls = [];
  let next = 100;
  const flag = (args, name) => args[args.indexOf(name) + 1];
  const text = (args) => {
    calls.push(args);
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
    calls.push(args);
    const line = args.join(" ");
    if (line.includes("milestones?")) return milestones;
    if (line.startsWith("issue view")) return issues.find((i) => i.number === Number(args[2]));
    if (line.startsWith("issue list")) return issues;
    if (line.startsWith("pr list")) return prs;
    if (line.includes("/sub_issues")) return issues.filter((i) => i.linked);
    throw new Error(`unexpected: ${line}`);
  };
  return { text, json, writes, calls, issues, milestones };
}
const writesOf = (gh, start) => gh.writes.filter((a) => a.join(" ").startsWith(start));
const bodyAsked = (call) => (call[call.indexOf("--json") + 1] ?? "").split(",").includes("body");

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

const task = (number, extra = {}) => ({ number, title: `t${number}`, state: "OPEN", body: `${marker("v1.2.0", String(number))}\n**Depends on:** nothing`, labels: [], milestone: { title: "v1.2.0" }, ...extra });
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
  const rows = derive(issues, [{ number: 50, isCrossRepository: false, closingIssuesReferences: [{ number: 6, repository: { name: "r", owner: { login: "o" } } }] }], "o/r");
  assert.deepEqual(rows.map((r) => [r.number, r.state]), [[1, "done"], [2, "ready"], [3, "blocked"], [4, "in-progress"], [5, "human"], [6, "review"]]);
});

test("status marks an issue in review only from this repository's pull request and closing reference", () => {
  const here = { name: "r", owner: { login: "o" } };
  const rows = derive(
    [task(6), task(7), task(8)],
    [
      { number: 50, isCrossRepository: false, closingIssuesReferences: [{ number: 6, repository: { name: "other", owner: { login: "made" } } }] },
      { number: 51, isCrossRepository: true, closingIssuesReferences: [{ number: 7, repository: here }] },
      { number: 52, closingIssuesReferences: [{ number: 7, repository: here }] },
      { number: 53, isCrossRepository: false, closingIssuesReferences: [{ number: 8, repository: { name: "R", owner: { login: "O" } } }] },
    ],
    "o/r",
  );
  assert.deepEqual(rows.map((r) => [r.number, r.state, r.pr]), [[6, "ready", undefined], [7, "ready", undefined], [8, "review", 53]]);
  const gh = fake({ issues: [task(6), task(7)], prs: [
    { number: 50, isCrossRepository: false, closingIssuesReferences: [{ number: 6, repository: { name: "other", owner: { login: "other" } } }] },
    { number: 51, isCrossRepository: false, closingIssuesReferences: [{ number: 7, repository: here }] },
  ] });
  const shown = status({ gh, release: "v1.2.0" }).tasks;
  assert.deepEqual(shown.map((r) => [r.number, r.state, r.pr]), [[6, "ready", undefined], [7, "review", 51]]);
});

test("status counts Refs and Part of links for review but only a closing reference can finish a task", () => {
  const rows = derive(
    [task(6), task(7), task(8), task(9, { state: "CLOSED" })],
    [
      { number: 50, isCrossRepository: false, closingIssuesReferences: [], body: "Refs #6" },
      { number: 51, isCrossRepository: false, closingIssuesReferences: [], body: "Part of #7" },
      { number: 52, isCrossRepository: true, closingIssuesReferences: [], body: "Refs #7" },
      { number: 53, isCrossRepository: false, closingIssuesReferences: [], body: "Refs other/repo#8" },
      { number: 54, isCrossRepository: false, closingIssuesReferences: [], body: "`Refs #8`" },
    ],
    "o/r",
  );
  assert.deepEqual(rows.map((r) => [r.number, r.state, r.pr]), [[6, "review", 50], [7, "review", 51], [8, "ready", undefined], [9, "done", undefined]]);
  const gh = fake({ issues: [task(6)], prs: [{ number: 50, isCrossRepository: false, closingIssuesReferences: [], body: "Refs #6" }] });
  assert.deepEqual(status({ gh, release: "v1.2.0" }).tasks.map((r) => [r.number, r.state, r.pr]), [[6, "review", 50]]);
});

test("status and check ask for the pull request body", () => {
  const gh = fake({
    issues: [task(6, { createdAt: "2026-01-01T00:00:00Z" })],
    prs: [{ number: 50, isCrossRepository: false, closingIssuesReferences: [], body: "Refs #6" }],
  });
  status({ gh, release: "v1.2.0" });
  check({ gh });
  const lists = gh.calls.filter((a) => a[0] === "pr" && a[1] === "list");
  assert.equal(lists.length, 2, JSON.stringify(lists));
  for (const a of lists) assert.ok(bodyAsked(a), a.join(" "));
});

test("status follows GH_REPO for review state instead of the checkout's repository", async () => {
  const calls = [];
  const here = { name: "r", owner: { login: "o" } };
  const gh = {
    text: () => "made/up\n",
    json: (args) => {
      calls.push(args);
      const line = args.join(" ");
      if (line.startsWith("issue list")) return [task(7)];
      if (line.startsWith("pr list")) return [{ number: 51, isCrossRepository: false, closingIssuesReferences: [{ number: 7, repository: here }] }];
      throw new Error(`unexpected: ${line}`);
    },
  };
  const r = await capture(() => main(["status", "--release", "v1.2.0"], { gh, root: ".", words: [], config: { tracker: "github" }, env: { GH_REPO: "o/r" } }));
  assert.equal(r.code, 0);
  assert.match(r.out, /#7\s+review\s+t7\s+\(pull request #51\)/);
  assert.ok(calls.length === 2 && calls.every((a) => a[a.indexOf("--repo") + 1] === "o/r"), JSON.stringify(calls));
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

test("check gives the clear-status workflow time after a recent close", () => {
  const now = Date.parse("2026-03-04T12:00:00Z");
  const gh = fake({ issues: [task(3, { state: "CLOSED", closedAt: "2026-03-04T11:56:00Z", ...label("status:in-progress") })] });
  const result = check({ gh, now });
  assert.match(result.reasons.join("\n"), /may still be being cleared/);
  assert.match(check({ gh, now: Date.parse("2026-03-04T11:55:59Z") }).reasons.join("\n"), /may still be being cleared/);
  const old = check({ gh, now: Date.parse("2026-03-04T12:20:00Z") });
  assert.match(old.reasons.join("\n"), /remove it/);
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

test("the board derives a review column from a Refs link and asks for the pull request body", () => {
  const calls = [];
  const edits = [];
  const gh = {
    text: (a) => {
      calls.push(a);
      if (a[0] === "repo") return "o/r\n";
      if (a[0] === "project" && a[1] === "item-edit") edits.push(a);
      return "";
    },
    json: (a) => {
      calls.push(a);
      if (a[0] === "project" && a[1] === "list") return { projects: [{ number: 1, title: "r delivery", id: "P" }] };
      if (a[1] === "field-list") return { fields: [{ name: "Status", id: "F", options: COLUMNS.map((c) => ({ name: c.name, id: c.name })) }] };
      if (a[1] === "item-list") return { items: [{ id: "I", status: "Todo", content: { number: 6, repository: "o/r" } }] };
      if (a[0] === "issue" && a[1] === "list") return [task(6)];
      if (a[0] === "pr" && a[1] === "list") return [{ number: 50, isCrossRepository: false, closingIssuesReferences: [], body: "Refs #6" }];
      throw new Error(`unexpected: ${a.join(" ")}`);
    },
    graphql: () => assert.fail("no graphql expected"),
  };
  assert.equal(board({ gh }).status, "ok");
  assert.ok(edits.some((a) => a.includes("In Review")), JSON.stringify(edits));
  const list = calls.find((a) => a[0] === "pr" && a[1] === "list");
  assert.ok(list && bodyAsked(list), JSON.stringify(calls));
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

test("a cut-off merged list stops check and a cut-off open list stops status", () => {
  const many = (n, make) => Array.from({ length: n }, (_, i) => make(i + 1));
  const tracked = task(1, { createdAt: "2026-01-01T00:00:00Z" });
  const merged = many(100, (n) => ({ number: n, mergedAt: "2026-02-01T00:00:00Z", labels: [], closingIssuesReferences: [{ number: 1 }] }));
  assert.throws(() => check({ gh: fake({ issues: [tracked], prs: merged }) }), /incomplete/);
  assert.equal(check({ gh: fake({ issues: [tracked], prs: merged.slice(1) }) }).status, "ok");
  const open = many(200, (n) => ({ number: n, isCrossRepository: false, closingIssuesReferences: [] }));
  assert.throws(() => status({ gh: fake({ issues: [tracked], prs: open }), release: "v1.2.0" }), /incomplete/);
  assert.equal(status({ gh: fake({ issues: [tracked], prs: open.slice(1) }), release: "v1.2.0" }).status, "ok");
});

test("a merged pull request linked by Refs is not reported as missing an issue", () => {
  const merged = [
    { number: 7, mergedAt: "2026-02-01", labels: [], closingIssuesReferences: [], body: "Refs #3" },
    { number: 8, mergedAt: "2026-02-01", labels: [], closingIssuesReferences: [], body: "#3" },
  ];
  const found = findDrift({ issues: [], milestones: [], merged, since: "2026-01-01" });
  assert.ok(!found.some((l) => l.includes("#7")), JSON.stringify(found));
  assert.ok(found.some((l) => l.includes("#8")));
});

test("drift refuses forged markers without the matching release milestone", () => {
  const gh = fake({
    issues: [
      task(1, { body: marker("v1.2.0", "release"), state: "CLOSED", milestone: null, createdAt: "2025-01-01" }),
      task(2, { createdAt: "2026-03-01" }),
      task(3, { state: "CLOSED", ...label("status:blocked"), milestone: { title: "v1.1.0" }, createdAt: "2025-02-01" }),
    ],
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
  assert.ok(gh.calls.some((c) => c.includes("--state merged") && c.includes("--search head:task/ ") && c.includes("--json number,headRefName,baseRefName,mergedAt --limit 100")));
  assert.ok(gh.calls.some((c) => c.includes("--state open")));
});

test("many tasks cost at most one search per state, not one per task", () => {
  const tasks = Array.from({ length: 50 }, (_, i) => ({ id: `T${i + 1}` }));
  const gh = filesGh({ merged: [pr(1, "task/t1-a")], open: [pr(2, "task/t2-b")] });
  const rows = deriveFiles({ tasks, git: nothing, gh, since: SINCE });
  const searches = gh.calls.filter((c) => c.startsWith("pr list") && c.includes("--search"));
  assert.equal(searches.length, 2);
  assert.ok(searches.every((c) => c.includes("--search head:task/ ")));
  assert.deepEqual([rows[0].state, rows[1].state, rows[2].state], ["done", "review", "todo"]);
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

// The status page. Every name, sha and number below is made up.
const HEAD = "a".repeat(40);
const STALE = "b".repeat(40);
const WHEN = Date.parse("2026-03-04T22:30:00Z");
const HERE = { nameWithOwner: "made/up" };
const START = "<!-- pdz-status:start -->";
const END = "<!-- pdz-status:end -->";

const vline = (verdict = "ready", sha = HEAD, reviewer = "agent") => `<!-- pdz-verdict: ${verdict} sha=${sha}${reviewer ? ` reviewer=${reviewer}` : ""} -->`;
const note = (body, author = "owner", at = "2026-03-01T10:00:00Z", association = author === "owner" ? "OWNER" : "NONE") => ({ author, body, at, association });
const openPr = (number, closing, extra = {}) => ({ number, closing: [closing], sha: HEAD, isCrossRepository: false, author: "owner", notes: [], ...extra });
const issueOf = (number, extra = {}) => ({ number, state: "OPEN", body: "**Depends on:** nothing", labels: [], ...extra });

// The state cell of one task, given its issue and what surrounds it.
function stateOf(issue, { prs = [], others = [], mergedBy = [], trustedReviewers = [] } = {}) {
  const issues = new Map([issue, ...others].map((i) => [i.number, i]));
  const table = statusTable({ rows: [{ id: "T1", title: "a thing", number: issue.number }], issues, prs, mergedBy: new Map(mergedBy), trustedReviewers });
  const [, , , pr, state] = table.split("\n")[2].split("|").map((c) => c.trim());
  return `${state} ${pr}`;
}

test("status page: each state, and the first that applies wins", () => {
  const closed = issueOf(1, { state: "CLOSED", ...label("status:blocked") });
  assert.equal(stateOf(closed, { mergedBy: [[1, 9]] }), "merged #9");
  assert.equal(stateOf(closed, { prs: [openPr(8, 1)] }), "closed -", "closed by hand, or by nothing that merged");
  const busy = issueOf(1, label("status:blocked"));
  assert.equal(stateOf(busy, { prs: [openPr(8, 1)] }), "waiting for review #8", "an open pull request comes before the labels");
  assert.equal(stateOf(busy), "blocked -");
  assert.equal(stateOf(issueOf(1, { body: "**Depends on:** #2" }), { others: [issueOf(2)] }), "blocked -");
  assert.equal(stateOf(issueOf(1, { body: "**Depends on:** #2" }), { others: [issueOf(2, { state: "CLOSED" })] }), "ready -");
  const labelled = (...n) => issueOf(1, { labels: n.map((name) => ({ name })) });
  assert.equal(stateOf(labelled("status:blocked", "status:needs-detail")), "blocked -");
  assert.equal(stateOf(labelled("status:needs-detail", "status:in-progress")), "needs detail -");
  assert.equal(stateOf(labelled("status:in-progress", "human-only")), "in progress -");
  assert.equal(stateOf(labelled("human-only")), "human -");
  assert.equal(stateOf(labelled()), "ready -");
});

test("status page: a pull request from an outside fork, or one of unknown origin, changes nothing", () => {
  const issue = issueOf(1, label("status:in-progress"));
  for (const isCrossRepository of [true, undefined]) {
    assert.equal(stateOf(issue, { prs: [openPr(8, 1, { isCrossRepository, notes: [note(vline())] })] }), "in progress -");
  }
  assert.equal(stateOf(issue, { prs: [openPr(8, 1), openPr(12, 1, { isCrossRepository: true })] }), "waiting for review #8");
});

test("status page: only a trusted agent verdict on the head commit splits review", () => {
  const review = (notes, options = {}) => stateOf(issueOf(1), { prs: [openPr(8, 1, { notes, author: options.author ?? "owner" })], trustedReviewers: ["Helper"] });
  assert.equal(review([]), "waiting for review #8");
  assert.equal(review([note(vline())]), "ready to merge #8");
  assert.equal(review([note(vline("must-fix"))]), "must fix #8");
  assert.equal(review([note(vline("cannot-verify"))]), "must fix #8");
  assert.equal(review([note(vline("ready"), "helper")]), "ready to merge #8", "a listed reviewer, in any letter case");
  assert.equal(review([note(vline("ready"), "stranger")]), "waiting for review #8");
  assert.equal(review([note(vline("ready"), "stranger")], { author: "stranger" }), "waiting for review #8", "a PR author without a trusted association cannot set a verdict");
  assert.equal(review([note(vline("ready"), "other", undefined, "MEMBER")]), "waiting for review #8", "a non-author needs to be listed");
  assert.equal(review([note(vline("ready", HEAD, "bot"), "owner")]), "waiting for review #8");
  assert.equal(review([note(vline("ready", HEAD, null))]), "waiting for review #8");
  assert.equal(review([note(vline("ready", HEAD, "bot"), "some-bot[bot]")]), "waiting for review #8");
  assert.equal(review([note(vline("ready", STALE))]), "waiting for review #8");
  assert.equal(review([note(vline("ready"), "stranger", "2026-03-02T10:00:00Z"), note(vline("must-fix"))]), "must fix #8", "a stranger cannot overrule");
  assert.equal(review([note(vline("must-fix")), note(vline("ready"), "owner", "2026-03-02T10:00:00Z")]), "ready to merge #8", "the newest wins");
  assert.equal(review([note(vline("ready")), note(vline("must-fix", STALE), "owner", "2026-03-02T10:00:00Z")]), "ready to merge #8", "an older commit does not undo the head's verdict");
});

test("status page: titles cannot mention, link, break the table or close the block", () => {
  const title = `ping @someone about #12 \\| *not* [a](x) \`code\` ${END} & more`;
  const table = statusTable({ rows: [{ id: "T1", title, number: 1 }], issues: new Map([[1, issueOf(1)]]), prs: [], mergedBy: new Map() });
  const row = table.split("\n")[2];
  assert.doesNotMatch(row, /@\w|#12|<|>/);
  assert.equal(row.split(/(?<!\\)\|/).length, 6, "still four cells");
  for (const piece of ["\\|", "\\*not\\*", "\\[a\\]", "\\`code\\`", "&lt;!-- pdz-status:end --&gt;", "&amp; more"]) assert.ok(row.includes(piece), piece);
  const once = spliceStatus("", table, "updated x (UTC)");
  assert.equal(spliceStatus(once.text, table, "updated y (UTC)").changed, false);
});

test("status page: a sentence that names the markers is text, not the block", () => {
  const prose = `The table sits between ${START} and ${END} below.`;
  const first = spliceStatus(prose, "table one", "updated 1 (UTC)");
  assert.equal(first.text, `${prose}\n\n${first.block}`);
  const next = spliceStatus(first.text.replaceAll("\n", "\r\n"), "table two", "updated 2 (UTC)");
  assert.ok(next.text.startsWith(`${prose}\r\n\r\n${START}\nupdated 2`), next.text);
  assert.ok(!next.text.includes("table one"));
  assert.equal(spliceStatus(next.text, "table two", "updated 3 (UTC)").changed, false);
});

test("status page: the time is printed in the configured zone, and an unknown zone is an error", () => {
  assert.equal(timeLine(WHEN, undefined), "updated 2026-03-04 22:30 (UTC)");
  assert.equal(timeLine(WHEN, "Asia/Ho_Chi_Minh"), "updated 2026-03-05 05:30 (UTC+07:00)");
  assert.equal(timeLine(WHEN, "Asia/Kolkata"), "updated 2026-03-05 04:00 (UTC+05:30)");
  assert.equal(timeLine(WHEN, "America/St_Johns"), "updated 2026-03-04 19:00 (UTC-03:30)");
  assert.equal(timeLine(Date.parse("2026-07-01T00:00:59Z"), "Europe/London"), "updated 2026-07-01 01:00 (UTC+01:00)");
  assert.equal(timeLine(WHEN, "UTC"), "updated 2026-03-04 22:30 (UTC+00:00)");
  for (const zone of ["Mars/Olympus", "+07:00", "", 7, null]) assert.throws(() => timeLine(WHEN, zone), /timezone/, JSON.stringify(zone));
});

test("status page: other description text is kept, and only a new table is a change", () => {
  const first = spliceStatus("Goal of the release.", "table one", "updated 1 (UTC)");
  assert.equal(first.text, `Goal of the release.\n\n${START}\nupdated 1 (UTC)\n\ntable one\n${END}`);
  assert.equal(spliceStatus(null, "table one", "updated 1 (UTC)").text, first.block);
  const edited = `${first.text}\n\nNotes below, with $& kept.`.replaceAll("\n", "\r\n");
  assert.equal(spliceStatus(edited, "table one", "updated 2 (UTC)").changed, false);
  const next = spliceStatus(edited, "table two", "updated 2 (UTC)");
  assert.equal(next.changed, true);
  assert.ok(next.text.startsWith("Goal of the release.\r\n\r\n"));
  assert.ok(next.text.endsWith(`${END}\r\n\r\nNotes below, with $& kept.`));
  assert.ok(next.text.includes("updated 2 (UTC)\n\ntable two") && !next.text.includes("table one"));
  for (const broken of [START, END, `${END}\n${START}`, `${first.block}\n${first.block}`]) assert.throws(() => spliceStatus(broken, "t", "updated 1 (UTC)"), /repair it by hand/, broken);
});

const PAGE_PLAN = `---
title: v1.2.0, a goal
status: in-progress
release: v1.2.0
---

## Tasks

| # | Task | Files | Depends on | Tests | Done when | Issue |
|---|---|---|---|---|---|---|
| T1 | uses the next one | a | T2 | unit | ok | #11 |
| T2 | comes first | b | - | unit | ok | #12 |
| T3 | done before tracking | c | - | unit | ok | done |
| T4 | synced, not written back | d | - | unit | ok | todo |
| T5 | never synced | e | - | unit | ok | todo |
`;

// Answers like gh for one made-up repository, keeps every call and records every write.
function pageGh({ milestones = [{ number: 3, title: "v1.2.0", state: "open", description: "Goal." }], issues, prs = [], comments = {}, reviews = {}, closers = {} } = {}) {
  const calls = [];
  const writes = [];
  const listed = issues ?? [
    issueOf(11, { body: `${marker("v1.2.0", "T1")}\n**Depends on:** #12` }),
    issueOf(12, { state: "CLOSED", body: marker("v1.2.0", "T2") }),
    issueOf(14, { body: `${marker("v1.2.0", "T4")}\n**Depends on:** #70`, milestone: { title: "v1.2.0" } }),
    issueOf(20, { body: marker("v1.2.0", "release") }),
  ];
  const outside = [issueOf(70)];
  const gh = {
    calls,
    writes,
    milestones,
    text(args) {
      calls.push(args);
      const line = args.join(" ");
      if (line.startsWith("repo view")) return "made/up\n";
      if (args.includes("PATCH")) {
        writes.push(args);
        milestones.find((m) => line.includes(`milestones/${m.number} `)).description = args.at(-1).slice("description=".length);
        return "";
      }
      if (/\/milestones\?/.test(line)) return JSON.stringify(milestones);
      const found = /(issues|pulls)\/(\d+)\/(comments|reviews)/.exec(line);
      if (found) return JSON.stringify((found[3] === "comments" ? comments : reviews)[found[2]] ?? []);
      throw new Error(`unexpected: ${line}`);
    },
    json(args) {
      calls.push(args);
      const line = args.join(" ");
      if (line.startsWith("issue list")) return listed;
      if (line.startsWith("issue view")) return [...listed, ...outside].find((i) => i.number === Number(args[2]));
      if (line.startsWith("pr list")) return prs;
      const one = /^api repos\/[^/]+\/[^/]+\/milestones\/(\d+)$/.exec(line);
      if (one) return { ...milestones.find((m) => m.number === Number(one[1])) };
      throw new Error(`unexpected: ${line}`);
    },
    graphql(query, vars) {
      calls.push(["graphql", query, vars]);
      return { repository: Object.fromEntries([...query.matchAll(/(i(\d+)): issue/g)].map(([, alias, n]) => [alias, { timelineItems: { nodes: closers[n] === undefined ? [] : [{ closer: closers[n] }] } }])) };
    },
  };
  return gh;
}
const ghPr = (number, closes, extra = {}) => ({ number, headRefOid: HEAD, isCrossRepository: false, author: { login: "owner" }, closingIssuesReferences: [{ number: closes, repository: { name: "up", owner: { login: "made" } } }], ...extra });

// A real repository, because only committed plans may be published.
async function committed(plans, fn) {
  const root = mkdtempSync(join(tmpdir(), "pdz-page-"));
  const git = (...args) => {
    const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: root, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  };
  try {
    git("init", "-q");
    for (const [version, text] of Object.entries(plans)) {
      mkdirSync(join(root, "plans", version), { recursive: true });
      writeFileSync(join(root, "plans", version, "plan.md"), text);
    }
    git("add", ".");
    git("commit", "-qm", "docs: plans", "--allow-empty");
    return await fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const published = (root, gh, argv = ["v1.2.0"], deps = {}) => capture(() => main(["publish", ...argv], { gh, root, config: { tracker: "github" }, words: [], env: {}, now: WHEN, ...deps }));

test("publish writes the listed tasks in plan order, then nothing until the table changes", async () => {
  await committed({ "v1.2.0": PAGE_PLAN }, async (root) => {
    const gh = pageGh({ closers: { 12: { number: 31, merged: true, repository: HERE } }, prs: [ghPr(33, 11)], reviews: { 33: [{ user: { login: "owner" }, author_association: "OWNER", state: "CHANGES_REQUESTED", body: vline("must-fix"), submitted_at: "2026-03-01T10:00:00Z" }] } });
    assert.equal((await published(root, gh)).code, 0);
    assert.equal(gh.writes.length, 1);
    assert.equal(gh.milestones[0].description, [
      "Goal.",
      "",
      START,
      "updated 2026-03-04 22:30 (UTC)",
      "",
      "| Task | Issue | Pull request | State |",
      "|---|---|---|---|",
      "| T1 uses the next one | #11 | #33 | must fix |",
      "| T2 comes first | #12 | #31 | merged |",
      "| T4 synced, not written back | #14 | - | blocked |",
      END,
    ].join("\n"));

    const again = await published(root, gh, ["v1.2.0"], { now: WHEN + 3_600_000 });
    assert.match(again.out, /unchanged/);
    assert.equal(gh.writes.length, 1);

    const later = pageGh({ milestones: gh.milestones, closers: { 12: { number: 31, merged: true, repository: HERE } }, prs: [ghPr(33, 11)], comments: { 33: [{ user: { login: "owner" }, author_association: "OWNER", body: vline(), created_at: "2026-03-02T10:00:00Z" }] } });
    await published(root, later, ["v1.2.0"], { now: WHEN + 3_600_000, config: { tracker: "github", timezone: "Asia/Ho_Chi_Minh" } });
    assert.equal(later.writes.length, 1);
    assert.match(later.milestones[0].description, /updated 2026-03-05 06:30 \(UTC\+07:00\)[\s\S]*#33 \| ready to merge/);
  });
});

test("publish says merged only when the event that closed the issue is a merged pull request", async () => {
  await committed({ "v1.2.0": PAGE_PLAN }, async (root) => {
    // No event node or an empty closer: closed by hand, also after an earlier merge; a commit matches no fragment.
    for (const closer of [undefined, null, {}, { number: 31, merged: false }]) {
      const gh = pageGh({ closers: { 12: closer } });
      await published(root, gh);
      assert.match(gh.milestones[0].description, /\| #12 \| - \| closed \|/, JSON.stringify(closer));
    }
  });
});

test("publish shows no number for a merge that happened in another repository", async () => {
  await committed({ "v1.2.0": PAGE_PLAN }, async (root) => {
    const gh = pageGh({ closers: { 12: { number: 31, merged: true, repository: { nameWithOwner: "made/other" } } } });
    await published(root, gh);
    assert.match(gh.milestones[0].description, /\| #12 \| - \| merged \|/);
    assert.ok(gh.calls.some((a) => a[0] === "graphql" && a[1].includes("repository{nameWithOwner}")), "the query asks where the closer lives");
    const here = pageGh({ closers: { 12: { number: 31, merged: true, repository: { nameWithOwner: "Made/Up" } } } });
    await published(root, here);
    assert.match(here.milestones[0].description, /\| #12 \| #31 \| merged \|/);
  });
});

test("publish keeps a description edited while it was reading", async () => {
  await committed({ "v1.2.0": PAGE_PLAN }, async (root) => {
    const gh = pageGh();
    const list = gh.json;
    gh.json = (args) => {
      // Somebody saves the milestone after publish listed it.
      if (args[0] === "issue" && args[1] === "list") gh.milestones[0] = { ...gh.milestones[0], description: "Edited meanwhile." };
      return list(args);
    };
    await published(root, gh);
    assert.ok(gh.milestones[0].description.startsWith(`Edited meanwhile.\n\n${START}\n`), gh.milestones[0].description);
  });
});

test("publish counts a Refs link for the review state and keeps a fork out", async () => {
  await committed({ "v1.2.0": PAGE_PLAN }, async (root) => {
    const gh = pageGh({ prs: [ghPr(33, 11, { closingIssuesReferences: [], body: "Refs #11" })] });
    await published(root, gh);
    assert.match(gh.milestones[0].description, /\| #11 \| #33 \| waiting for review \|/);
    const list = gh.calls.find((a) => a[0] === "pr" && a[1] === "list");
    assert.ok(list && bodyAsked(list), JSON.stringify(gh.calls));
    const fork = pageGh({ prs: [ghPr(34, 11, { isCrossRepository: true, closingIssuesReferences: [], body: "Refs #11" })] });
    await published(root, fork);
    assert.match(fork.milestones[0].description, /\| #11 \| - \| ready \|/);
  });
});

test("publish ignores a fork and a pull request that closes the same number elsewhere", async () => {
  await committed({ "v1.2.0": PAGE_PLAN }, async (root) => {
    const elsewhere = ghPr(34, 11, { closingIssuesReferences: [{ number: 11, repository: { name: "other", owner: { login: "made" } } }] });
    const gh = pageGh({ prs: [ghPr(33, 11, { isCrossRepository: true }), elsewhere] });
    await published(root, gh);
    assert.match(gh.milestones[0].description, /\| #11 \| - \| ready \|/);
    assert.ok(!gh.calls.some((a) => /\/3[34]\//.test(a.join(" "))), "their comments are not even read");
  });
});

test("publish never takes text from an issue or pull request title", async () => {
  await committed({ "v1.2.0": PAGE_PLAN }, async (root) => {
    const title = `@intruder [x](y) ${END}`;
    const gh = pageGh({ issues: [issueOf(11, { title }), issueOf(12, { title }), issueOf(14, { title })], prs: [ghPr(33, 11, { title })] });
    await published(root, gh);
    assert.match(gh.milestones[0].description, /\| #11 \| #33 \|/);
    assert.doesNotMatch(gh.milestones[0].description, /intruder/);
  });
});

test("publish refuses forged issue markers and keeps done plan rows without an issue out", async () => {
  await committed({ "v1.2.0": PAGE_PLAN }, async (root) => {
    const gh = pageGh({ issues: [
      issueOf(11),
      issueOf(12),
      issueOf(13, { body: marker("v1.2.0", "T3"), milestone: { title: "v1.2.0" } }),
      issueOf(15, { body: marker("v1.2.0", "T5") }),
    ] });
    assert.equal((await published(root, gh)).code, 0);
    assert.doesNotMatch(gh.milestones[0].description, /#13|#15/);
  });
});

test("publish ignores untrusted comments and dismissed reviews and accepts a listed reviewer's verdict", async () => {
  await committed({ "v1.2.0": PAGE_PLAN }, async (root) => {
    const gh = pageGh({
      prs: [ghPr(33, 11, { author: { login: "stranger" } })],
      comments: { 33: [{ user: { login: "stranger" }, author_association: "NONE", body: vline("must-fix"), created_at: "2026-03-03T10:00:00Z" }] },
      reviews: { 33: [
        { user: { login: "helper" }, state: "DISMISSED", body: vline("must-fix"), submitted_at: "2026-03-02T10:00:00Z" },
        { user: { login: "helper" }, state: "APPROVED", body: vline(), submitted_at: "2026-03-01T10:00:00Z" },
      ] },
    });
    await published(root, gh);
    assert.match(gh.milestones[0].description, /#33 \| waiting for review/);
    await published(root, gh, undefined, { config: { tracker: "github", trustedReviewers: ["helper"] } });
    assert.match(gh.milestones[0].description, /#33 \| ready to merge/);
  });
});

test("publish writes no release when a later one is refused", async () => {
  const at = (number, title) => ({ number, title, state: "open", description: "" });
  const second = PAGE_PLAN.replaceAll("v1.2.0", "v1.3.0").replace("comes first", "secret word");
  for (const [plan, expected] of [[second, /private data/], [PAGE_PLAN, /says release/]]) {
    await committed({ "v1.2.0": PAGE_PLAN, "v1.3.0": plan }, async (root) => {
      const gh = pageGh({ milestones: [at(3, "v1.2.0"), at(4, "v1.3.0")] });
      const run = () => published(root, gh, [], { words: ["secret word"] });
      if (plan === PAGE_PLAN) await assert.rejects(run, expected);
      else assert.match((await run()).out, expected);
      assert.equal(gh.writes.length, 0);
    });
  }
});

test("publish --dry-run prints the block and writes nothing", async () => {
  await committed({ "v1.2.0": PAGE_PLAN }, async (root) => {
    const gh = pageGh();
    const r = await published(root, gh, ["v1.2.0", "--dry-run"]);
    assert.equal(r.code, 0);
    assert.match(r.out, /would write/);
    assert.match(r.out, /pdz-status:start[\s\S]*T2 comes first[\s\S]*pdz-status:end/);
    assert.equal(gh.writes.length, 0);
  });
});

test("publish takes the plan from the commit, never from an edit nobody committed", async () => {
  await committed({ "v1.2.0": PAGE_PLAN }, async (root) => {
    writeFileSync(join(root, "plans", "v1.2.0", "plan.md"), PAGE_PLAN.replace("comes first", "not committed"));
    const gh = pageGh();
    await published(root, gh);
    assert.match(gh.milestones[0].description, /comes first/);
  });
});

test("publish with a version refuses when the plan is not committed or the milestone is missing", async () => {
  await committed({}, async (root) => {
    mkdirSync(join(root, "plans", "v1.2.0"), { recursive: true });
    writeFileSync(join(root, "plans", "v1.2.0", "plan.md"), PAGE_PLAN);
    const gh = pageGh();
    const r = await published(root, gh);
    assert.equal(r.code, 1);
    assert.match(r.out, /not committed/);
    assert.equal(gh.calls.filter((a) => a[0] !== "repo").length, 0);
  });
  await committed({ "v1.2.0": PAGE_PLAN }, async (root) => {
    const r = await published(root, pageGh({ milestones: [] }));
    assert.equal(r.code, 1);
    assert.match(r.out, /no milestone v1\.2\.0/);
    await assert.rejects(() => published(root, pageGh(), ["next"]), /vX\.Y\.Z/);
  });
});

test("publish with no version covers open release milestones and skips one whose plan is not here", async () => {
  const at = (number, title, state = "open") => ({ number, title, state, description: "" });
  await committed({ "v1.2.0": PAGE_PLAN, "v1.0.0": PAGE_PLAN.replaceAll("v1.2.0", "v1.0.0") }, async (root) => {
    const gh = pageGh({ milestones: [at(2, "v1.3.0"), at(3, "v1.2.0"), at(4, "someday"), at(5, "v1.0.0", "closed")] });
    const r = await published(root, gh, []);
    assert.equal(r.code, 0);
    assert.match(r.out, /v1\.3\.0: skipped/);
    assert.deepEqual(gh.writes.map((a) => a[3]), ["repos/made/up/milestones/3"]);

    const none = await published(root, pageGh({ milestones: [at(2, "v1.3.0")] }), []);
    assert.equal(none.code, 0);
  });
});

test("publish refuses files mode, a bad zone, private text and a plan under the wrong version, before writing", async () => {
  await committed({ "v1.2.0": PAGE_PLAN, "v1.4.0": PAGE_PLAN }, async (root) => {
    const gh = pageGh({ milestones: [{ number: 3, title: "v1.2.0", state: "open" }, { number: 4, title: "v1.4.0", state: "open" }] });
    for (const config of [null, {}, { tracker: "files" }]) {
      const r = await published(root, gh, ["v1.2.0"], { config });
      assert.equal(r.code, 1);
      assert.match(r.out, /"tracker": "github"/);
    }
    await assert.rejects(() => published(root, gh, ["v1.2.0"], { config: { tracker: "github", timezone: "Nowhere/Town" } }), /unknown timezone/);
    const leak = await published(root, gh, ["v1.2.0"], { words: ["comes first"] });
    assert.equal(leak.code, 1);
    assert.match(leak.out, /private data/);
    await assert.rejects(() => published(root, gh, ["v1.4.0"]), /says release: v1\.2\.0/);
    assert.equal(gh.writes.length, 0);
  });
});

test("publish treats a list that reaches its limit as an error, never a partial table", async () => {
  await committed({ "v1.2.0": PAGE_PLAN }, async (root) => {
    const many = (n, make) => Array.from({ length: n }, (_, i) => make(i + 1));
    const cases = [
      [pageGh({ issues: many(1000, (n) => issueOf(n)) }), /incomplete/],
      [pageGh({ prs: many(500, (n) => ghPr(n, 11)) }), /incomplete/],
      [pageGh({ prs: [ghPr(33, 11, { closingIssuesReferences: many(100, (n) => ({ number: n })) })] }), /incomplete/],
    ];
    for (const [gh, why] of cases) {
      await assert.rejects(() => published(root, gh), why);
      assert.equal(gh.writes.length, 0);
    }
  });
});

test("publish names one repository on every call: --repo, then GH_REPO, then the checkout's", async () => {
  await committed({ "v1.2.0": PAGE_PLAN }, async (root) => {
    const cases = [[["--repo", "other/place"], { GH_REPO: "env/repo" }, "other/place"], [[], { GH_REPO: "github.com/env/repo" }, "env/repo"], [[], {}, "made/up"]];
    for (const [flags, env, slug] of cases) {
      const gh = pageGh({ prs: [ghPr(33, 11, { closingIssuesReferences: [{ number: 11 }] })], closers: { 12: { number: 31, merged: true, repository: HERE } } });
      await published(root, gh, ["v1.2.0", ...flags], { env });
      const [owner, name] = slug.split("/");
      for (const [first, second, ...rest] of gh.calls) {
        const line = [first, second, ...rest].join(" ");
        if (first === "graphql") assert.deepEqual(rest[0], { owner, name });
        else if (first === "api") assert.ok(line.includes(`repos/${slug}/`), line);
        else if (first !== "repo") assert.equal(rest[rest.indexOf("--repo") + 1], slug, line);
      }
      assert.equal(gh.calls.some((a) => a[0] === "repo"), slug === "made/up", "gh repo view ignores GH_REPO, so it is asked only without one");
    }
    await assert.rejects(() => published(root, pageGh(), ["v1.2.0", "--repo", "ghe.example/a/b"]), /owner\/name/);
    await assert.rejects(() => main(["status", "--repo", "a/b"], { gh: pageGh(), root, config: { tracker: "github" } }), /only for track publish/);
  });
});
