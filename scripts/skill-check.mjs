import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { EXIT, print, runMain } from "./lib/cli.mjs";
import { parseFrontMatter } from "./lib/frontmatter.mjs";
import { repoRoot } from "./lib/settings.mjs";

export const LIMITS = { bodyLines: 300, bytes: 20_000, description: 1024, name: 64, similarity: 0.6 };
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const words = (s) => new Set(s.toLowerCase().match(/[a-z]{4,}/g) ?? []);
function similarity(a, b) {
  const A = words(a);
  const B = words(b);
  const both = [...A].filter((w) => B.has(w)).length;
  return both / Math.max(1, Math.min(A.size, B.size));
}

// A catalog row without a source link cannot be told from copied or invented text.
export function indexRowsWithoutLink(text) {
  const bad = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    if (!line.trimStart().startsWith("|")) return;
    if (/^\s*\|[\s:|-]+\|\s*$/.test(line)) return;
    if (/^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? "")) return;
    // The source is the last cell; a URL in the prose column does not count.
    const cells = line.trim().replace(/^\||\|$/g, "").split("|");
    if (!/^\s*https:\/\/\S+\s*$/.test(cells.at(-1))) bad.push(i + 1);
  });
  return bad;
}

export function checkSkills(skillsDir, actions) {
  const problems = [];
  const owners = Object.fromEntries(Object.keys(actions).map((a) => [a, []]));
  const skills = [];
  for (const folder of readdirSync(skillsDir).sort()) {
    const dir = join(skillsDir, folder);
    if (!statSync(dir).isDirectory()) continue;
    const file = join(dir, "SKILL.md");
    const at = (msg) => problems.push(`${folder}: ${msg}`);
    if (!existsSync(file)) {
      at("no SKILL.md");
      continue;
    }
    const text = readFileSync(file, "utf8");
    const { data, body } = parseFrontMatter(text);
    if (!data) {
      at("no front matter");
      continue;
    }
    const { name, description = "" } = data;
    if (name !== folder) at(`name "${name}" is not the folder name`);
    if (!NAME.test(folder) || folder.length > LIMITS.name) at("folder name must be lowercase words joined by hyphens, 64 characters at most");
    if (!description || description.length > LIMITS.description) at(`description must be 1 to ${LIMITS.description} characters`);
    if (!/\bUse when\b/.test(description)) at('description must say "Use when"');
    if (!/\bNot for\b/.test(description)) at('description must say what it is "Not for"');
    if (Buffer.byteLength(text) > LIMITS.bytes) at(`SKILL.md is over ${LIMITS.bytes} bytes`);
    const lines = body.split(/\r?\n/).length;
    if (lines > LIMITS.bodyLines) at(`body has ${lines} lines, the limit is ${LIMITS.bodyLines}`);
    for (const [, target] of text.matchAll(/\]\((?!https?:|#|mailto:)([^)\s#]+)(#[^)]*)?\)/g)) {
      const full = resolve(dir, target);
      if (!existsSync(full)) at(`link to missing file ${target}`);
      else if (relative(dir, full).startsWith("..") && !relative(skillsDir, full).startsWith("..")) at(`link leaves the skill folder: ${target}`);
      else if (relative(dir, full).split(/[\\/]/).length > 2) at(`link goes deeper than one folder: ${target}`);
    }
    const index = join(dir, "references", "pattern-index.md");
    if (existsSync(index)) {
      for (const n of indexRowsWithoutLink(readFileSync(index, "utf8"))) at(`references/pattern-index.md line ${n} has no https link`);
    }
    const owns = String(data.metadata?.owns ?? "").split(/[\s,]+/).filter(Boolean);
    for (const a of owns) {
      if (!owners[a]) at(`owns unknown action "${a}"`);
      else owners[a].push(folder);
    }
    skills.push({ folder, description });
  }
  for (const [action, who] of skills.length ? Object.entries(owners) : []) {
    if (who.length === 0) problems.push(`action "${action}" has no owner`);
    if (who.length > 1) problems.push(`action "${action}" has ${who.length} owners: ${who.join(", ")}`);
  }
  for (let i = 0; i < skills.length; i++) {
    for (let j = i + 1; j < skills.length; j++) {
      const s = similarity(skills[i].description, skills[j].description);
      if (s > LIMITS.similarity) problems.push(`${skills[i].folder} and ${skills[j].folder} have descriptions that are ${Math.round(s * 100)}% the same`);
    }
  }
  return { problems, skills: skills.length, owners };
}

export async function main(argv) {
  const { values } = parseArgs({ args: argv, options: { dir: { type: "string" }, json: { type: "boolean" } } });
  const skillsDir = values.dir ? resolve(values.dir) : join(repoRoot(), "skills");
  const actions = JSON.parse(readFileSync(join(dirname(skillsDir), "skills", "actions.json"), "utf8"));
  const { problems, skills, owners } = checkSkills(skillsDir, actions);
  print(
    {
      status: problems.length ? "blocked" : "ok",
      title: problems.length ? `${problems.length} problem(s) in ${skills} skills` : `${skills} skills, every action has one owner`,
      reasons: problems,
      owners,
    },
    values.json,
  );
  return problems.length ? EXIT.BLOCKED : EXIT.OK;
}

runMain(import.meta.url, main);
