import { randomBytes } from "node:crypto";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { EXIT, print, runMain } from "./lib/cli.mjs";
import {
  APPROVAL_DAY_MS,
  APPROVAL_REPO,
  APPROVAL_SCOPES,
  approvalDay,
  approvalEntryProblems,
  approvalMs,
  approvalOwner,
  pdzHome,
  standingApproval,
  userSettings,
} from "./lib/settings.mjs";

const USAGE =
  "Usage: approvals add --scope <release|login> --repo <owner/name> --expires <YYYY-MM-DD> [--note <text>] | list | check --scope <release|login> --repo <owner/name>";

export function listApprovals(settings, { now = Date.now() } = {}) {
  const entries = Array.isArray(settings?.standingApprovals) ? settings.standingApprovals : [];
  const nowMs = approvalMs(now);
  const today = Math.floor(nowMs / APPROVAL_DAY_MS) * APPROVAL_DAY_MS;
  const owner = approvalOwner(settings, "ownerLogin");
  const decider = approvalOwner(settings, "decider");
  const lines = entries.map((e) => {
    if (!e || typeof e !== "object" || Array.isArray(e)) return `${JSON.stringify(e)}  invalid  must be an object`;
    const scope = Array.isArray(e.scope) ? e.scope.join(",") : String(e.scope);
    const expires = typeof e.expires === "string" ? e.expires : "";
    const problems = approvalEntryProblems(e, { owner, decider, today });
    if (!owner) problems.push("settings have no ownerLogin");
    const state = problems.length ? "invalid" : approvalDay(expires) < today ? "expired" : "live";
    const why = problems.length ? `  (${problems.join("; ")})` : "";
    return `${e.id ?? "?"}  ${scope}  ${e.repo ?? "?"}  ${expires || "?"}  ${e.note ?? ""}  ${state}${why}`;
  });
  return { status: "ok", title: `${entries.length} standing approval(s)`, lines, entries };
}

function writeSettings(settings) {
  const home = pdzHome();
  mkdirSync(home, { recursive: true });
  const file = join(home, "settings.json");
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(settings, null, 2)}\n`);
  renameSync(tmp, file);
}

function add(values, deps, now) {
  const stdin = deps.stdin ?? process.stdin;
  if (!stdin?.isTTY) {
    process.stderr.write("approvals add needs an interactive terminal: stdin is not a TTY\n");
    return EXIT.USAGE;
  }
  const { scope, repo, expires } = values;
  const note = values.note ?? "";
  if (!APPROVAL_SCOPES.includes(scope) || !APPROVAL_REPO.test(repo ?? "") || approvalDay(expires) === null) {
    process.stderr.write(`${USAGE}\n`);
    return EXIT.USAGE;
  }
  const settings = userSettings();
  const entries = Array.isArray(settings.standingApprovals) ? settings.standingApprovals : settings.standingApprovals == null ? [] : null;
  if (entries === null) {
    process.stderr.write('settings "standingApprovals" must be a list\n');
    return EXIT.BLOCKED;
  }
  let id;
  do id = `sa-${randomBytes(4).toString("hex")}`;
  while (entries.some((e) => e?.id === id));
  const approvedBy = typeof settings.ownerLogin === "string" ? settings.ownerLogin.trim() : "";
  const entry = { id, approvedBy, scope: [scope], repo, expires, note };
  const next = { ...settings, standingApprovals: [...entries, entry] };
  const verdict = standingApproval(next, { scope, repo, now });
  if (!verdict.ok) {
    print({ status: "blocked", title: "standing approval not added", reasons: verdict.reasons }, values.json);
    return EXIT.BLOCKED;
  }
  writeSettings(next);
  print({ status: "ok", title: `standing approval ${id} added for ${scope} on ${repo}`, lines: [`expires ${expires}`, ...(note ? [note] : [])], id }, values.json);
  return EXIT.OK;
}

export async function main(argv, deps = {}) {
  let values;
  let positionals;
  try {
    ({ values, positionals } = parseArgs({
      args: argv,
      options: {
        scope: { type: "string" },
        repo: { type: "string" },
        expires: { type: "string" },
        note: { type: "string" },
        json: { type: "boolean" },
      },
      allowPositionals: true,
    }));
  } catch (e) {
    process.stderr.write(`${e.message}\n${USAGE}\n`);
    return EXIT.USAGE;
  }
  const [sub, ...extra] = positionals;
  if (extra.length) {
    process.stderr.write(`${USAGE}\n`);
    return EXIT.USAGE;
  }
  const now = deps.now ?? Date.now();
  if (sub === "add") return add(values, deps, now);
  if (sub === "list") {
    const result = listApprovals(userSettings(), { now });
    print(result, values.json);
    return EXIT.OK;
  }
  if (sub === "check") {
    if (!values.scope || !values.repo) {
      process.stderr.write(`${USAGE}\n`);
      return EXIT.USAGE;
    }
    const verdict = standingApproval(userSettings(), { scope: values.scope, repo: values.repo, now });
    if (!verdict.ok) {
      print({ status: "blocked", title: "no standing approval", reasons: verdict.reasons }, values.json);
      return EXIT.BLOCKED;
    }
    print(
      {
        status: "ok",
        title: `standing approval ${verdict.id} covers ${values.scope} on ${values.repo}`,
        lines: [`approvedBy ${verdict.entry.approvedBy}`, `expires ${verdict.entry.expires}`, ...(verdict.entry.note ? [verdict.entry.note] : [])],
        id: verdict.id,
        entry: verdict.entry,
      },
      values.json,
    );
    return EXIT.OK;
  }
  process.stderr.write(`${USAGE}\n`);
  return EXIT.USAGE;
}

runMain(import.meta.url, main);
