import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { EXIT, print, run, runMain } from "./lib/cli.mjs";
import { repoRoot, userSettings } from "./lib/settings.mjs";

const ALLOW = "pdz-private-ok";

export const RULES = [
  { name: "private key", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: "GitHub token", re: /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{40,}/ },
  { name: "API key", re: /\bsk-(proj-|ant-)?[A-Za-z0-9_-]{20,}|\bAKIA[0-9A-Z]{16}\b|\bxox[abps]-[A-Za-z0-9-]{10,}|\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: "Windows home folder", re: /\b[A-Za-z]:[\\/]+Users[\\/]+(?!<|\{|%|\$|Public\b|runneradmin\b)[^\\/\s"'`]+/i },
  { name: "macOS or Linux home folder", re: /(?<![\w.~-])\/(Users|home)\/(?!<|\{|\$|runner\b|user\b|you\b|me\b)[a-z][\w.-]*/ },
  { name: "drive path", re: /(?<![\w/])[D-Z]:[\\/](?![\\/])[A-Za-z]/ },
  // Starting only where the run starts finds the same addresses, and does not rescan a long joined word from every hyphen.
  { name: "email address", re: /(?<![\w.+-])(?=[.+-]*\w)[\w.+-]+@(?!(?:users\.)?noreply\.github\.com\b|example\.(?:com|org|net)\b)[\w-]+(\.[\w-]+)*\.[a-z]{2,}\b/i },
  { name: "private chat or artifact link", re: /\bclaude\.ai\/(artifact|chat|share|code)\//i },
];

const INVISIBLE = "\\p{Default_Ignorable_Code_Point}";
// A wrapped line may hyphenate a word, and a quote or a code comment repeats its mark on the next line.
const WRAP = "(?:-?[ \\t]*(?:\\r\\n|[\\r\\n\\u2028\\u2029])[ \\t]*(?:(?:>|//|#|\\*)[ \\t]*)*)";

// A private word as a pattern that still matches with invisible characters inside it and, when asked, across line breaks.
// The characters are skipped rather than deleted from the text, since deleting one can glue a word to its neighbour.
export function wordPattern(word, { wrap = false, flags = "iu" } = {}) {
  const gap = wrap ? `[${INVISIBLE}]*(?:${WRAP}[${INVISIBLE}]*)?` : `[${INVISIBLE}]*`;
  // Each repeat must start with something the run before it cannot hold, or a run of blank lines backtracks without end.
  const space = wrap ? `[\\s${INVISIBLE}]+(?:(?:>|//|#|\\*)+[\\s${INVISIBLE}]+)*(?:>|//|#|\\*)*` : `[\\s${INVISIBLE}]+`;
  const body = word
    .trim()
    .split(/\s+/)
    .map((part) => [...part].map(escape).join(gap))
    .join(space);
  return new RegExp(`(?<![\\p{L}\\p{N}_])${body}(?![\\p{L}\\p{N}_])`, flags);
}

export function scanText(text, { words = [], file = "" } = {}) {
  const found = [];
  const wanted = words.filter((w) => w?.trim());
  // Fullwidth and other compatibility forms read as the plain word. Both readings are tried, since folding can also hide one.
  const plain = wanted.map((w) => wordPattern(w.normalize("NFC")));
  const folded = wanted.map((w) => wordPattern(w.normalize("NFKC")));
  text.split(/\r?\n/).forEach((line, i) => {
    if (line.includes(ALLOW)) return;
    const add = (name, m) => m && found.push({ file, line: i + 1, rule: name, match: mask(m[0]) });
    const wide = line.normalize("NFKC");
    for (const rule of RULES) add(rule.name, line.match(rule.re) ?? (wide === line ? null : wide.match(rule.re)));
    plain.forEach((re, k) => add("private word", line.match(re) ?? (wide === line && wanted[k].normalize("NFKC") === wanted[k] ? null : wide.match(folded[k]))));
  });
  return found;
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const mask = (s) => (s.length <= 8 ? s : `${s.slice(0, 4)}…${s.slice(-2)}`);

function textOf(buf) {
  if (buf.length > 2_000_000 || buf.includes(0)) return null;
  return buf.toString("utf8");
}

// A scan that could not read something must not report "clean": every failure throws.
function git(root, args, encoding = "utf8") {
  const r = run("git", args, { cwd: root, encoding });
  if (r.code !== 0) throw new Error(`git ${args[0]} failed, nothing was checked: ${String(r.err).trim()}`);
  return r.out;
}

function filesToScan(root, mode) {
  if (mode === "staged") {
    const names = git(root, ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"]).split("\0").filter(Boolean);
    return names.map((f) => ({ file: f, read: () => git(root, ["show", `:${f}`], "buffer") }));
  }
  const names = git(root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]).split("\0").filter(Boolean);
  return names.map((f) => ({ file: f, read: () => readFileSync(join(root, f)), gone: () => !existsSync(join(root, f)) }));
}

export async function main(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      staged: { type: "boolean" },
      all: { type: "boolean" },
      history: { type: "boolean" },
      message: { type: "string" },
      json: { type: "boolean" },
    },
  });
  const words = userSettings().privateWords ?? [];
  let found = [];
  if (values.message) {
    found = scanText(readFileSync(values.message, "utf8"), { words, file: "commit message" });
  } else {
    const root = repoRoot();
    if (values.history) {
      const log = git(root, ["log", "--all", "-p", "--no-color", "--format=commit %H%n%an <%ae>%n%B"]);
      found = scanText(log, { words, file: "git history" }).filter((f) => !/noreply\.github\.com/.test(f.match));
    }
    for (const f of filesToScan(root, values.staged ? "staged" : "all")) {
      if (f.gone?.()) continue; // deleted in the work tree but still in the index: nothing on disk to leak
      const buf = f.read();
      const text = textOf(Buffer.isBuffer(buf) ? buf : Buffer.from(buf));
      if (text !== null) found.push(...scanText(text, { words, file: f.file }));
    }
  }
  print(
    {
      status: found.length ? "blocked" : "ok",
      title: found.length ? `${found.length} private item(s)` : "nothing private found",
      lines: found.map((f) => `${f.file}:${f.line}  ${f.rule}  ${f.match}`),
      found,
    },
    values.json,
  );
  if (found.length && !values.json) process.stdout.write(`  Remove them, or mark a line that is safe on purpose with "${ALLOW}".\n`);
  return found.length ? EXIT.BLOCKED : EXIT.OK;
}

runMain(import.meta.url, main);
