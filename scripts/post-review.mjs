import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { EXIT, makeGh, print, runMain } from "./lib/cli.mjs";

const VERDICTS = ["ready", "must-fix", "cannot-verify"];
const REVIEWERS = ["agent", "bot"];
const SEVERITIES = ["must-fix", "should-fix", "nit"];
const SIDES = ["LEFT", "RIGHT"];
export const MAX_INLINE = 50;
const LABEL = { "must-fix": "must fix", "should-fix": "should fix", nit: "nit" };

const isPosInt = (n) => Number.isInteger(n) && n > 0;
const isText = (s) => typeof s === "string" && s.trim() !== "";

export function validateInput(input) {
  const errors = [];
  if (!input || typeof input !== "object") return ["The input must be a JSON object."];
  if (!/^[\w.-]+\/[\w.-]+$/.test(input.repo ?? "")) errors.push('"repo" must look like owner/name.');
  if (!isPosInt(input.pr)) errors.push('"pr" must be a pull request number.');
  if (!/^[0-9a-f]{40}$/i.test(input.commit ?? "")) errors.push('"commit" must be the 40-character head sha.');
  if (!VERDICTS.includes(input.verdict)) errors.push(`"verdict" must be one of ${VERDICTS.join(", ")}.`);
  if (!REVIEWERS.includes(input.reviewer)) errors.push(`"reviewer" must be one of ${REVIEWERS.join(", ")}.`);
  if (!isText(input.summary)) errors.push('"summary" must not be empty.');
  if (!Array.isArray(input.comments)) errors.push('"comments" must be a list (it may be empty).');
  else {
    input.comments.forEach((c, i) => {
      const at = `comments[${i}]`;
      if (!isText(c?.path)) errors.push(`${at}.path is missing.`);
      if (!isPosInt(c?.line)) errors.push(`${at}.line must be a positive number.`);
      if (c?.startLine !== undefined && (!isPosInt(c.startLine) || c.startLine > c.line)) {
        errors.push(`${at}.startLine must be a positive number not after line.`);
      }
      if (c?.side !== undefined && !SIDES.includes(c.side)) errors.push(`${at}.side must be LEFT or RIGHT.`);
      if (!SEVERITIES.includes(c?.severity)) errors.push(`${at}.severity must be one of ${SEVERITIES.join(", ")}.`);
      if (!isText(c?.body)) errors.push(`${at}.body must not be empty.`);
    });
  }
  return errors;
}

// Collects the new-side line numbers a comment may point at: added and context lines of every hunk.
export function parsePatch(patch = "") {
  const lines = new Set();
  let next = null;
  for (const text of patch.split(/\r?\n/)) {
    const head = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text);
    if (head) {
      next = Number(head[1]);
      continue;
    }
    if (next === null) continue;
    const c = text[0];
    if (c === "+" || c === " ") lines.add(next++);
    // "-" lines and "\ No newline" markers have no new-side number.
  }
  return lines;
}

export function changedLines(files) {
  const map = new Map();
  for (const f of files) map.set(f.filename, parsePatch(f.patch ?? ""));
  return map;
}

function onDiff(c, map) {
  if ((c.side ?? "RIGHT") !== "RIGHT") return false; // only new-side lines are indexed
  const set = map.get(c.path);
  if (!set) return false;
  // A range must be all inside the change, or GitHub refuses the whole review.
  for (let n = c.startLine ?? c.line; n <= c.line; n++) if (!set.has(n)) return false;
  return true;
}

export const countsLine = (comments) =>
  SEVERITIES.map((s) => {
    const n = comments.filter((c) => c.severity === s).length;
    return `${n} ${LABEL[s]}${s === "nit" && n !== 1 ? "s" : ""}`;
  }).join(", ");

export function buildReview(input, diff) {
  const inline = [];
  const moved = [];
  const nits = [];
  for (const c of input.comments) {
    // An open thread holds the merge gate regardless of its label, so a nit goes to the summary instead.
    if (c.severity === "nit") nits.push(c);
    else (onDiff(c, diff) ? inline : moved).push(c);
  }

  // GitHub rejects a review with too many inline comments and the whole review is lost, so the least severe overflow into the summary.
  // Array.sort is stable, so input order holds within a severity.
  const ranked = [...inline].sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity));
  const kept = new Set(ranked.slice(0, MAX_INLINE));
  const more = inline.filter((c) => !kept.has(c));
  const shown = inline.filter((c) => kept.has(c));

  const item = (c) => {
    const at = c.startLine && c.startLine < c.line ? `${c.startLine}-${c.line}` : c.line;
    // Indent every later line, or Markdown ends the list item at the body's first blank line.
    const body = c.body.trim().replace(/\n(?=.)/g, "\n  ");
    return `- **${c.severity}** \`${c.path}:${at}\`: ${body}`;
  };
  const parts = [input.summary.trim(), countsLine(input.comments)];
  if (moved.length) parts.push(`### Findings outside the changed lines\n\n${moved.map(item).join("\n")}`);
  if (nits.length) parts.push(`### Nits\n\n${nits.map(item).join("\n")}`);
  if (more.length) parts.push(`### More findings\n\n${more.map(item).join("\n")}`);
  parts.push(`<!-- pdz-verdict: ${input.verdict} sha=${input.commit} reviewer=${input.reviewer} -->`);

  const comments = shown.map((c) => {
    const side = c.side ?? "RIGHT";
    const out = { path: c.path, line: c.line, side };
    if (c.startLine && c.startLine < c.line) Object.assign(out, { start_line: c.startLine, start_side: side });
    out.body = `**${c.severity}** ${c.body.trim()}`;
    return out;
  });
  // An author cannot approve or request changes on their own pull request, so the verdict lives in the body.
  return { payload: { commit_id: input.commit, event: "COMMENT", body: parts.join("\n\n"), comments }, moved: [...moved, ...nits, ...more] };
}

// `gh api --paginate` prints one JSON array per page, back to back.
export function parsePages(text) {
  const out = [];
  let depth = 0;
  let inStr = false;
  let esc = false;
  let start = -1;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "[" || ch === "{") {
      if (depth++ === 0) start = i;
    } else if (ch === "]" || ch === "}") {
      if (--depth === 0) {
        const v = JSON.parse(text.slice(start, i + 1));
        out.push(...(Array.isArray(v) ? v : [v]));
      }
    }
  }
  return out;
}

export function postReview(input, { gh = makeGh(), dryRun = false } = {}) {
  const errors = validateInput(input);
  if (errors.length) return { status: "usage", title: "The review file is not valid.", reasons: errors };

  const head = gh.json(["pr", "view", String(input.pr), "--repo", input.repo, "--json", "headRefOid"])?.headRefOid;
  if (head !== input.commit) {
    return {
      status: "blocked",
      title: "The pull request moved on, so this review would land on an old commit.",
      reasons: [`reviewed ${input.commit}, head is now ${head}. Review the new head and post again.`],
    };
  }

  const files = parsePages(gh.text(["api", `repos/${input.repo}/pulls/${input.pr}/files`, "--paginate"]));
  const { payload, moved } = buildReview(input, changedLines(files));
  const where = `${input.repo}#${input.pr}`;
  const detail = [`${payload.comments.length} line comment(s), ${moved.length} moved into the summary`];
  if (dryRun) return { status: "ok", title: `dry run: nothing posted to ${where}`, lines: detail, payload };

  const dir = mkdtempSync(join(tmpdir(), "pdz-review-"));
  try {
    const file = join(dir, "review.json");
    writeFileSync(file, JSON.stringify(payload));
    const res = JSON.parse(gh.text(["api", `repos/${input.repo}/pulls/${input.pr}/reviews`, "--method", "POST", "--input", file]) || "{}");
    return { status: "ok", title: `review posted to ${where}`, lines: [...detail, ...(res.html_url ? [res.html_url] : [])], payload, url: res.html_url };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function main(argv) {
  const { values } = parseArgs({
    args: argv,
    options: { input: { type: "string" }, "dry-run": { type: "boolean" }, json: { type: "boolean" } },
  });
  if (!values.input) throw new Error("Usage: post-review --input review.json [--dry-run] [--json]");
  const input = JSON.parse(readFileSync(values.input, "utf8"));
  const result = postReview(input, { dryRun: values["dry-run"] });
  print(result, values.json);
  return result.status === "ok" ? EXIT.OK : result.status === "usage" ? EXIT.USAGE : EXIT.BLOCKED;
}

runMain(import.meta.url, main);
