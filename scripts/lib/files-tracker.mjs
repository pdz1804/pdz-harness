import { run } from "./cli.mjs";

// One search per state covers all task branches; exactly this many rows may be a cut-off list, so task states become unknown.
export const PR_LIMIT = 100;
const DERIVED = ["in-progress", "review", "blocked", "needs-detail"];

// "t1" must never match "task/t10-x", so the id is followed by the end or a dash.
// The match is case-sensitive on purpose: branches are lowercase by convention, and a miss errs toward todo.
const matchesId = (name, id) => name === id.toLowerCase() || name.startsWith(`${id.toLowerCase()}-`);

// Ids "T1" and "T1-fix" both match "task/t1-fix-login"; the longest plan id owns it, so T1 is not marked done by T1-fix's work.
export function branchMatches(branch, id, ids = [id]) {
  if (!String(branch).startsWith("task/")) return false;
  const name = branch.slice("task/".length);
  return matchesId(name, id) && !ids.some((other) => other.length > id.length && matchesId(name, other));
}

// Task ids restart each release, so only merges after the plan first entered git can count. A commit time (not a date)
// separates two releases planned on one day. No --follow: a plan copied from an earlier one would inherit that
// plan's date. A plan moved later gets the move commit's time, which only errs toward todo or unknown (accepted). A shallow clone cuts history, so the oldest commit it shows may not be
// the one that added the plan: that, a plan not committed yet, or a failed git call gives null (unknown, never done).
export function planStart(root, planPath, runner = run) {
  const shallow = runner("git", ["rev-parse", "--is-shallow-repository"], { cwd: root });
  if (shallow.code !== 0 || shallow.out.trim() !== "false") return null;
  const r = runner("git", ["log", "--diff-filter=A", "--format=%cI", "--", planPath], { cwd: root });
  if (r.code !== 0) return null;
  const oldest = r.out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop();
  return oldest && Number.isFinite(Date.parse(oldest)) ? oldest : null;
}

// The worktree registry is not read: `worktree remove` deletes its entry once a task merges.
export function readGit(root, runner = run) {
  const out = (args) => {
    const r = runner("git", args, { cwd: root });
    if (r.code !== 0) throw new Error(`git ${args.join(" ")} failed: ${(r.err || r.out).trim()}`);
    return r.out;
  };
  const branches = out(["branch", "--list", "task/*", "--format=%(refname:short)"]).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const worktrees = [];
  for (const block of out(["worktree", "list", "--porcelain"]).split(/\r?\n\r?\n/)) {
    const path = /^worktree (.+)$/m.exec(block)?.[1];
    if (path) worktrees.push({ path, branch: /^branch refs\/heads\/(.+)$/m.exec(block)?.[1] });
  }
  return { branches, worktrees };
}

// Precedence: merged, then open, then a worktree or branch, then todo. Any gh failure is "unknown", never a guess.
// `since` is when the plan entered git: an older merged "task/t1-..." must not mark this release's T1 done, so a
// merge that would count with no cut-off, or with no mergedAt, is unknown instead.
export function deriveFiles({ tasks, git, gh, since }) {
  let base = null;
  let baseWhy = "";
  try {
    base = gh.json(["repo", "view", "--json", "defaultBranchRef"])?.defaultBranchRef?.name ?? null;
    if (!base) baseWhy = "the default branch is not known";
  } catch (e) {
    baseWhy = `the default branch could not be read: ${e.message.split("\n")[0]}`;
  }
  const ids = tasks.map((t) => t.id);
  const sinceMs = Date.parse(since ?? "");
  // One search per state, not one per task: the search API allows only about 30 requests a minute.
  const sweeps = new Map();
  const sweep = (state) => {
    if (!sweeps.has(state)) {
      try {
        const rows = gh.json(["pr", "list", "--state", state, "--search", "head:task/", "--json", "number,headRefName,baseRefName,mergedAt", "--limit", String(PR_LIMIT)]) ?? [];
        if (rows.length >= PR_LIMIT) throw new Error(`${rows.length} ${state} pull requests matched, so the list may be cut short`);
        sweeps.set(state, { rows });
      } catch (e) {
        sweeps.set(state, { why: e.message.split("\n")[0] });
      }
    }
    return sweeps.get(state);
  };
  return tasks.map((task) => {
    const local = git.branches.some((b) => branchMatches(b, task.id, ids)) || git.worktrees.some((w) => w.branch && branchMatches(w.branch, task.id, ids)) ? "in-progress" : "todo";
    const unknown = (why) => ({ id: task.id, state: "unknown", why, local });
    if (!base) return unknown(baseWhy);
    try {
      const mergedSweep = sweep("merged");
      if (mergedSweep.why) throw new Error(mergedSweep.why);
      const toBase = mergedSweep.rows.filter((p) => branchMatches(p.headRefName, task.id, ids) && p.baseRefName === base);
      if (toBase.length && !Number.isFinite(sinceMs)) throw new Error("when the plan entered git is not known, so an older merge cannot be told from this release's");
      if (toBase.some((p) => !Number.isFinite(Date.parse(p.mergedAt ?? "")))) throw new Error("a merged pull request has no merge time");
      const merged = toBase.find((p) => Date.parse(p.mergedAt) >= sinceMs);
      if (merged) return { id: task.id, state: "done", pr: merged.number, local };
      const openSweep = sweep("open");
      if (openSweep.why) throw new Error(openSweep.why);
      const open = openSweep.rows.find((p) => branchMatches(p.headRefName, task.id, ids));
      if (open) return { id: task.id, state: "review", pr: open.number, local };
    } catch (e) {
      return unknown(e.message.split("\n")[0]);
    }
    return { id: task.id, state: local, local };
  });
}

const markOf = (task) => task.status.toLowerCase();

export function filesStatus({ plan, rows }) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const ready = plan.tasks.filter((t) => byId.get(t.id).state === "todo" && t.depends.every((d) => byId.get(d).state === "done")).map((t) => t.id);
  const lines = plan.tasks.map((t) => {
    const r = byId.get(t.id);
    const notes = [];
    if (r.state === "unknown") notes.push(`review unknown, local: ${r.local}; ${r.why}`);
    if (r.pr) notes.push(`pull request #${r.pr}`);
    if ((r.state === "done") !== (markOf(t) === "done") && r.state !== "unknown") notes.push(`plan says ${markOf(t) || "nothing"}`);
    return `${t.id.padEnd(4)} ${r.state.padEnd(12)} ${t.title}${notes.length ? `  (${notes.join("; ")})` : ""}`;
  });
  const done = rows.filter((r) => r.state === "done").length;
  return { status: "ok", title: `${done} of ${rows.length} done; ready now: ${ready.join(", ") || "none"}`, lines, tasks: rows, ready };
}

// Done-ness only: the plan holds todo and done, so a derived in-progress or review never disagrees with todo.
export function filesCheck({ plan, rows, git }) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const reasons = [];
  for (const t of plan.tasks) {
    const r = byId.get(t.id);
    if (r.state === "unknown") reasons.push(`cannot verify ${t.id}: ${r.why}`);
    else if (r.state === "done" && markOf(t) !== "done") reasons.push(`${t.id} is merged (pull request #${r.pr}) but the plan says ${markOf(t) || "nothing"}: write done in the plan-update pull request`);
    else if (r.state !== "done" && markOf(t) === "done") reasons.push(`${t.id} is marked done but no merged pull request into the default branch was found`);
  }
  for (const w of git.worktrees) {
    const ids = plan.tasks.map((x) => x.id);
    const t = w.branch && plan.tasks.find((x) => branchMatches(w.branch, x.id, ids));
    if (t && byId.get(t.id).state === "done") reasons.push(`worktree ${w.path} belongs to ${t.id}, which is done: remove it`);
  }
  return { status: reasons.length ? "blocked" : "ok", title: reasons.length ? `${reasons.length} record(s) out of date` : "the plan agrees with git", reasons };
}

export function filesRelease({ plan, rows, close }) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const reasons = [];
  for (const t of plan.tasks) {
    const r = byId.get(t.id);
    if (r.state === "unknown") reasons.push(`cannot verify ${t.id}: ${r.why}`);
    else if (r.state !== "done") reasons.push(`${t.id} is not done: ${t.title}`);
    else if (markOf(t) !== "done") reasons.push(`${t.id} is merged but the plan says ${markOf(t) || "nothing"}: write done in the plan-update pull request`);
  }
  if (reasons.length) return { status: "blocked", title: `${plan.release} is not finished`, reasons };
  return { status: "ok", title: `${plan.release} is finished: every task is done${close ? "; files mode has no milestone to close" : ""}` };
}

// The mark is written only by the plan-update pull request, so this checks and the caller writes.
export function filesMove({ plan, id, to, row, note }) {
  const refuse = (why) => ({ status: "blocked", title: `${id} was not changed`, reasons: [why] });
  if (DERIVED.includes(to)) return refuse(`"${to}" is worked out from git and never written; show a blocker or missing detail in the Note column instead`);
  if (!["todo", "done"].includes(to)) throw new Error("state must be todo or done");
  if (note) return refuse("write a note in the plan row's Note column by hand");
  if (plan.columns[plan.last].toLowerCase() !== "status") return refuse("the plan's last column is Issue, not Status: this plan is tracked in github");
  if (!plan.tasks.some((t) => t.id === id)) return refuse(`no task ${id} in the plan`);
  if (to === "done" && row.state !== "done") return refuse(row.state === "unknown" ? `cannot verify ${id}: ${row.why}` : `${id} has no merged pull request into the default branch yet`);
  return { status: "ok", title: `${id} is now ${to}` };
}
