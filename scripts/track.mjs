import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { EXIT, makeGh, print, run, runMain } from "./lib/cli.mjs";
import { parseFrontMatter } from "./lib/frontmatter.mjs";
import { deriveFiles, filesCheck, filesMove, filesRelease, filesStatus, planStart, readGit } from "./lib/files-tracker.mjs";
import { hasIssueLink, issueLinks } from "./lib/issue-link.mjs";
import { repoConfig, repoRoot, trackerOf, userSettings } from "./lib/settings.mjs";
import { lastVerdict } from "./lib/verdict.mjs";
import { parseJsonStream } from "./lib/json-stream.mjs";
import { scanText } from "./private-check.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const LABELS_FILE = join(HERE, "..", "skills", "pdz-ticketing", "assets", "labels.json");

export const STATUS = ["in-progress", "blocked", "needs-detail"];
const RELEASE = /^v\d+\.\d+\.\d+$/;

// A hidden line in every issue we create, so a second sync finds it again instead of making a twin.
export const marker = (release, task) => `<!-- pdz-task: ${release}/${task} -->`;
const MARKER = /<!-- pdz-task: (v\d+\.\d+\.\d+)\/([\w-]+) -->/;

// A marker in a public issue is only a claim until the issue is assigned to its release.
function trackedMarker(issue) {
  const match = MARKER.exec(issue.body ?? "");
  return match && match[1] === issue.milestone?.title ? match : null;
}

const names = (issue) => (issue.labels ?? []).map((l) => (typeof l === "string" ? l : l.name));
const splitRow = (line) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim());

// The task table is the one under "## Tasks"; its last column is Status before the first sync and Issue after.
// An optional Note column may sit before it: files mode shows a blocker or missing detail there.
export const LIMIT = 1000;
// gh pages a plain list itself, so reading a whole repo can go far higher than a milestone search.
const ALL = 100_000;

export function parsePlan(text) {
  const { data } = parseFrontMatter(text);
  const release = data?.release;
  if (!RELEASE.test(release ?? "")) throw new Error("the plan's front matter needs release: vX.Y.Z");
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => /^##\s+Tasks\s*$/.test(l));
  const head = lines.findIndex((l, i) => i > start && l.trim().startsWith("|"));
  if (start < 0 || head < 0) throw new Error('the plan needs a "## Tasks" section with a table');
  const columns = splitRow(lines[head]);
  const at = (name) => columns.findIndex((c) => c.toLowerCase() === name);
  if (at("#") !== 0 || at("task") < 0 || at("done when") < 0) throw new Error('the task table needs the columns "#", "Task" and "Done when", with "#" first');
  const last = columns.length - 1;
  if (!["status", "issue"].includes(columns[last].toLowerCase())) throw new Error('the last column of the task table must be "Status" or "Issue"');
  const tasks = [];
  for (let i = head + 2; i < lines.length && lines[i].trim().startsWith("|"); i++) {
    const cells = splitRow(lines[i]);
    if (cells.length !== columns.length) throw new Error(`task row has ${cells.length} cells, expected ${columns.length}: ${lines[i]}`);
    const get = (name) => (at(name) < 0 ? "" : cells[at(name)]);
    tasks.push({
      line: i,
      id: cells[0],
      title: get("task"),
      files: get("files"),
      depends: get("depends on").split(/[,\s]+/).filter((d) => d && d !== "-"),
      tests: get("tests"),
      done: get("done when"),
      issue: Number(/#(\d+)/.exec(columns[last].toLowerCase() === "issue" ? cells[last] : "")?.[1] ?? 0),
      note: get("note"),
      status: columns[last].toLowerCase() === "status" ? cells[last] : "",
      // A done mark survives sync (the cell is never turned into "#n"), so it is read from either column name.
      // Only the exact cell "done" counts: "done?" or "done (partly)" is not a mark.
      finished: cells[last].toLowerCase() === "done",
    });
  }
  if (!tasks.length) throw new Error("the task table has no rows");
  const ids = new Set(tasks.map((t) => t.id));
  if (ids.size !== tasks.length) throw new Error("two task rows have the same number");
  const odd = tasks.find((t) => !/^\w[\w-]*$/.test(t.id) || t.id === "release");
  if (odd) throw new Error(`task number "${odd.id}" may hold only letters, digits, "_" and "-"`);
  for (const t of tasks) for (const d of t.depends) if (!ids.has(d)) throw new Error(`task ${t.id} depends on ${d}, which is not in the table`);
  return { release, title: String(data.title ?? release), tasks: orderByDependency(tasks), columns, head, last, lines, eol };
}

// Issues are created blockers first, so "Depends on #n" can name a number that already exists.
function orderByDependency(tasks) {
  const out = [];
  const seen = new Set();
  const visit = (t, trail) => {
    if (seen.has(t.id)) return;
    if (trail.has(t.id)) throw new Error(`tasks depend on each other in a circle at task ${t.id}`);
    trail.add(t.id);
    for (const d of t.depends) visit(tasks.find((x) => x.id === d), trail);
    seen.add(t.id);
    out.push(t);
  };
  for (const t of tasks) visit(t, new Set());
  return out;
}

export function rewritePlan(plan, numbers) {
  const lines = [...plan.lines];
  const set = (i, value) => {
    const cells = splitRow(lines[i]);
    cells[plan.last] = value;
    lines[i] = `| ${cells.join(" | ")} |`;
  };
  set(plan.head, "Issue");
  for (const t of plan.tasks) if (!t.finished) set(t.line, `#${numbers[t.id]}`);
  return lines.join(plan.eol);
}

export function setMark(plan, id, value) {
  const task = plan.tasks.find((t) => t.id === id);
  const cells = splitRow(plan.lines[task.line]);
  cells[plan.last] = value;
  const lines = [...plan.lines];
  lines[task.line] = `| ${cells.join(" | ")} |`;
  return lines.join(plan.eol);
}

export function taskBody(plan, task, numbers, planPath) {
  // A finished task has no issue, so nothing is left to wait for.
  const deps = task.depends.filter((d) => !plan.tasks.find((t) => t.id === d)?.finished).map((d) => `#${numbers[d]}`);
  return [
    marker(plan.release, task.id),
    `Plan: \`${planPath}\`, task ${task.id}.`,
    "",
    `**Depends on:** ${deps.length ? deps.join(", ") : "nothing"}`,
    `**Files:** ${task.files || "not listed"}`,
    `**Tests:** ${task.tests || "not listed"}`,
    "",
    "## Done when",
    "",
    `- [ ] ${task.done}`,
  ].join("\n");
}

// Issue text never passes a commit hook, so it is checked here before it leaves the computer.
function refusePrivate(texts, words) {
  const found = texts.flatMap((t) => scanText(t.text, { words }).map((f) => `${t.where}: ${f.rule} ${f.match}`));
  return [...new Set(found)];
}

// A list cut off at the limit would make a second copy of whatever fell outside it, so it is refused.
export function listIssues(gh, release, fields = "number,title,state,body,labels,milestone,createdAt,closedAt", repo) {
  const limit = release ? LIMIT : ALL;
  const found = gh.json(["issue", "list", "--state", "all", "--limit", String(limit), "--json", fields, ...(release ? ["--milestone", release] : []), ...(repo ? ["--repo", repo] : [])]) ?? [];
  if (found.length >= limit) throw new Error(`more than ${limit - 1} issues${release ? ` in ${release}` : ""}: the list is incomplete, so nothing was done`);
  return found;
}
const slugOf = (gh) => gh.text(["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"]).trim();
const milestonesOf = (gh, slug) => gh.json(["api", `repos/${slug}/milestones?state=all&per_page=100`]) ?? [];

export const readLabels = () => JSON.parse(readFileSync(LABELS_FILE, "utf8"));

export function ensureLabels(gh, labels) {
  for (const l of labels) gh.text(["label", "create", l.name, "--color", l.color, "--description", l.description, "--force"]);
  return labels.map((l) => l.name);
}

function isStray(gh, number, release) {
  const issue = gh.json(["issue", "view", String(number), "--json", "parent,milestone"]);
  return !issue.parent && issue.milestone?.title === release;
}

export function sync({ gh, planText, planPath, words = [], labels = readLabels(), dryRun = false }) {
  const plan = parsePlan(planText);
  const slug = slugOf(gh);
  const milestone = milestonesOf(gh, slug).find((m) => m.title === plan.release);
  if (milestone?.state === "closed") return { status: "blocked", title: `milestone ${plan.release} is closed`, reasons: [`a released milestone takes no new work: plan it under a newer release`] };
  // Everything we create sits in the release's milestone, so that is the only place to look.
  const existing = (milestone ? listIssues(gh, plan.release) : []).filter((i) => MARKER.exec(i.body ?? "")?.[1] === plan.release);
  const byTask = new Map(existing.map((i) => [MARKER.exec(i.body)[2], i]));
  const todo = plan.tasks.filter((t) => !t.finished && !byTask.has(t.id) && !t.issue);

  const reasons = refusePrivate([
    { where: "release issue", text: plan.title },
    ...todo.map((t) => ({ where: `task ${t.id}`, text: `${t.title}\n${taskBody(plan, t, {}, planPath)}` })),
  ], words);
  if (reasons.length) return { status: "blocked", title: "nothing was created: the text holds private data", reasons };

  const lines = [];
  if (!milestone) lines.push(`milestone ${plan.release}`);
  if (!byTask.has("release")) lines.push(`release issue for ${plan.release}`);
  for (const t of todo) lines.push(`task ${t.id}: ${t.title}`);
  // A done row with a live issue is a disagreement between plan and issues; it is reported, never settled silently.
  for (const t of plan.tasks) {
    const open = t.finished && byTask.get(t.id);
    if (open?.state === "OPEN") lines.push(`task ${t.id} is marked done but #${open.number} is open: close it`);
  }
  if (dryRun) return { status: "ok", title: lines.length ? "would create" : "nothing to create", lines };

  ensureLabels(gh, labels);
  if (!milestone) gh.text(["api", `repos/${slug}/milestones`, "-f", `title=${plan.release}`, "-f", `description=${plan.title}`]);
  const create = (title, body, labels, parent) => {
    const args = ["issue", "create", "--title", title, "--body", body, "--milestone", plan.release, "--label", labels.join(",")];
    if (parent) args.push("--parent", String(parent));
    return Number(/(\d+)\s*$/.exec(gh.text(args).trim())[1]);
  };
  const parent = byTask.get("release")?.number
    ?? create(plan.title, `${marker(plan.release, "release")}\nPlan: \`${planPath}\`.\n\nOne sub-issue per task. This issue closes when the release is out.`, ["type:release"]);

  // gh creates the issue first and links the parent second; a failure between the two leaves a task on its own.
  // A task that has another parent, or has moved to another release, was put there on purpose.
  const linked = new Set(byTask.has("release") ? (gh.json(["api", `repos/${slug}/issues/${parent}/sub_issues?per_page=100`]) ?? []).map((i) => i.number) : []);
  const numbers = {};
  for (const t of plan.tasks.filter((x) => !x.finished)) {
    const known = t.issue || byTask.get(t.id)?.number;
    if (known && !linked.has(known) && isStray(gh, known, plan.release)) {
      gh.text(["issue", "edit", String(known), "--parent", String(parent)]);
      lines.push(`linked #${known} to #${parent}`);
    }
    numbers[t.id] = known || create(t.title, taskBody(plan, t, numbers, planPath), ["type:task"], parent);
  }
  return { status: "ok", title: lines.length ? `${plan.release} is tracked under #${parent}` : "nothing to create", lines, numbers, parent, text: rewritePlan(plan, numbers) };
}

const dependsOn = (issue) => [...(/\*\*Depends on:\*\*(.*)/.exec(issue.body ?? "")?.[1] ?? "").matchAll(/#(\d+)/g)].map((m) => Number(m[1]));

// A closing reference can point at another repository's issue with the same number, and only a branch of this repository counts.
const refRepo = (r) => (r.repository ? `${r.repository.owner.login}/${r.repository.name}`.toLowerCase() : null);
const closesHere = (p, number, slug) => p.isCrossRepository === false &&
  (p.closingIssuesReferences ?? []).some((r) => r.number === number && (refRepo(r) === null || refRepo(r) === slug?.toLowerCase()));

// A Refs or Part of link shows an open pull request on the task while only a closing reference can finish it.
const linksHere = (p, number, slug) => closesHere(p, number, slug) ||
  (p.isCrossRepository === false && issueLinks(p.body).includes(number));

// One state per issue, worked out from GitHub facts alone, so any agent on any computer reads the same thing.
export function derive(issues, prs, slug) {
  const byNumber = new Map(issues.map((i) => [i.number, i]));
  return issues
    .filter((i) => MARKER.exec(i.body ?? "")?.[2] !== "release")
    .map((i) => {
      const labels = names(i);
      const pr = prs.find((p) => linksHere(p, i.number, slug));
      const waits = dependsOn(i).filter((n) => byNumber.get(n)?.state !== "CLOSED");
      let state = "ready";
      if (i.state === "CLOSED") state = "done";
      else if (pr) state = "review";
      else if (labels.includes("status:blocked") || waits.length) state = "blocked";
      else if (labels.includes("status:needs-detail")) state = "needs-detail";
      else if (labels.includes("status:in-progress")) state = "in-progress";
      else if (labels.includes("human-only")) state = "human";
      return { number: i.number, title: i.title, state, pr: pr?.number, waits, release: i.milestone?.title };
    })
    .sort((a, b) => a.number - b.number);
}

const openPrs = (gh, slug) => {
  const found = gh.json(["pr", "list", "--repo", slug, "--state", "open", "--limit", "200", "--json", "number,isCrossRepository,closingIssuesReferences,body"]) ?? [];
  if (found.length >= 200) throw new Error("more than 199 open pull requests: the list is incomplete, so nothing was done");
  return found;
};

export function status({ gh, release, slug }) {
  const repo = slug ?? slugOf(gh);
  const rows = derive(listIssues(gh, release, undefined, repo), openPrs(gh, repo), repo);
  const ready = rows.filter((r) => r.state === "ready").map((r) => r.number);
  const lines = rows.map((r) => `#${r.number}  ${r.state.padEnd(12)} ${r.title}${r.pr ? `  (pull request #${r.pr})` : ""}${r.waits.length && r.state === "blocked" ? `  waits for ${r.waits.map((n) => `#${n}`).join(", ")}` : ""}`);
  return { status: "ok", title: `${rows.filter((r) => r.state === "done").length} of ${rows.length} done; ready now: ${ready.map((n) => `#${n}`).join(", ") || "none"}`, lines, tasks: rows, ready };
}

export function move({ gh, number, to, note, words = [] }) {
  if (![...STATUS, "ready"].includes(to)) throw new Error(`state must be one of ${[...STATUS, "ready"].join(", ")}`);
  const issue = gh.json(["issue", "view", String(number), "--json", "number,state,labels,body"]);
  const refuse = (why) => ({ status: "blocked", title: `#${number} was not changed`, reasons: [why] });
  if (issue.state !== "OPEN") return refuse("it is closed");
  const labels = names(issue);
  if (to === "in-progress") {
    if (labels.includes("human-only")) return refuse("only a person may do it");
    if (labels.includes("status:in-progress")) return refuse("someone already took it: check its open branch or worktree first");
    const open = dependsOn(issue).filter((n) => gh.json(["issue", "view", String(n), "--json", "state"]).state !== "CLOSED");
    if (open.length) return refuse(`it waits for ${open.map((n) => `#${n}`).join(", ")}`);
  }
  if (to === "blocked" && !note) return refuse("say what blocks it, with --note");
  if (note) {
    const found = refusePrivate([{ where: "note", text: note }], words);
    if (found.length) return { status: "blocked", title: "the note holds private data", reasons: found };
  }
  const args = ["issue", "edit", String(number)];
  for (const s of STATUS) if (s !== to && labels.includes(`status:${s}`)) args.push("--remove-label", `status:${s}`);
  if (to !== "ready") args.push("--add-label", `status:${to}`);
  if (args.length > 3) gh.text(args);
  if (note) gh.text(["issue", "comment", String(number), "--body", note]);
  return { status: "ok", title: `#${number} is now ${to}` };
}

// Records drift when somebody forgets to close something. Each line says what to do about it.
export const CLEAR_STATUS_GRACE_MINUTES = 10;

export function findDrift({ issues, milestones, merged, since, now = Date.now() }) {
  const out = [];
  const tracked = issues.filter(trackedMarker);
  for (const parent of tracked.filter((i) => MARKER.exec(i.body)[2] === "release")) {
    const release = MARKER.exec(parent.body)[1];
    const open = tracked.filter((i) => MARKER.exec(i.body)[1] === release && i.number !== parent.number && i.state === "OPEN");
    if (parent.state === "CLOSED" && open.length) out.push(`#${parent.number} is closed but ${open.length} task(s) of ${release} are open: close them or reopen it`);
  }
  for (const i of tracked) {
    if (i.state !== "CLOSED" || !names(i).some((n) => n.startsWith("status:"))) continue;
    const closed = Date.parse(i.closedAt ?? "");
    const age = now - closed;
    const grace = CLEAR_STATUS_GRACE_MINUTES * 60_000;
    const recent = age >= -grace && age < grace;
    out.push(recent
      ? `#${i.number} was closed recently and still carries a status label: it may still be being cleared by the workflow; check again shortly`
      : `#${i.number} is closed but still carries a status label: remove it`);
  }
  for (const m of milestones) if (m.state === "open" && m.open_issues === 0 && m.closed_issues > 0) out.push(`milestone ${m.title} has no open issue: release it, or plan more work under it`);
  for (const p of merged) {
    if (since && p.mergedAt < since) continue;
    if (!(p.closingIssuesReferences ?? []).length && !hasIssueLink(p.body) && !names(p).includes("no-issue")) out.push(`pull request #${p.number} was merged without an issue: link one, or label it no-issue`);
  }
  return out;
}

export function check({ gh, now = Date.now() }) {
  const issues = listIssues(gh);
  const slug = slugOf(gh);
  const milestones = milestonesOf(gh, slug);
  // Work merged before the first tracked issue is history, not drift.
  const first = issues.filter(trackedMarker).map((i) => i.createdAt).sort();
  const merged = first.length ? (gh.json(["pr", "list", "--state", "merged", "--limit", "100", "--json", "number,mergedAt,labels,closingIssuesReferences,body"]) ?? []) : [];
  if (merged.length >= 100) throw new Error("more than 99 merged pull requests: the list is incomplete, so nothing was done");
  const reasons = findDrift({ issues, milestones, merged, since: first[0], now });
  return { status: reasons.length ? "blocked" : "ok", title: reasons.length ? `${reasons.length} record(s) out of date` : "records agree", reasons };
}

export function release({ gh, version, close = false }) {
  if (!RELEASE.test(version ?? "")) throw new Error("give the release as vX.Y.Z");
  const slug = slugOf(gh);
  const milestone = milestonesOf(gh, slug).find((m) => m.title === version);
  if (!milestone) return { status: "blocked", title: `no milestone ${version}`, reasons: ["nothing is tracked under this release: run track sync on its plan"] };
  const issues = listIssues(gh, version);
  const parent = issues.find((i) => MARKER.exec(i.body ?? "")?.[2] === "release");
  const open = issues.filter((i) => i.state === "OPEN" && i.number !== parent?.number);
  if (open.length) return { status: "blocked", title: `${version} is not finished`, reasons: open.map((i) => `#${i.number} is open: ${i.title}. Finish it or move it to a later milestone`) };
  if (!close) return { status: "ok", title: `${version} is finished: every task is closed` };
  if (parent?.state === "OPEN") gh.text(["issue", "close", String(parent.number)]);
  gh.text(["api", "--method", "PATCH", `repos/${slug}/milestones/${milestone.number}`, "-f", "state=closed"]);
  return { status: "ok", title: `${version} is closed` };
}

// The status page. It is written by a machine for anyone to read, so it carries no text an outsider can set:
// ids and titles come from the committed plan, and every other cell is a number or one of a fixed set of states.
const START = "<!-- pdz-status:start -->";
const END = "<!-- pdz-status:end -->";
const OPEN_PR_LIMIT = 500;
const NESTED_LIMIT = 100;
const VERDICT_STATE = { ready: "ready to merge", "must-fix": "must fix", "cannot-verify": "must fix" };
const TRUSTED_ASSOCIATIONS = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);

// A zero-width space keeps "@name" from mentioning anybody and "#1" from linking; an entity would not, since GitHub reads it back first.
const escapeCell = (text) => String(text)
  .replaceAll("\\|", "|")
  .replace(/\s+/g, " ")
  .replace(/[\\`*_[\]~|$]/g, "\\$&")
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;")
  .replace(/[@#]/g, "$&​");

export function timeLine(now, zone) {
  if (zone !== undefined && (typeof zone !== "string" || !zone || /^[+-]/.test(zone))) throw new Error(`.pdz/config.json: "timezone" must be an IANA name such as "Europe/Paris", not ${JSON.stringify(zone)}`);
  let format;
  try {
    format = new Intl.DateTimeFormat("en-US", { timeZone: zone ?? "UTC", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  } catch {
    throw new Error(`.pdz/config.json: unknown timezone ${JSON.stringify(zone)}`);
  }
  const p = Object.fromEntries(format.formatToParts(now).map((x) => [x.type, x.value]));
  const stamp = `updated ${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
  if (zone === undefined) return `${stamp} (UTC)`;
  const offset = Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(now / 60_000) * 60_000) / 60_000);
  const two = (n) => String(n).padStart(2, "0");
  return `${stamp} (UTC${offset < 0 ? "-" : "+"}${two(Math.floor(Math.abs(offset) / 60))}:${two(Math.abs(offset) % 60)})`;
}

// The newest verdict on the head commit wins; one for an older commit says nothing about this one.
function headVerdict(pr, trustedReviewers) {
  const trusted = new Set(trustedReviewers.filter(Boolean).map((t) => t.toLowerCase()));
  const author = pr.author?.toLowerCase();
  return pr.notes
    .filter((n) => n.author && (trusted.has(n.author.toLowerCase()) ||
      (n.author.toLowerCase() === author && TRUSTED_ASSOCIATIONS.has(n.association))))
    .map((n) => ({ ...n, found: lastVerdict(n.body) }))
    .filter((n) => n.found?.reviewer === "agent" && n.found.sha === pr.sha.toLowerCase())
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0]?.found.verdict;
}

// An outside fork can name any issue in "Closes", so only a branch of this repository moves a task.
const countingPr = (prs, number) => prs.filter((p) => p.isCrossRepository === false && p.closing.includes(number)).sort((a, b) => b.number - a.number)[0];

// Pure: every input is already fetched. `issues` maps a number to the issue. `mergedBy` holds each closed issue a merge closed,
// with the pull request's number when it is one of this repository.
export function statusTable({ rows, issues, prs, mergedBy, trustedReviewers = [] }) {
  const lines = ["| Task | Issue | Pull request | State |", "|---|---|---|---|"];
  for (const { id, title, number } of rows) {
    const issue = issues.get(number);
    const labels = names(issue);
    let pr;
    let state = "ready";
    if (issue.state === "CLOSED") {
      pr = mergedBy.get(number);
      state = mergedBy.has(number) ? "merged" : "closed";
    } else if (countingPr(prs, number)) {
      const open = countingPr(prs, number);
      pr = open.number;
      state = VERDICT_STATE[headVerdict(open, trustedReviewers)] ?? "waiting for review";
    } else if (labels.includes("status:blocked") || dependsOn(issue).some((n) => issues.get(n)?.state !== "CLOSED")) state = "blocked";
    else if (labels.includes("status:needs-detail")) state = "needs detail";
    else if (labels.includes("status:in-progress")) state = "in progress";
    else if (labels.includes("human-only")) state = "human";
    lines.push(`| ${escapeCell(`${id} ${title}`)} | #${number} | ${pr ? `#${pr}` : "-"} | ${state} |`);
  }
  return lines.join("\n");
}

// Puts the table between the markers and leaves the rest of the description alone.
export function spliceStatus(description, table, stamp) {
  const text = description ?? "";
  const block = `${START}\n${stamp}\n\n${table}\n${END}`;
  // A marker is a line of its own: a sentence that names one is ordinary text.
  const lines = (mark) => [...text.matchAll(new RegExp(`^[ \\t]*${mark}(?=[ \\t]*\\r?$)`, "gm"))];
  const starts = lines(START);
  const ends = lines(END);
  if (!starts.length && !ends.length) return { changed: true, block, text: text.trim() ? `${text}\n\n${block}` : block };
  if (starts.length !== 1 || ends.length !== 1 || ends[0].index < starts[0].index) throw new Error(`the milestone description needs exactly one "${START}" before one "${END}": repair it by hand`);
  const from = starts[0].index;
  const to = ends[0].index + ends[0][0].length;
  const old = text.slice(from + starts[0][0].length, ends[0].index).replaceAll("\r\n", "\n").trim().replace(/^updated [^\n]*\n+/, "");
  return { changed: old !== table, block, text: text.slice(0, from) + block + text.slice(to) };
}

// Read from HEAD, not the folder: an edit nobody committed must not reach a public page.
export function committedPlan(root, version) {
  const path = `plans/${version}/plan.md`;
  const listed = run("git", ["ls-tree", "--name-only", "HEAD", "--", path], { cwd: root });
  if (listed.code !== 0) throw new Error(`cannot read the committed plans: ${listed.err.trim()}`);
  if (!listed.out.trim()) return null;
  const shown = run("git", ["show", `HEAD:${path}`], { cwd: root });
  if (shown.code !== 0) throw new Error(`cannot read the committed ${path}: ${shown.err.trim()}`);
  return shown.out;
}

const allPages = (gh, path) => parseJsonStream(gh.text(["api", "--paginate", path])).flat();

function openPrsFor(gh, slug) {
  const found = gh.json(["pr", "list", "--repo", slug, "--state", "open", "--limit", String(OPEN_PR_LIMIT), "--json", "number,headRefOid,isCrossRepository,author,closingIssuesReferences,body"]) ?? [];
  if (found.length >= OPEN_PR_LIMIT) throw new Error(`more than ${OPEN_PR_LIMIT - 1} open pull requests: the list is incomplete, so nothing was written`);
  return found.map((p) => {
    const refs = p.closingIssuesReferences ?? [];
    if (refs.length >= NESTED_LIMIT) throw new Error(`pull request #${p.number} closes ${NESTED_LIMIT} or more issues: the list is incomplete, so nothing was written`);
    const here = refs.filter((r) => refRepo(r) === null || refRepo(r) === slug.toLowerCase());
    const linked = new Set(here.map((r) => r.number));
    for (const number of issueLinks(p.body)) linked.add(number);
    return { number: p.number, sha: p.headRefOid, isCrossRepository: p.isCrossRepository, author: p.author?.login, closing: [...linked] };
  });
}

// Comments and review bodies both carry verdicts; both are read to the last page.
const notesOf = (gh, slug, number) => [
  ...allPages(gh, `repos/${slug}/issues/${number}/comments?per_page=100`)
    .map((c) => ({ author: c.user?.login, association: c.author_association, body: c.body, at: c.created_at })),
  ...allPages(gh, `repos/${slug}/pulls/${number}/reviews?per_page=100`)
    .filter((r) => r.submitted_at && r.state !== "DISMISSED")
    .map((r) => ({ author: r.user?.login, association: r.author_association, body: r.body, at: r.submitted_at })),
];

// Only the close event tells a merge from a hand close: a linked pull request may have merged without closing anything.
function mergedClosers(gh, slug, numbers) {
  if (!numbers.length) return new Map();
  const [owner, name] = slug.split("/");
  const fields = numbers.map((n) => `i${n}: issue(number:${n}){timelineItems(last:1,itemTypes:[CLOSED_EVENT]){nodes{... on ClosedEvent{closer{... on PullRequest{number merged repository{nameWithOwner}}}}}}}`);
  const repo = gh.graphql(`query($owner:String!,$name:String!){repository(owner:$owner,name:$name){${fields.join(" ")}}}`, { owner, name }).repository;
  return new Map(numbers.flatMap((n) => {
    const closer = repo[`i${n}`].timelineItems.nodes[0]?.closer;
    if (!closer?.merged) return [];
    // Another repository's pull request number would read, and link, as one of ours.
    const here = closer.repository?.nameWithOwner?.toLowerCase() === slug.toLowerCase();
    return [[n, here ? closer.number : undefined]];
  }));
}

function releaseTable({ gh, slug, plan, prs, trustedReviewers }) {
  const listed = listIssues(gh, plan.release, "number,state,body,labels,milestone", slug);
  const issues = new Map(listed.map((i) => [i.number, i]));
  const byTask = new Map(listed.flatMap((i) => {
    const found = trackedMarker(i);
    return found?.[1] === plan.release ? [[found[2], i.number]] : [];
  }));
  const rows = [...plan.tasks]
    .sort((a, b) => a.line - b.line)
    .map((t) => ({ id: t.id, title: t.title, number: t.issue || (!t.finished && byTask.get(t.id)) }))
    .filter((r) => r.number);
  // A task or a blocker may have moved to another release: it is read on its own, not guessed.
  const read = (n) => {
    if (!issues.has(n)) issues.set(n, gh.json(["issue", "view", String(n), "--repo", slug, "--json", "number,state,body,labels"]));
    return issues.get(n);
  };
  for (const r of rows) {
    const issue = read(r.number);
    if (issue.state === "OPEN") dependsOn(issue).forEach(read);
  }
  const mergedBy = mergedClosers(gh, slug, rows.map((r) => r.number).filter((n) => issues.get(n).state === "CLOSED"));
  const counted = new Set(rows.filter((r) => issues.get(r.number).state === "OPEN").map((r) => countingPr(prs, r.number)).filter(Boolean));
  for (const pr of counted) pr.notes ??= notesOf(gh, slug, pr.number);
  return { rows, table: statusTable({ rows, issues, prs, mergedBy, trustedReviewers }) };
}

export function publish({ gh, slug, version, root, config, words = [], dryRun = false, now = Date.now() }) {
  if (version !== undefined && !RELEASE.test(version)) throw new Error("give the release as vX.Y.Z");
  const stamp = timeLine(now, config?.timezone);
  let text;
  if (version) {
    text = committedPlan(root, version);
    if (text === null) return { status: "blocked", title: `nothing was published for ${version}`, reasons: [`plans/${version}/plan.md is not committed on the checked-out branch`] };
  }
  const milestones = allPages(gh, `repos/${slug}/milestones?state=${version ? "all" : "open"}&per_page=100`);
  const wanted = milestones.filter((m) => (version ? m.title === version : m.state === "open" && RELEASE.test(m.title)));
  if (version && !wanted.length) return { status: "blocked", title: `no milestone ${version}`, reasons: ["nothing is tracked under this release: run track sync on its plan"] };
  const lines = [];
  // Every release is built and checked before the first write, so a refusal really means nothing changed.
  const writes = [];
  let prs;
  for (const m of wanted) {
    const source = version ? text : committedPlan(root, m.title);
    if (source === null) {
      lines.push(`${m.title}: skipped, its plan is not on the checked-out branch`);
      continue;
    }
    const plan = parsePlan(source);
    if (plan.release !== m.title) throw new Error(`plans/${m.title}/plan.md says release: ${plan.release}`);
    prs ??= openPrsFor(gh, slug);
    const { rows, table } = releaseTable({ gh, slug, plan, prs, trustedReviewers: config?.trustedReviewers ?? [] });
    const leaks = refusePrivate(rows.map((r) => ({ where: `task ${r.id}`, text: r.title })), words);
    if (leaks.length) return { status: "blocked", title: "nothing was published: the plan holds private data", reasons: leaks };
    const next = spliceStatus(m.description, table, stamp);
    if (dryRun) lines.push(`${m.title}: ${next.changed ? "would write" : "unchanged, would not write"}`, ...next.block.split("\n"));
    else if (next.changed) writes.push({ m, table });
    else lines.push(`${m.title}: unchanged`);
  }
  for (const { m, table } of writes) {
    // Reading GitHub takes a while and the whole description is replaced, so it is read again right before the write.
    const path = `repos/${slug}/milestones/${m.number}`;
    const fresh = spliceStatus(gh.json(["api", path]).description, table, stamp);
    if (fresh.changed) gh.text(["api", "--method", "PATCH", path, "-f", `description=${fresh.text}`]);
    lines.push(`${m.title}: ${fresh.changed ? "written" : "unchanged"}`);
  }
  return { status: "ok", title: wanted.length ? `${dryRun ? "dry run, " : ""}${wanted.length} milestone(s) looked at` : "no open release milestone", lines };
}

// gh repo view ignores GH_REPO while other gh commands follow it, so the repository is settled once and named on every call.
function repoSlug(gh, given) {
  const slug = given ? given.replace(/^(https:\/\/)?github\.com\//, "") : slugOf(gh);
  if (!/^[\w.-]+\/[\w.-]+$/.test(slug)) throw new Error(`the repository must be owner/name, not "${given}"`);
  return slug;
}

// Without a release the one plan that is in progress is meant; two would be a guess.
export function planFile(root, release) {
  if (release) {
    if (!RELEASE.test(release)) throw new Error("give the release as vX.Y.Z");
    const file = join(root, "plans", release, "plan.md");
    if (!existsSync(file)) throw new Error(`no plan at plans/${release}/plan.md`);
    return file;
  }
  const dir = join(root, "plans");
  const open = (existsSync(dir) ? readdirSync(dir) : []).map((d) => join(dir, d, "plan.md")).filter((f) => existsSync(f) && parseFrontMatter(readFileSync(f, "utf8")).data?.status === "in-progress");
  if (open.length !== 1) throw new Error(`give --release vX.Y.Z: ${open.length ? "more than one plan is in progress" : "no plan is in progress"}`);
  return open[0];
}

const FILES_REFUSED = ["labels", "sync", "board", "publish"];

// Files mode: the plan holds todo and done, and everything else is read from git and gh.
function filesCommand({ cmd, values, positionals, root, gh, deps }) {
  const file = planFile(root, cmd === "release" ? positionals[0] ?? values.release : values.release);
  const plan = parsePlan(readFileSync(file, "utf8"));
  const git = deps.git ?? readGit(root);
  const rows = deriveFiles({ tasks: plan.tasks, git, gh, since: deps.since === undefined ? planStart(root, relative(root, file).replaceAll("\\", "/")) : deps.since });
  if (cmd === "status") return filesStatus({ plan, rows });
  if (cmd === "check") return filesCheck({ plan, rows, git });
  if (cmd === "release") return filesRelease({ plan, rows, close: values.close });
  const [id, to] = positionals;
  if (!id || !to) throw new Error("usage: track move <task id> <todo|done>");
  const result = filesMove({ plan, id, to, row: rows.find((r) => r.id === id), note: values.note });
  if (result.status === "ok") writeFileSync(file, setMark(plan, id, to));
  return result;
}

export async function main(argv, deps = {}) {
  const [cmd, ...rest] = argv;
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: { release: { type: "string" }, note: { type: "string" }, close: { type: "boolean" }, "dry-run": { type: "boolean" }, title: { type: "string" }, json: { type: "boolean" }, repo: { type: "string" } },
  });
  if (values.repo !== undefined && cmd !== "publish") throw new Error("--repo is only for track publish");
  const gh = deps.gh ?? makeGh();
  const root = deps.root ?? repoRoot();
  const words = deps.words ?? userSettings().privateWords ?? [];
  // An unreadable setting stops the command: no mode is guessed.
  const mode = trackerOf(deps.config === undefined ? repoConfig(root) : deps.config);
  let result;
  if (mode === "files" && FILES_REFUSED.includes(cmd)) {
    result = { status: "blocked", title: `track ${cmd} needs the github tracker`, reasons: ['this repo tracks work in files: set "tracker": "github" in .pdz/config.json to use issues, labels and a board'] };
  } else if (mode === "files" && ["status", "move", "check", "release"].includes(cmd)) {
    result = filesCommand({ cmd, values, positionals, root, gh, deps });
  } else if (cmd === "labels") {
    const made = ensureLabels(gh, readLabels());
    result = { status: "ok", title: `${made.length} labels are in place`, lines: made };
  } else if (cmd === "sync") {
    const file = positionals[0];
    if (!file || !existsSync(resolve(root, file))) throw new Error("usage: track sync plans/vX.Y.Z/plan.md [--dry-run]");
    const full = resolve(root, file);
    result = sync({ gh, planText: readFileSync(full, "utf8"), planPath: file.replaceAll("\\", "/"), words, dryRun: values["dry-run"] });
    if (result.text) writeFileSync(full, result.text);
    delete result.text;
  } else if (cmd === "publish") {
    if (positionals.length > 1) throw new Error("usage: track publish [vX.Y.Z] [--dry-run] [--repo owner/name]");
    const slug = repoSlug(gh, values.repo ?? (deps.env ?? process.env).GH_REPO);
    const config = deps.config === undefined ? repoConfig(root) : deps.config;
    result = publish({ gh, slug, root, config, words, version: positionals[0] ?? values.release, dryRun: values["dry-run"], now: deps.now });
  } else if (cmd === "status") result = status({ gh, release: values.release, slug: repoSlug(gh, (deps.env ?? process.env).GH_REPO) });
  else if (cmd === "move") {
    const [number, to] = positionals;
    if (!/^\d+$/.test(number ?? "")) throw new Error("usage: track move <issue> <in-progress|blocked|needs-detail|ready> [--note <text>]");
    result = move({ gh, number: Number(number), to, note: values.note, words });
  } else if (cmd === "check") result = check({ gh, now: deps.now });
  else if (cmd === "release") result = release({ gh, version: positionals[0], close: values.close });
  else if (cmd === "board") {
    const { board } = await import("./lib/board.mjs");
    result = board({ gh, title: values.title, root, config: repoConfig(root) });
  } else throw new Error("usage: track <labels|sync|status|move|check|release|board|publish>");
  print(result, values.json);
  return result.status === "ok" ? EXIT.OK : EXIT.BLOCKED;
}

runMain(import.meta.url, main);
