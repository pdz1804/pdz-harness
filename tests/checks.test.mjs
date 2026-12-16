import "./git-env.mjs";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { checkMessage } from "../scripts/commit-msg.mjs";
import { scanText } from "../scripts/private-check.mjs";
import { checkSkills, indexRowsWithoutLink } from "../scripts/skill-check.mjs";

// Secrets are assembled at run time so this file never holds one.
const fake = {
  key: ["-----BEGIN", "RSA PRIVATE KEY-----"].join(" "),
  token: `ghp_${"a1".repeat(18)}`,
  home: ["C:", "Users", "alice", "repo"].join("\\"),
  mac: `/Users/${"alice"}/code`,
  email: `alice@${"corp"}.io`,
  drive: `${"D"}:\\work\\x`,
  link: `https://claude.ai/${"artifact"}/abc`,
};

test("private-check refuses secrets, home folders, drive paths, emails and private links", () => {
  for (const [kind, value] of Object.entries(fake)) {
    assert.equal(scanText(`x ${value} y`).length > 0, true, kind);
  }
});

test("private-check accepts placeholders, CI paths and noreply addresses", () => {
  const ok = [
    "C:\\Users\\<name>\\.claude",
    "/home/runner/work",
    "123+someone@users.noreply.github.com",
    "a@example.com",
    "C:\\Program Files\\Git",
    "see https://claude.ai for details",
    "D:\\secret pdz-private-ok",
  ];
  for (const line of ok) assert.deepEqual(scanText(line), [], line);
});

test("private-check fails instead of reporting clean when git cannot list files", async () => {
  const { main } = await import("../scripts/private-check.mjs");
  const dir = mkdtempSync(join(tmpdir(), "nogit-"));
  const cwd = process.cwd();
  process.chdir(dir);
  try {
    await assert.rejects(() => main(["--all"]));
  } finally {
    process.chdir(cwd);
  }
});

test("private-check refuses the owner's private words, ignoring case", () => {
  assert.equal(scanText("Project Bluebird ships", { words: ["bluebird"] }).length, 1);
  assert.equal(scanText("nothing here", { words: ["bluebird"] }).length, 0);
  assert.equal(scanText("summary of sums", { words: ["su"] }).length, 0);
  assert.equal(scanText("gift for Su.", { words: ["su"] }).length, 1);
});

const msg = (s) => `${s}\n`;

test("commit-msg accepts a conventional message with the configured trailer", () => {
  const trailer = "Name <1+n@users.noreply.github.com>";
  assert.deepEqual(checkMessage(`feat(gate): read review threads\n\nBody.\n\nCo-authored-by: ${trailer}\n`, { coAuthor: trailer }), []);
});

test("commit-msg refuses a bad header, tool attribution, plan numbers and a missing trailer", () => {
  assert.notDeepEqual(checkMessage(msg("Added stuff")), []);
  assert.notDeepEqual(checkMessage(msg(`feat: x\n\nCo-Authored-By: Claude <bot@${"anthropic"}.com>`)), []);
  assert.notDeepEqual(checkMessage(msg("feat: finish phase 3")), []);
  assert.notDeepEqual(checkMessage(msg("feat: x"), { coAuthor: "N <1+n@users.noreply.github.com>" }), []);
  assert.notDeepEqual(checkMessage(msg("feat: x\nno blank line")), []);
  assert.notDeepEqual(checkMessage(msg(`feat: ${"a".repeat(67)}`)), [], "73 characters");
  assert.deepEqual(checkMessage(msg(`feat: ${"a".repeat(66)}`)), [], "72 characters");
  const t = "N <1+n@users.noreply.github.com>";
  assert.notDeepEqual(checkMessage(`feat: x\n\nCo-authored-by: ${t}\nmore text\n`, { coAuthor: t }), [], "trailer not last");
});

function skill(dir, name, description, owns = "", extra = "") {
  mkdirSync(join(dir, name), { recursive: true });
  writeFileSync(
    join(dir, name, "SKILL.md"),
    `---\nname: ${name}\ndescription: ${description}\nmetadata:\n  owns: ${owns}\n---\n\n# ${name}\n${extra}\n`,
  );
}

test("skill-check passes distinct skills that share out every action", () => {
  const dir = mkdtempSync(join(tmpdir(), "skills-"));
  skill(dir, "pdz-a", "Use when writing specs about products. Not for plans.", "spec");
  skill(dir, "pdz-b", "Use when merging releases into production branches. Not for reviews.", "merge");
  const { problems } = checkSkills(dir, { spec: "", merge: "" });
  assert.deepEqual(problems, []);
});

test("skill-check refuses two owners, no owner, a wrong name, a missing link and look-alike descriptions", () => {
  const dir = mkdtempSync(join(tmpdir(), "skills-"));
  skill(dir, "pdz-a", "Use when reviewing pull requests carefully today. Not for merging.", "verdict", "[x](references/missing.md)");
  skill(dir, "pdz-b", "Use when reviewing pull requests carefully again. Not for merging.", "verdict");
  mkdirSync(join(dir, "pdz-c"));
  writeFileSync(join(dir, "pdz-c", "SKILL.md"), "---\nname: other\ndescription: no trigger words\n---\n");
  const text = checkSkills(dir, { verdict: "", merge: "" }).problems.join("\n");
  for (const want of ['"verdict" has 2 owners', '"merge" has no owner', 'name "other"', "missing file", "% the same", '"Use when"', '"Not for"']) {
    assert.match(text, new RegExp(want.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), want);
  }
});

test("skill-check refuses a pattern-index row with no https link", () => {
  const dir = mkdtempSync(join(tmpdir(), "skills-"));
  skill(dir, "pdz-a", "Use when reviewing pull requests. Not for merging.", "verdict");
  mkdirSync(join(dir, "pdz-a", "references"));
  const table = (row) => `| Problem | Pattern | Source |\n|---|---|---|\n${row}\n`;
  const write = (row) => writeFileSync(join(dir, "pdz-a", "references", "pattern-index.md"), table(row));
  write("| slow call | Retry | http://example.org/retry |");
  assert.match(checkSkills(dir, { verdict: "" }).problems.join("\n"), /pattern-index\.md line 3 has no https link/);
  write("| slow call | Retry | no link at all |");
  assert.equal(checkSkills(dir, { verdict: "" }).problems.length, 1);
  write("| slow call | Retry | https://example.org/retry |");
  assert.deepEqual(checkSkills(dir, { verdict: "" }).problems, []);
  assert.deepEqual(indexRowsWithoutLink("# t\n\nplain text\n"), []);
});

test("skill-check refuses a description with no \"Not for\" clause, and nothing else", () => {
  const dir = mkdtempSync(join(tmpdir(), "skills-"));
  skill(dir, "pdz-a", "Use when reviewing pull requests carefully today.", "verdict");
  assert.deepEqual(checkSkills(dir, { verdict: "" }).problems, ['pdz-a: description must say what it is "Not for"']);
});

test("a skills folder path with a space is decoded, not left as %20", () => {
  const url = new URL("file:///C:/my%20repo/skills");
  assert.doesNotMatch(fileURLToPath(url), /%20/);
  assert.match(fileURLToPath(url), /my repo/);
});

test("pdz-setup's copy of the repo standard matches the spec", async () => {
  const { readFileSync } = await import("node:fs");
  const spec = readFileSync(new URL("../docs/specs/0002-repo-standard.md", import.meta.url), "utf8");
  const copy = readFileSync(new URL("../skills/pdz-setup/references/standard.md", import.meta.url), "utf8");
  assert.equal(copy.replace(/^<!--.*-->\r?\n/, ""), spec, "run: cp docs/specs/0002-repo-standard.md and re-add the first line");
});

test("the status workflow in this repo is the copy pdz-setup hands out", () => {
  const repo = readFileSync(new URL("../.github/workflows/clear-status.yml", import.meta.url), "utf8");
  const asset = readFileSync(new URL("../skills/pdz-setup/assets/clear-status.yml", import.meta.url), "utf8");
  assert.equal(asset, repo, "run: cp .github/workflows/clear-status.yml skills/pdz-setup/assets/");
});

test("every real skill passes skill-check", async () => {
  const { readFileSync } = await import("node:fs");
  const actions = JSON.parse(readFileSync(new URL("../skills/actions.json", import.meta.url), "utf8"));
  const { problems, skills } = checkSkills(fileURLToPath(new URL("../skills", import.meta.url)), actions);
  assert.deepEqual(problems, []);
  assert.ok(skills >= 6);
});

test("every test file clears git's hook variables before anything else", () => {
  // Without it, a test run from a git hook acts on the outer repo: it once made a real clone bare.
  const dir = join(import.meta.dirname);
  for (const name of readdirSync(dir).filter((f) => f.endsWith(".test.mjs"))) {
    const first = readFileSync(join(dir, name), "utf8").split(/\r?\n/)[0];
    assert.equal(first, 'import "./git-env.mjs";', `${name} must start with import "./git-env.mjs";`);
  }
});
