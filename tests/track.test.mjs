import "./git-env.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { board, COLUMNS } from "../scripts/lib/board.mjs";
import { check, derive, findDrift, marker, move, parsePlan, readLabels, release, rewritePlan, status, sync } from "../scripts/track.mjs";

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
