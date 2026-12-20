import { parseArgs } from "node:util";
import { carryEnabled, judgeCarry } from "./lib/carry.mjs";
import { EXIT, makeGh, print, runMain } from "./lib/cli.mjs";
import { hasIssueLink } from "./lib/issue-link.mjs";
import { parseJsonStream } from "./lib/json-stream.mjs";
import { repoConfig, repoRoot, trackerOf, userSettings } from "./lib/settings.mjs";
import { lastVerdict } from "./lib/verdict.mjs";

const MIN = 60_000;
const MISSING_CHECK_MINUTES = 10;
const BOT_SILENCE_MINUTES = 30;
const MIN_LOG_LINES = 20;
const MAX_PROBLEMS_PER_JOB = 3;
const POLL_MS = 20_000;
const EXPECTED_LINE = "expected, a test causes this on purpose";

const PROBLEM_LINES = [
  /##\[error\]/,
  /##\[warning\]/,
  /Traceback \(most recent call last\)/,
  /\b\w+Error: /,
  /internal error/i,
  /\b\d+ flaky\b/,
];

const BOILERPLATE_STEP = [
  /^(set up job|complete job)$/i,
  /^post\b/i,
  /\bcheck ?out\b/i,
  /\bset ?up\b/i,
  /\bactions\/cache\b/i,
  /\bactions\/(upload|download)-artifact\b/i,
  /^run\s+(?:\S+\s+)?(?:install|sync|ci)\b/i,
  /^install\s+(dependencies|packages|requirements|tools)\b/i,
];
const boilerplateStep = (name) => BOILERPLATE_STEP.some((re) => re.test(String(name ?? "").trim()));

const PR_FIELDS = "number,state,isDraft,headRefOid,baseRefName,baseRefOid,mergeable,author,url,labels,closingIssuesReferences,body";

// A closing reference can point at another repository's issue with the same number, so only this repository's count.
const refRepo = (r) => (r.repository ? `${r.repository.owner.login}/${r.repository.name}`.toLowerCase() : null);
const closesHere = (refs, repo) => (refs ?? []).some((r) => refRepo(r) === null || refRepo(r) === String(repo ?? "").toLowerCase());

const THREADS_QUERY =
  "query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){pullRequest(number:$number){reviewThreads(first:100){pageInfo{hasNextPage} nodes{isResolved isOutdated path line comments(first:1){nodes{author{login} body}}}}}}}";

const flat = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const cut = (s, n) => (flat(s).length > n ? `${flat(s).slice(0, n - 1)}…` : flat(s));
const same = (a, b) => !!a && !!b && String(a).toLowerCase() === String(b).toLowerCase();
const ms = (t) => (t instanceof Date ? t.getTime() : typeof t === "number" ? t : Date.parse(t));

function patternRe(pattern) {
  try {
    return new RegExp(pattern);
  } catch {
    // A pattern that is not a regex still has to mean something: match it as plain text.
    return new RegExp(String(pattern).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  }
}

function knownLogLinesOf(config, nowMs) {
  const entries = config.knownLogLines ?? [];
  if (!Array.isArray(entries)) throw new Error('.pdz/config.json: "knownLogLines" must be a list');
  return entries.map((k, i) => {
    if (!k || typeof k !== "object" || Array.isArray(k)) throw new Error(`.pdz/config.json: "knownLogLines[${i}]" must be an object with "pattern" and "until"`);
    if (typeof k.pattern !== "string" || !k.pattern.trim()) throw new Error(`.pdz/config.json: "knownLogLines[${i}].pattern" must be a non-empty string, not ${JSON.stringify(k.pattern)}`);
    // Date parsing rolls a bad calendar day into another month or returns NaN, so check the day survives a round trip.
    const day = typeof k.until === "string" && /^\d{4}-\d{2}-\d{2}$/.test(k.until) ? new Date(`${k.until}T23:59:59.999Z`) : null;
    const until = day && !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === k.until ? day.getTime() : NaN;
    if (!Number.isFinite(until)) throw new Error(`.pdz/config.json: "knownLogLines[${i}].until" must be a YYYY-MM-DD date, not ${JSON.stringify(k.until)}`);
    return { ...k, re: patternRe(k.pattern), live: until >= nowMs };
  });
}

function botReviewMode(config, settings) {
  const read = (source, value) => {
    if (value === undefined) return null;
    if (value !== "on" && value !== "off") throw new Error(`${source}: "botReview" must be exactly "on" or "off", not ${JSON.stringify(value)}`);
    return value;
  };
  const fromConfig = read(".pdz/config.json", config.botReview);
  const fromSettings = read("~/.pdz/settings.json", settings?.botReview);
  return fromConfig === "off" || fromSettings === "off" ? "off" : "on";
}

// Pure: every input is already fetched, so tests need no network.
export function evaluate({ pr, repo, compare, carry = null, checks = [], logs = {}, annotations = {}, steps = {}, threads = [], threadsTruncated = false, reviews = [], comments = [], headDate, config, settings = {}, now, noLogs = false }) {
  if (!config) return { status: "blocked", reasons: ["no .pdz/config.json: run pdz-setup"], sha: pr?.headRefOid ?? null };

  let tracker;
  try {
    tracker = trackerOf(config);
  } catch (e) {
    return { status: "blocked", reasons: [e.message], sha: pr?.headRefOid ?? null };
  }
  const nowMs = ms(now);
  let known;
  try {
    known = knownLogLinesOf(config, nowMs);
  } catch (e) {
    return { status: "blocked", reasons: [e.message], sha: pr?.headRefOid ?? null };
  }
  let botReview;
  try {
    botReview = botReviewMode(config, settings);
  } catch (e) {
    return { status: "blocked", reasons: [e.message], sha: pr?.headRefOid ?? null };
  }
  const botOff = botReview === "off";
  const sha = String(pr.headRefOid).toLowerCase();
  const headMs = ms(headDate);
  const blocked = [];
  const waiting = [];
  const block = (m) => blocked.push(m);
  const wait = (m) => waiting.push(m);
  const bot = settings.reviewBot ?? null;
  const botLogin = bot?.login ?? null;
  const isBot = (login) => same(login, botLogin);
  let carryOn = false;
  try {
    carryOn = carryEnabled(config);
  } catch (e) {
    block(e.message);
  }

  // 1. The pull request itself
  if (pr.state !== "OPEN") block(`pull request is ${String(pr.state).toLowerCase()}, not open`);
  if (pr.isDraft) block("pull request is a draft: mark it ready for review");
  if (tracker === "github" && !closesHere(pr.closingIssuesReferences, repo) && !hasIssueLink(pr.body) && !(pr.labels ?? []).some((l) => l.name === "no-issue")) {
    block('no linked issue: write "Closes #<number>", "Fixes #<number>", "Resolves #<number>", "Refs #<number>" or "Part of #<number>" in the pull request body, or label it no-issue');
  }
  if (pr.mergeable === "CONFLICTING") block("pull request has merge conflicts: update the branch from main and fix them");
  else if (pr.mergeable === "UNKNOWN") wait("GitHub has not worked out yet whether the branch merges: run again in a moment");

  // 2. Up to date with the base branch
  const behind = compare?.behind_by ?? 0;
  if (behind > 0) block(`branch is ${behind} commit${behind === 1 ? "" : "s"} behind ${pr.baseRefName}: update it, then CI and review run again`);

  // 3. Checks
  const runs = checks.filter((r) => r.name !== config.gateJob);
  const required = (config.requiredChecks ?? []).filter((n) => n !== config.gateJob);
  if (!required.length) block("no required checks listed: add requiredChecks to .pdz/config.json");
  for (const name of required) {
    if (runs.some((r) => r.name === name)) continue;
    if (nowMs - headMs < MISSING_CHECK_MINUTES * MIN) wait(`required check "${name}" has not started yet`);
    else block(`required check "${name}" is missing after ${MISSING_CHECK_MINUTES} minutes: is the workflow wired to this branch?`);
  }
  const skippable = config.skippable ?? {};
  const requiredSet = new Set(required);
  const stepsMayAllSkip = Array.isArray(config.stepsMayAllSkip) ? config.stepsMayAllSkip : [];
  for (const run of runs) {
    if (run.status !== "completed") {
      wait(`check "${run.name}" is still running`);
      continue;
    }
    const c = run.conclusion;
    if (c === "success" || c === "neutral") continue;
    if (c === "skipped") {
      if (!skippable[run.name]) block(`check "${run.name}" was skipped and the repo gives no reason: list it in skippable, or fix the workflow`);
      continue;
    }
    block(`check "${run.name}" ${c}${noLogs ? ": logs not read (--no-logs)" : ""}`);
  }

  // 4. Logs and annotations
  for (const k of known) if (!k.live) block(`known log line "${cut(k.pattern, 60)}" expired on ${k.until}: fix the cause, or renew it with a new date`);
  const excused = (line) => line.includes(EXPECTED_LINE) || known.some((k) => k.live && k.re.test(line));

  for (const run of runs) {
    if (run.status !== "completed") continue;
    const problems = [];
    if (run.app?.slug === "github-actions" && run.conclusion !== "skipped" && requiredSet.has(run.name)) {
      const jobSteps = steps[run.id];
      if (jobSteps && !Array.isArray(jobSteps)) {
        const why = jobSteps.error ? ` (${cut(jobSteps.error, 100)})` : "";
        block(`job "${run.name}": cannot read its steps${why}: open the job in GitHub, or approve the workflow run if it is from a fork`);
      } else if (Array.isArray(jobSteps) && !stepsMayAllSkip.includes(run.name)) {
        const skipped = jobSteps.filter((s) => s.conclusion === "skipped").map((s) => String(s.name ?? "unnamed step"));
        const ranReal = jobSteps.some((s) => s.status === "completed" && s.conclusion === "success" && !boilerplateStep(s.name));
        if (skipped.length && !ranReal) block(`job "${run.name}": only setup steps ran and these steps were skipped: ${skipped.join(", ")}: fix the workflow condition, or list the job in stepsMayAllSkip`);
      }
    }
    if (!noLogs && run.app?.slug === "github-actions" && run.conclusion !== "skipped") {
      const log = logs[run.id];
      if (log === undefined || log === null || typeof log !== "string") {
        const why = log?.error ? ` (${cut(log.error, 100)})` : "";
        block(`job "${run.name}": cannot read its log${why}: open the job in GitHub, or approve the workflow run if it is from a fork`);
      } else {
        const lines = log.split(/\r?\n/);
        if (lines.length && lines[lines.length - 1] === "") lines.pop();
        if (lines.length < MIN_LOG_LINES) problems.push(`log too short to trust (${lines.length} lines)`);
        for (const line of lines) {
          if (PROBLEM_LINES.some((re) => re.test(line)) && !excused(line)) problems.push(cut(line, 160));
        }
      }
    }
    for (const a of annotations[run.id] ?? []) {
      if (a.annotation_level === "notice") continue;
      if (excused(String(a.message ?? ""))) continue;
      problems.push(cut(`annotation (${a.annotation_level}) ${a.path ?? ""}${a.start_line ? `:${a.start_line}` : ""} ${a.message ?? ""}`, 160));
    }
    for (const p of problems.slice(0, MAX_PROBLEMS_PER_JOB)) block(`job "${run.name}": ${p}`);
    if (problems.length > MAX_PROBLEMS_PER_JOB) block(`job "${run.name}": and ${problems.length - MAX_PROBLEMS_PER_JOB} more problem line(s): read the log`);
  }

  // 5. Review threads: every one resolved, outdated or not
  for (const t of threads) {
    if (t.isResolved) continue;
    const first = t.comments?.nodes?.[0];
    const where = t.path ? `${t.path}${t.line ? `:${t.line}` : ""}` : "(no file)";
    block(`unresolved thread ${where} ${first?.author?.login ?? "unknown"}: ${cut(first?.body, 100)}`);
  }
  if (threadsTruncated) block("more than 100 review threads: resolve some, then run again");

  // 5b. Reviews: the latest verdict of each person counts
  const latest = new Map();
  for (const r of [...reviews].sort((a, b) => ms(a.submitted_at) - ms(b.submitted_at))) {
    if (!["APPROVED", "CHANGES_REQUESTED", "DISMISSED"].includes(r.state)) continue;
    latest.set(String(r.user?.login).toLowerCase(), r);
  }
  for (const [login, r] of latest) if (r.state === "CHANGES_REQUESTED") block(`${login} requested changes: fix them, then ask for another review`);
  if (config.humanApproval) {
    const ok = [...latest.entries()].some(([login, r]) => r.state === "APPROVED" && r.user?.type !== "Bot" && !same(login, pr.author?.login) && !isBot(login));
    if (!ok) block("no approval from another person: ask someone other than the author to approve");
  }

  // 6. Verdicts hidden in comments and review bodies
  const items = [
    ...comments.map((c) => ({ author: c.user?.login, body: c.body ?? "", at: ms(c.created_at), url: c.html_url })),
    ...reviews.map((r) => ({ author: r.user?.login, body: r.body ?? "", at: ms(r.submitted_at), url: r.html_url })),
  ];
  const judge = (who, found, where) => {
    if (found.sha !== sha) block(`${who} verdict is for an older commit ${found.sha.slice(0, 7)}: ask for a new one on ${sha.slice(0, 7)}`);
    else if (found.verdict !== "ready") block(`${who} verdict is ${found.verdict}${where ? `: ${where}` : ""}`);
  };

  // Anyone can comment, so a verdict counts only from the author or a listed reviewer, and only when it says it is the agent's.
  const trusted = [pr.author?.login, ...(config.trustedReviewers ?? []), ...(settings.trustedReviewers ?? [])].filter(Boolean);
  const ignored = [];
  const valid = [];
  for (const i of items) {
    if (isBot(i.author)) continue;
    const found = lastVerdict(i.body);
    if (!found) continue;
    if (!trusted.some((t) => same(t, i.author))) ignored.push(`ignored a verdict from ${i.author}: not a trusted reviewer`);
    else if (found.reviewer !== "agent") ignored.push(`ignored a verdict from ${i.author}: it does not say reviewer=agent`);
    else valid.push({ ...i, found });
  }
  const olderBlock = (who, found) => block(`${who} verdict is for an older commit ${found.sha.slice(0, 7)}: ask for a new one on ${sha.slice(0, 7)}`);
  const checkPasses = (run) => run.status === "completed" && (run.conclusion === "success" || run.conclusion === "neutral" || (run.conclusion === "skipped" && !!skippable[run.name]));
  const missingRequired = required.filter((name) => !runs.some((run) => run.name === name));
  const checksPending = runs.some((run) => run.status !== "completed") || missingRequired.some((name) => nowMs - headMs < MISSING_CHECK_MINUTES * MIN);
  // A pending check leaves the result unfinished so --wait can poll; only a settled failure or a missing check refuses the carry.
  const checksRefuse = required.length === 0 || missingRequired.some((name) => nowMs - headMs >= MISSING_CHECK_MINUTES * MIN) || runs.some((run) => run.status === "completed" && !checkPasses(run));
  let carried = null;
  const judgeAgent = (found, where) => {
    if (found.sha === sha) return judge("agent", found, where);
    if (!carryOn) return judge("agent", found, where);
    const result = judgeCarry({
      headSha: sha,
      baseRefName: pr.baseRefName,
      verdict: found,
      checksRefuse,
      compareJtoH: carry?.ahead,
      compareBaseToH: compare,
      compareBaseToJ: carry?.baseToVerdict,
      parentCompares: carry?.parents ?? {},
    });
    if (!result.ok) {
      olderBlock("agent", found);
      block(result.reason);
      return;
    }
    if (!checksPending) carried = `verdict carried from ${found.sha} over ${result.merges} base merge${result.merges === 1 ? "" : "s"}`;
  };
  const agent = valid.sort((a, b) => b.at - a.at)[0];
  if (!agent) {
    block("no agent verdict: run the review and post its pdz-verdict line (with reviewer=agent) from the author's account or a trusted reviewer");
    for (const m of new Set(ignored)) block(m);
  } else judgeAgent(agent.found, agent.url);

  if (config.reviewBot && !botOff) {
    if (!bot?.trigger || !bot?.login) {
      block("repo wants a review bot but your settings name none: set reviewBot.trigger and reviewBot.login in your pdz settings");
    } else {
      const trigger = comments
        .filter((c) => !isBot(c.user?.login) && String(c.body ?? "").includes(bot.trigger) && ms(c.created_at) > headMs)
        .sort((a, b) => ms(b.created_at) - ms(a.created_at))[0];
      if (!trigger) {
        block(`ask the bot: comment \`${bot.trigger}\``);
      } else {
        const asked = ms(trigger.created_at);
        const answer = items
          .filter((i) => isBot(i.author) && i.at > asked && i.body.trim())
          .sort((a, b) => b.at - a.at)[0];
        const minutes = Math.floor((nowMs - asked) / MIN);
        if (answer) {
          const found = lastVerdict(answer.body);
          if (!found) block(`the bot answered without a verdict line: read its comment ${answer.url ?? ""}`.trim());
          else if (found.reviewer && found.reviewer !== "bot") block(`the bot's verdict says reviewer=${found.reviewer}, not bot: read its comment ${answer.url ?? ""}`.trim());
          else judge("bot", found, answer.url);
        } else if (minutes < BOT_SILENCE_MINUTES) {
          wait(`waiting for the bot (${minutes} min)${minutes >= 15 ? `: ask once more with \`${bot.trigger}\`` : ""}`);
        } else {
          block(`no answer from the bot after ${BOT_SILENCE_MINUTES} min: the owner decides`);
        }
      }
    }
  }

  const status = blocked.length ? "blocked" : waiting.length ? "unfinished" : "ready";
  const notes = botOff ? ["bot review off by config"] : [];
  return { status, reasons: [...blocked, ...waiting], blocked, unfinished: waiting, sha, notes, ...(carried ? { carried } : {}) };
}

const pages = (gh, path) => parseJsonStream(gh.text(["api", "--paginate", path])).flatMap((p) => (Array.isArray(p) ? p : [p]));

// With --repo the gate cannot trust the working folder: a pull request could edit its own gate
// config, so the config comes from the base branch on GitHub, never from the head or a local clone.
export function fetchBaseConfig({ gh, number, repo }) {
  const pr = gh.json(["pr", "view", String(number), "--json", "baseRefName", "--repo", repo]);
  const ref = encodeURIComponent(pr.baseRefName);
  let file;
  try {
    file = gh.json(["api", `repos/${repo}/contents/.pdz/config.json?ref=${ref}`]);
  } catch (e) {
    if (/HTTP 404|\bNot Found\b/.test(e.message)) return null;
    throw e;
  }
  if (!file || typeof file.content !== "string") return null;
  try {
    return JSON.parse(Buffer.from(file.content, "base64").toString("utf8"));
  } catch {
    throw new Error(`.pdz/config.json on ${pr.baseRefName} (${repo}) is not valid JSON`);
  }
}

// Fills evaluate()'s inputs from GitHub. A log that cannot be read is kept as {error}, so evaluate can say what to do.
export function gather({ gh, number, repo, config, settings = {}, noLogs = false, progress = () => {} }) {
  const flag = repo ? ["--repo", repo] : [];
  const pr = gh.json(["pr", "view", String(number), "--json", PR_FIELDS, ...flag]);
  const slug = repo ?? gh.text(["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"]).trim();
  const [owner, name] = slug.split("/");
  const api = `repos/${slug}`;
  const sha = pr.headRefOid;

  progress("merge-gate: checks: reading check runs");
  const compare = gh.json(["api", `${api}/compare/${pr.baseRefName}...${sha}`]);
  const headDate = gh.json(["api", `${api}/commits/${sha}`]).commit.committer.date;
  const checks = pages(gh, `${api}/commits/${sha}/check-runs?per_page=100`).flatMap((p) => p.check_runs ?? []);

  const logs = {};
  const annotations = {};
  const steps = {};
  const required = new Set((config.requiredChecks ?? []).filter((n) => n !== config.gateJob));
  const jobsByRun = new Map();
  const logRuns = checks.filter((r) => r.name !== config.gateJob && r.status === "completed" && r.app?.slug === "github-actions" && r.conclusion !== "skipped");
  progress(noLogs ? "merge-gate: CI logs: skipped (--no-logs)" : `merge-gate: CI logs: reading ${logRuns.length} job log(s)`);
  for (const run of checks) {
    if (run.name === config.gateJob || run.status !== "completed") continue;
    if (run.app?.slug === "github-actions" && run.conclusion !== "skipped" && required.has(run.name)) {
      const link = /\/actions\/runs\/(\d+)\/job\/(\d+)/.exec(run.details_url ?? "");
      if (!link) steps[run.id] = { error: "the check has no workflow run link" };
      else {
        const group = jobsByRun.get(link[1]) ?? [];
        group.push({ id: run.id, jobId: link[2] });
        jobsByRun.set(link[1], group);
      }
    }
    if (!noLogs && run.app?.slug === "github-actions" && run.conclusion !== "skipped") {
      try {
        logs[run.id] = gh.text(["api", `${api}/actions/jobs/${run.id}/logs`]);
      } catch (e) {
        logs[run.id] = { error: e.message };
      }
    }
    annotations[run.id] = pages(gh, `${api}/check-runs/${run.id}/annotations?per_page=100`);
  }
  for (const [runId, group] of jobsByRun) {
    try {
      const jobs = pages(gh, `${api}/actions/runs/${runId}/jobs?per_page=100`).flatMap((p) => p.jobs ?? []);
      const byId = new Map(jobs.map((j) => [String(j.id), j]));
      for (const check of group) {
        const job = byId.get(String(check.jobId));
        steps[check.id] = job && Array.isArray(job.steps) ? job.steps : { error: `job ${check.jobId} was not in workflow run ${runId}` };
      }
    } catch (e) {
      for (const check of group) steps[check.id] = { error: e.message };
    }
  }

  progress("merge-gate: threads: reading review threads");
  const data = gh.graphql(THREADS_QUERY, { owner, name, number: Number(number) });
  const rt = data?.repository?.pullRequest?.reviewThreads ?? {};
  const threads = rt.nodes ?? [];
  progress("merge-gate: verdicts: reading reviews and comments");
  const reviews = pages(gh, `${api}/pulls/${number}/reviews?per_page=100`);
  const comments = pages(gh, `${api}/issues/${number}/comments?per_page=100`);

  let carry;
  if (config.carryVerdictOverBaseMerge === true) {
    const trusted = [pr.author?.login, ...(config.trustedReviewers ?? []), ...(settings.trustedReviewers ?? [])].filter(Boolean);
    const botLogin = settings.reviewBot?.login ?? null;
    const items = [
      ...comments.map((c) => ({ author: c.user?.login, body: c.body ?? "", at: ms(c.created_at) })),
      ...reviews.map((r) => ({ author: r.user?.login, body: r.body ?? "", at: ms(r.submitted_at) })),
    ];
    const candidate = items
      .map((i) => ({ ...i, found: lastVerdict(i.body) }))
      .filter((i) => i.found && !same(i.author, botLogin) && trusted.some((t) => same(t, i.author)) && i.found.reviewer === "agent")
      .sort((a, b) => b.at - a.at)[0];
    if (candidate && candidate.found.sha !== String(sha).toLowerCase()) {
      const safeCompare = (range) => {
        try {
          return gh.json(["api", `${api}/compare/${range}`]);
        } catch (e) {
          return { error: e.message };
        }
      };
      const base = pr.baseRefName;
      const ahead = safeCompare(`${candidate.found.sha}...${sha}`);
      const baseToVerdict = safeCompare(`${base}...${candidate.found.sha}`);
      const parents = {};
      const verdictCommits = Array.isArray(baseToVerdict?.commits) ? baseToVerdict.commits : [];
      const judged = new Set(verdictCommits.map((c) => String(c?.sha).toLowerCase()));
      for (const commit of Array.isArray(compare?.commits) ? compare.commits : []) {
        if (judged.has(String(commit?.sha).toLowerCase())) continue;
        for (const parent of (Array.isArray(commit?.parents) ? commit.parents : []).slice(1)) {
          const p = String(parent?.sha ?? parent ?? "").toLowerCase();
          if (p && !(p in parents)) parents[p] = safeCompare(`${base}...${p}`);
        }
      }
      carry = { ahead, baseToVerdict, parents };
    }
  }

  return { pr, repo: slug, compare, headDate, checks, logs, annotations, steps, threads, threadsTruncated: !!rt.pageInfo?.hasNextPage, reviews, comments, ...(carry ? { carry } : {}) };
}

export function check({ gh, number, repo, config, settings, now = Date.now(), noLogs = false, progress = () => {} }) {
  if (!config) return evaluate({ pr: null, config: null });
  return evaluate({ ...gather({ gh, number, repo, config, settings, noLogs, progress }), config, settings, now, noLogs });
}

const sleep = (t) => new Promise((r) => setTimeout(r, t));

export async function main(argv, deps = {}) {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: { pr: { type: "string" }, repo: { type: "string" }, json: { type: "boolean" }, wait: { type: "string" }, "no-logs": { type: "boolean" } },
    }));
  } catch (e) {
    process.stderr.write(`${e.message}\n`);
    return EXIT.USAGE;
  }
  if (!/^[1-9]\d*$/.test(values.pr ?? "")) {
    process.stderr.write("Usage: merge-gate --pr <number> [--repo owner/name] [--json] [--wait <minutes>] [--no-logs]\n");
    return EXIT.USAGE;
  }
  const waitMin = values.wait === undefined ? 0 : Number(values.wait);
  if (!Number.isFinite(waitMin) || waitMin < 0) {
    process.stderr.write("--wait needs a number of minutes\n");
    return EXIT.USAGE;
  }

  const gh = deps.gh ?? makeGh();
  const nowFn = deps.now ?? Date.now;
  const nap = deps.sleep ?? sleep;
  const noLogs = !!values["no-logs"];
  const progress = deps.progress ?? ((line) => process.stderr.write(`${line}\n`));
  const config = values.repo ? fetchBaseConfig({ gh, number: values.pr, repo: values.repo }) : repoConfig(repoRoot());
  const settings = userSettings();
  const started = nowFn();

  let result;
  for (;;) {
    result = check({ gh, number: values.pr, repo: values.repo, config, settings, now: nowFn(), noLogs, progress });
    if (result.status !== "unfinished" || nowFn() - started >= waitMin * MIN) break;
    process.stderr.write(`still waiting (${result.reasons.length} open): next look in ${POLL_MS / 1000} s\n`);
    await nap(POLL_MS);
  }

  const merge = result.status === "ready" ? `gh pr merge ${values.pr} --squash --match-head-commit ${result.sha}` : undefined;
  const titles = { ready: "may be merged now", blocked: "do not merge", unfinished: "not finished yet" };
  print(
    {
      status: result.status,
      title: titles[result.status],
      lines: [...(result.sha ? [`head ${result.sha}`] : []), ...(result.carried ? [result.carried] : []), ...(merge ? [`run: ${merge}`] : []), ...(result.notes ?? [])],
      reasons: result.reasons,
      sha: result.sha,
      ...(result.carried ? { carried: result.carried } : {}),
      ...(merge ? { merge } : {}),
      ...(result.notes?.length ? { notes: result.notes } : {}),
    },
    values.json,
  );
  return { ready: EXIT.OK, blocked: EXIT.BLOCKED, unfinished: EXIT.UNFINISHED }[result.status];
}

runMain(import.meta.url, main);
