import { readFileSync } from "node:fs";
import { EXIT, print, runMain } from "./lib/cli.mjs";
import { userSettings } from "./lib/settings.mjs";
import { scanText } from "./private-check.mjs";

const TYPES = "feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert";
const HEADER = new RegExp(`^(${TYPES})(\\([a-z0-9][a-z0-9-]*\\))?!?: \\S.{0,70}$`);
const ATTRIBUTION = /co-authored-by:.*\b(claude|anthropic|copilot|codex|chatgpt|openai)\b|generated (with|by) (claude|chatgpt|copilot|codex)|claude-session:|🤖/i;
const PLAN_IDS = /\b(phase|wave|finding|step) ?-?\d+\b/i;

export function checkMessage(text, settings = {}) {
  const lines = text.split(/\r?\n/).filter((l) => !l.startsWith("#"));
  const header = lines[0] ?? "";
  const problems = [];
  if (/^(Merge|Revert) /.test(header)) return problems;
  if (!HEADER.test(header) || header.length > 72) problems.push(`first line must be "type(scope): summary", at most 72 characters, type one of ${TYPES.replaceAll("|", ", ")}`);
  if (lines[1] && lines[1].trim()) problems.push("second line must be empty");
  if (ATTRIBUTION.test(text)) problems.push("no tool or AI attribution lines");
  if (PLAN_IDS.test(header)) problems.push("no plan, phase, wave or finding numbers in the first line: say what changed");
  const last = lines.filter((l) => l.trim()).at(-1)?.trim();
  if (settings.coAuthor && last !== `Co-authored-by: ${settings.coAuthor}`) problems.push(`the last line must be "Co-authored-by: ${settings.coAuthor}"`);
  for (const f of scanText(text, { words: settings.privateWords ?? [] })) {
    if (settings.coAuthor && f.rule === "email address" && text.split(/\r?\n/)[f.line - 1].includes(settings.coAuthor)) continue;
    problems.push(`line ${f.line}: ${f.rule} ${f.match}`);
  }
  return problems;
}

export async function main([file]) {
  if (!file) throw new Error("usage: commit-msg <message file>");
  const problems = checkMessage(readFileSync(file, "utf8"), userSettings());
  print({ status: problems.length ? "blocked" : "ok", title: "commit message", reasons: problems });
  return problems.length ? EXIT.BLOCKED : EXIT.OK;
}

runMain(import.meta.url, main);
