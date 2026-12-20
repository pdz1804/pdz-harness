import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { run } from "./cli.mjs";

// Personal values (co-author line, footer, private words, review bot) live here, never in a repo.
export const pdzHome = () => process.env.PDZ_HOME || join(homedir(), ".pdz");

function readJson(file, fallback) {
  if (!existsSync(file)) return fallback;
  return JSON.parse(readFileSync(file, "utf8"));
}

export const userSettings = () => readJson(join(pdzHome(), "settings.json"), {});

export function repoRoot(cwd = process.cwd()) {
  const r = run("git", ["rev-parse", "--show-toplevel"], { cwd });
  if (r.code !== 0) throw new Error(`not inside a git repo: ${cwd}`);
  return r.out.trim();
}

export const repoConfig = (root) => readJson(join(root, ".pdz", "config.json"), null);

const MODES = ["files", "github"];

// A typo here would silently turn off the merge gate, so every odd value throws instead of picking a mode.
// Only a missing config, or one with neither key, means files.
export function trackerOf(config) {
  const has = (k) => config != null && Object.hasOwn(config, k);
  let fromNew;
  let fromOld;
  if (has("tracker")) {
    if (!MODES.includes(config.tracker)) throw new Error(`.pdz/config.json: "tracker" must be exactly "files" or "github", not ${JSON.stringify(config.tracker)}`);
    fromNew = config.tracker;
  }
  if (has("tracking")) {
    if (typeof config.tracking !== "boolean") throw new Error(`.pdz/config.json: "tracking" must be true or false, not ${JSON.stringify(config.tracking)}; use "tracker" instead`);
    fromOld = config.tracking ? "github" : "files";
  }
  if (fromNew && fromOld && fromNew !== fromOld) throw new Error(`.pdz/config.json: "tracker" is "${fromNew}" but "tracking" is ${config.tracking}: remove the old "tracking" key`);
  return fromNew ?? fromOld ?? "files";
}

export const APPROVAL_SCOPES = ["release", "login"];
export const APPROVAL_REPO = /^[\w.-]+\/[\w.-]+$/;
export const APPROVAL_DAY_MS = 86_400_000;
const APPROVAL_KEYS = ["id", "approvedBy", "scope", "repo", "expires", "note"];
const APPROVAL_DATE = /^\d{4}-\d{2}-\d{2}$/;
const APPROVAL_MAX_DAYS = 90;
// An agent must never approve itself, even if the owner login was set to an agent-like name by mistake.
const AGENT_LOGIN = /(^|[^a-z0-9])(agent|worker|bot|claude|codex|copilot)([^a-z0-9]|$)|\[bot\]$/i;

export function approvalDay(value) {
  if (typeof value !== "string" || !APPROVAL_DATE.test(value)) return null;
  const ms = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== value) return null;
  return ms;
}

export function approvalMs(now) {
  if (now === undefined) return Date.now();
  if (now instanceof Date) return now.getTime();
  return typeof now === "string" ? Date.parse(now) : now;
}

export const approvalOwner = (settings, key) => (typeof settings?.[key] === "string" ? settings[key].trim().toLowerCase() : "");

// Returns every reason an entry is refused; empty means check trusts the shape of the entry.
export function approvalEntryProblems(entry, { owner = "", decider = "", today }) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return ["must be an object"];
  const bad = [];
  for (const k of Object.keys(entry)) if (!APPROVAL_KEYS.includes(k)) bad.push(`unexpected key "${k}"`);
  for (const k of APPROVAL_KEYS) if (!Object.hasOwn(entry, k)) bad.push(`missing key "${k}"`);
  if (typeof entry.id !== "string" || !entry.id.trim()) bad.push("id must be a non-empty string");
  if (!Array.isArray(entry.scope) || entry.scope.length === 0) bad.push("scope must be a non-empty list");
  else if (entry.scope.some((v) => !APPROVAL_SCOPES.includes(v))) bad.push(`scope must list only ${APPROVAL_SCOPES.join(" or ")}, not ${JSON.stringify(entry.scope)}`);
  if (typeof entry.repo !== "string" || !APPROVAL_REPO.test(entry.repo)) bad.push(`repo must look like owner/name, not ${JSON.stringify(entry.repo)}`);
  const expires = approvalDay(entry.expires);
  if (expires === null) bad.push(`expires must be a YYYY-MM-DD date, not ${JSON.stringify(entry.expires)}`);
  else if (expires > today + APPROVAL_MAX_DAYS * APPROVAL_DAY_MS) bad.push(`expires ${entry.expires} is more than ${APPROVAL_MAX_DAYS} days from now`);
  const by = typeof entry.approvedBy === "string" ? entry.approvedBy.trim().toLowerCase() : "";
  if (owner && by !== owner) bad.push(`approvedBy ${JSON.stringify(entry.approvedBy)} is not the settings ownerLogin`);
  if (by && decider && by === decider) bad.push("approvedBy is the decider");
  if (by && AGENT_LOGIN.test(by)) bad.push("approvedBy is an agent or worker login");
  if (typeof entry.note !== "string") bad.push("note must be a string");
  return bad;
}

// A standing approval relaxes a stop rule, so every odd entry refuses instead of being skipped or guessed.
export function standingApproval(settings, { scope, repo, now = Date.now() } = {}) {
  const reasons = [];
  const s = settings && typeof settings === "object" && !Array.isArray(settings) ? settings : {};
  if (!APPROVAL_SCOPES.includes(scope)) reasons.push(`requested scope must be one of ${APPROVAL_SCOPES.join(", ")}, not ${JSON.stringify(scope)}`);
  if (typeof repo !== "string" || !APPROVAL_REPO.test(repo)) reasons.push(`repo must look like owner/name, not ${JSON.stringify(repo)}`);
  let entries = [];
  if (s.standingApprovals !== undefined) {
    if (Array.isArray(s.standingApprovals)) entries = s.standingApprovals;
    else reasons.push('settings "standingApprovals" must be a list');
  }
  const nowMs = approvalMs(now);
  if (!Number.isFinite(nowMs)) reasons.push(`now is not a date: ${JSON.stringify(now)}`);
  if (reasons.length) return { ok: false, reasons };

  const today = Math.floor(nowMs / APPROVAL_DAY_MS) * APPROVAL_DAY_MS;
  const owner = approvalOwner(s, "ownerLogin");
  const decider = approvalOwner(s, "decider");
  if (!owner) reasons.push("settings have no ownerLogin, so no approval can be checked against the owner");
  const candidates = [];
  const expired = [];
  for (const [i, entry] of entries.entries()) {
    const label = entry && typeof entry === "object" && typeof entry.id === "string" && entry.id.trim() ? `approval "${entry.id}"` : `standingApprovals[${i}]`;
    const bad = approvalEntryProblems(entry, { owner, decider, today });
    if (bad.length) {
      reasons.push(bad.length === 1 && bad[0] === "must be an object" ? `${label} must be an object` : `${label}: ${bad.join("; ")}`);
      continue;
    }
    const expires = approvalDay(entry.expires);
    if (entry.scope.includes(scope) && entry.repo.toLowerCase() === repo.toLowerCase()) {
      if (expires < today) expired.push(entry);
      else candidates.push(entry);
    }
  }
  if (reasons.length) return { ok: false, reasons };
  if (candidates.length) {
    const best = candidates.reduce((a, b) => (approvalDay(b.expires) > approvalDay(a.expires) ? b : a));
    return { ok: true, id: best.id, entry: best, reasons: [] };
  }
  if (expired.length) return { ok: false, reasons: expired.map((e) => `approval "${e.id}" expired on ${e.expires}`) };
  return { ok: false, reasons: [`no standing approval covers scope "${scope}" for ${repo}`] };
}
