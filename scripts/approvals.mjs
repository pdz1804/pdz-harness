import { randomBytes } from "node:crypto";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { EXIT, print, runMain } from "./lib/cli.mjs";
import { APPROVAL_SCOPES, pdzHome, standingApproval, userSettings } from "./lib/settings.mjs";

const REPO = /^[\w.-]+\/[\w.-]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

const USAGE =
  "Usage: approvals add --scope <release|login> --repo <owner/name> --expires <YYYY-MM-DD> [--note <text>] | list | check --scope <release|login> --repo <owner/name>";

const dayMs = (value) => {
  if (typeof value !== "string" || !DATE.test(value)) return null;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== value ? null : ms;
};

export function listApprovals(settings, { now = Date.now() } = {}) {
  const entries = Array.isArray(settings?.standingApprovals) ? settings.standingApprovals : [];
  const nowMs = now instanceof Date ? now.getTime() : typeof now === "string" ? Date.parse(now) : now;
  const today = Math.floor(nowMs / DAY_MS) * DAY_MS;
  const lines = entries.map((e) => {
    if (!e || typeof e !== "object") return JSON.stringify(e);
    const scope = Array.isArray(e.scope) ? e.scope.join(",") : String(e.scope);
    const expires = typeof e.expires === "string" ? e.expires : "";
    const day = dayMs(expires);
    const state = day === null ? "invalid" : day < today ? "expired" : "live";
    return `${e.id ?? "?"}  ${scope}  ${e.repo ?? "?"}  ${expires || "?"}  ${e.note ?? ""}  ${state}`;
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
  if (!APPROVAL_SCOPES.includes(scope) || !REPO.test(repo ?? "") || dayMs(expires) === null) {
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
  const [sub] = positionals;
  const now = deps.now ?? Date.now();
  if (sub === "add") return add(values, deps, now);
  if (sub === "list") {
    const result = listApprovals(userSettings(), { now });
    print(result, values.json);
    return EXIT.OK;
  }
  if (sub === "check") {
    if (positionals.length !== 1 || !values.scope || !values.repo) {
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
