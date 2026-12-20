import "./git-env.mjs";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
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

test("private-check finds a private word split by invisible characters or written in another width", () => {
  const wide = [..."Bluebird"].map((ch) => String.fromCodePoint(ch.codePointAt(0) + 0xfee0)).join("");
  const found = (text, word = "bluebird") => scanText(text, { words: [word] }).length;
  for (const text of ["Blue\u200bbird", "Blue\u00adbird", wide, "x\u200bBluebird", "Bluebird\u2122"]) assert.equal(found(text), 1, JSON.stringify(text));
  assert.equal(found("Project\u200bBluebird", "project bluebird"), 1);
  assert.equal(found("Blue bird"), 0);
  assert.equal(found(`${wide} pdz-private-ok`), 0);
  assert.equal(found(`Bluebird ${[..."pdz-private-ok"].map((ch) => String.fromCodePoint(ch.codePointAt(0) + 0xfee0)).join("")}`), 1);
});

test("private-check folds compatibility forms before applying rules and private words", () => {
  const wideEmail = [...`alice@${"corp"}.io`].map((ch) => {
    const code = ch.codePointAt(0);
    return String.fromCodePoint(code === 0x40 ? 0xff20 : code >= 0x61 && code <= 0x7a ? code + 0xfee0 : code);
  }).join("");
  assert.equal(scanText(`x ${wideEmail} y`).some((f) => f.rule === "email address"), true);
  const wideDrive = `${String.fromCodePoint(0xff24)}：\\${String.fromCodePoint(0xff53)}ecret`;
  assert.equal(scanText(wideDrive).some((f) => f.rule === "drive path"), true);
  const nfd = "cafe\u0301";
  assert.equal(scanText("CAFÉ", { words: [nfd] }).some((f) => f.rule === "private word"), true);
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
  write("| see https://example.org/x for retry | Retry | n/a |");
  assert.match(checkSkills(dir, { verdict: "" }).problems.join("\n"), /line 3 has no https link/);
  write("| slow call | Retry | https://example.org/retry |");
  assert.deepEqual(indexRowsWithoutLink("# t\n\nplain text\n"), []);
});

test("skill-check refuses a description with no \"Not for\" clause, and nothing else", () => {
  const dir = mkdtempSync(join(tmpdir(), "skills-"));
  skill(dir, "pdz-a", "Use when reviewing pull requests carefully today.", "verdict");
  assert.deepEqual(checkSkills(dir, { verdict: "" }).problems, ['pdz-a: description must say what it is "Not for"']);
});

test("the real-skills test still passes when the repo path has a space", () => {
  // Runs that test from a copy under a folder with a space; an undecoded %20 makes it throw.
  const root = join(mkdtempSync(join(tmpdir(), "with space-")), "repo");
  const here = join(import.meta.dirname, "..");
  for (const part of ["scripts", "skills", "tests", "docs/specs", ".github/workflows"]) {
    cpSync(join(here, part), join(root, part), { recursive: true });
  }
  const run = spawnSync(process.execPath, ["--test", "--test-name-pattern=every real skill passes", "tests/checks.test.mjs"], { cwd: root, encoding: "utf8", env: { ...process.env, NODE_TEST_CONTEXT: undefined } });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /pass 1\b/);
});

test("pdz-setup's copy of the repo standard matches the spec", async () => {
  const { readFileSync } = await import("node:fs");
  const spec = readFileSync(new URL("../docs/specs/0002-repo-standard.md", import.meta.url), "utf8");
  const copy = readFileSync(new URL("../skills/pdz-setup/references/standard.md", import.meta.url), "utf8");
  assert.equal(copy.replace(/^<!--.*-->\r?\n/, ""), spec, "run: cp docs/specs/0002-repo-standard.md and re-add the first line");
});

test("each status workflow matches its pdz-setup asset byte for byte", () => {
  for (const name of ["status.yml", "status-signal.yml", "clear-status.yml"]) {
    const repoPath = `.github/workflows/${name}`;
    const assetPath = `skills/pdz-setup/assets/${name}`;
    const repo = readFileSync(new URL(`../${repoPath}`, import.meta.url));
    const asset = readFileSync(new URL(`../${assetPath}`, import.meta.url));
    assert.ok(asset.equals(repo), `${assetPath} differs from ${repoPath}: run cp ${repoPath} ${assetPath}`);
  }
});

function shCommand() {
  if (process.platform !== "win32") return "sh";
  const execPath = spawnSync("git", ["--exec-path"], { encoding: "utf8" }).stdout.trim();
  for (const rel of ["../../../bin/sh.exe", "../../../usr/bin/sh.exe"]) {
    const candidate = resolve(execPath, rel);
    if (existsSync(candidate)) return candidate;
  }
  return "sh";
}

function installPrePush(dir) {
  const log = join(dir, "calls.log");
  const stub = join(dir, "stub.mjs");
  writeFileSync(stub, `import { appendFileSync } from "node:fs";\nappendFileSync(${JSON.stringify(log)}, process.argv.slice(2).map((a) => a + "\\n").join(""));\n`);
  const quoted = (p) => `"${p.replaceAll("\\", "/")}"`;
  const asset = readFileSync(new URL("../skills/pdz-setup/assets/pre-push", import.meta.url), "utf8");
  mkdirSync(join(dir, ".githooks"), { recursive: true });
  writeFileSync(join(dir, ".githooks", "pre-push"), asset.replace("<changed-file test command>", `${quoted(process.execPath)} ${quoted(stub)}`));
  return { dir, log };
}

function prePushRepo(baseBranch = "main", remote = "origin") {
  const dir = tempRepo({ "keep.txt": "one\n", "old.txt": "old\n" });
  gitIn(dir, ["add", "."]);
  gitIn(dir, ["commit", "-q", "-m", "base"]);
  const base = gitIn(dir, ["rev-parse", "HEAD"]);
  gitIn(dir, ["update-ref", `refs/remotes/${remote}/${baseBranch}`, base]);
  gitIn(dir, ["symbolic-ref", `refs/remotes/${remote}/HEAD`, `refs/remotes/${remote}/${baseBranch}`]);
  return installPrePush(dir);
}

function runPrePush({ dir }, remote = "origin") {
  return spawnSync(shCommand(), [join(dir, ".githooks", "pre-push"), remote, ""], { cwd: dir, encoding: "utf8" });
}

test("the fast pre-push hook refuses an unknown base, skips deletions and tests changed files", () => {
  const noBase = tempRepo({ "keep.txt": "one\n" });
  gitIn(noBase, ["add", "."]);
  gitIn(noBase, ["commit", "-q", "-m", "base"]);
  const noBaseHook = installPrePush(noBase);
  writeFileSync(join(noBase, "keep.txt"), "two\n");
  gitIn(noBase, ["add", "."]);
  gitIn(noBase, ["commit", "-q", "-m", "change"]);
  const refused = runPrePush(noBaseHook);
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /set-head/);
  assert.equal(existsSync(noBaseHook.log), false);

  const deleted = prePushRepo();
  gitIn(deleted.dir, ["rm", "-q", "old.txt"]);
  gitIn(deleted.dir, ["commit", "-q", "-m", "drop old"]);
  const dropped = runPrePush(deleted);
  assert.equal(dropped.status, 0, dropped.stderr);
  assert.equal(existsSync(deleted.log), false);

  const changed = prePushRepo();
  writeFileSync(join(changed.dir, "src.mjs"), "export const x = 1;\n");
  gitIn(changed.dir, ["add", "src.mjs"]);
  gitIn(changed.dir, ["commit", "-q", "-m", "add src"]);
  const ran = runPrePush(changed);
  assert.equal(ran.status, 0, ran.stderr);
  assert.equal(readFileSync(changed.log, "utf8").trim(), "src.mjs");

  const otherRemote = prePushRepo("trunk", "upstream");
  writeFileSync(join(otherRemote.dir, "keep.txt"), "two\n");
  gitIn(otherRemote.dir, ["add", "keep.txt"]);
  gitIn(otherRemote.dir, ["commit", "-q", "-m", "change keep"]);
  const ranOther = runPrePush(otherRemote, "upstream");
  assert.equal(ranOther.status, 0, ranOther.stderr);
  assert.equal(readFileSync(otherRemote.log, "utf8").trim(), "keep.txt");
});

const workflow = (name) => readFileSync(new URL(`../.github/workflows/${name}.yml`, import.meta.url), "utf8").replaceAll("\r\n", "\n");

// The shipped workflows use ordinary YAML keys and indented scalars.
const runCommands = (text) => [...text.matchAll(/^([ ]*)(?:- )?run:[ \t]*([^\n]*)((?:\n\1[ ]+[^\n]*)*)/gm)]
  .map(([, , inline, body]) => inline + body);

test("status workflows pin every action and keep expressions out of shell commands", () => {
  for (const name of ["status", "status-signal", "clear-status"]) {
    const text = workflow(name);
    for (const [, action] of text.matchAll(/^\s*(?:- )?uses:\s*(\S+)/gm)) {
      assert.match(action, /^[\w.-]+\/[\w./-]+@[a-f\d]{40}$/, action);
    }
    const commands = runCommands(text);
    assert.ok(commands.length, name);
    for (const command of commands) assert.doesNotMatch(command, /\$\{\{/);
  }
  assert.match(runCommands("      - run: |\n          first\n          second\n      - run: third")[0], /second/);
});

test("the status writer grants only its publisher write access and checks out only the default branch", () => {
  const text = workflow("status");
  assert.deepEqual(text.match(/^ *permissions:.*(?:\n {6}\w.*)*/gm), [
    "permissions: {}",
    "    permissions:\n      contents: read\n      pull-requests: read\n      issues: write",
  ]);
  assert.equal(text.match(/^ *ref:.*$/gm)?.length, 1);
  assert.match(text, /ref: \$\{\{ github\.event\.repository\.default_branch \}\}/);
  assert.equal([...text.matchAll(/uses: actions\/checkout@/g)].length, 1);
  assert.match(text, /persist-credentials: false/);
  assert.match(text, /actions\/setup-node@[a-f\d]{40}[^\n]*\n        with:\n          node-version: '22'/);
  const fetchStep = text.split("      - name: Fetch the public harness")[1].split("      - name: Publish milestone status")[0];
  assert.match(fetchStep, /vars\.PDZ_HARNESS_SHA/);
  assert.match(fetchStep, /\^\[0-9a-f\]\{40\}\$/);
  assert.match(fetchStep, /fetch --depth 1 https:\/\/github\.com\/pdz1804\/pdz-harness\.git "\$HARNESS_SHA"/);
  assert.match(fetchStep, /git -C "\$RUNNER_TEMP\/pdz-harness" checkout --detach FETCH_HEAD/);
  assert.doesNotMatch(fetchStep, /github\.token|GH_TOKEN|GITHUB_TOKEN/);
});

test("status refreshes on milestone and PR changes and restricts review signals", () => {
  const writer = workflow("status");
  const signal = workflow("status-signal");
  assert.match(writer, /milestone:\n    types: \[created, edited, closed, opened, deleted\]/);
  assert.match(writer, /pull_request_target:[^\n]*\n    types: \[[^\n]*labeled, unlabeled, milestoned, demilestoned, assigned, unassigned, review_requested, review_request_removed/);
  assert.match(writer, /issue_comment'[\s\S]*issue\.pull_request != null[\s\S]*comment\.author_association/);
  assert.match(writer, /workflow_run\.event == 'pull_request_review'[\s\S]*workflow_run\.conclusion == 'success'[\s\S]*workflow_run\.head_repository\.full_name == github\.repository/);
  assert.match(writer, /schedule:\n    - cron:/);
  assert.match(signal, /^permissions: \{\}$/m);
  assert.match(signal, /review\.author_association/);
  assert.doesNotMatch(signal, /^\s*(?:- )?uses:/m);
});

test("review signals succeed for every review and only trusted runs can trigger the publisher", () => {
  const signal = workflow("status-signal");
  const signalJob = signal.split("\njobs:\n  signal:\n")[1];
  assert.ok(signalJob);
  assert.doesNotMatch(signalJob, /^ {4}if:/m);
  assert.match(signalJob, /\n    steps:\n      - run: echo review event received\n$/);

  const runName = signal.split("\non:\n")[0];
  assert.match(runName, /^run-name: >-/m);
  assert.match(runName, /head\.repo\.full_name == github\.repository &&/);
  assert.match(runName, /review\.author_association\) \|\|\n\s*contains\(fromJSON\(vars\.PDZ_STATUS_REVIEWERS \|\| '\[\]'\), github\.event\.review\.user\.login\)\) &&\n\s*'Trusted review' \|\| 'Ignored review'/);

  const publishCondition = workflow("status").split("\n  publish:\n")[1].split("\n    permissions:")[0];
  assert.match(publishCondition, /workflow_run\.head_repository\.full_name == github\.repository &&\n\s*github\.event\.workflow_run\.display_title == 'Trusted review'\)\)/);
});

test("CI scans each shipped workflow asset without submitting the Issue Forms", () => {
  const scan = runCommands(workflow("ci")).find((command) => command.includes("uvx zizmor"));
  assert.ok(scan);
  assert.deepEqual(scan.match(/(?:\.github\/workflows|skills\/pdz-setup\/assets)(?:\/\S+)?/g), [
    ".github/workflows",
    "skills/pdz-setup/assets/clear-status.yml",
    "skills/pdz-setup/assets/status.yml",
    "skills/pdz-setup/assets/status-signal.yml",
  ]);
});

test("every real skill passes skill-check", async () => {
  const { readFileSync } = await import("node:fs");
  const actions = JSON.parse(readFileSync(new URL("../skills/actions.json", import.meta.url), "utf8"));
  const { problems, skills } = checkSkills(fileURLToPath(new URL("../skills", import.meta.url)), actions);
  assert.deepEqual(problems, []);
  assert.ok(skills >= 6);
});

test("pdz-leading reports status every 2 to 5 minutes", () => {
  const skill = readFileSync(new URL("../skills/pdz-leading/SKILL.md", import.meta.url), "utf8");
  assert.match(skill, /\bevery 2 to 5 minutes\b/);
});

test("every test file clears git's hook variables before anything else", () => {
  // Without it, a test run from a git hook acts on the outer repo: it once made a real clone bare.
  const dir = join(import.meta.dirname);
  for (const name of readdirSync(dir).filter((f) => f.endsWith(".test.mjs"))) {
    const first = readFileSync(join(dir, name), "utf8").split(/\r?\n/)[0];
    assert.equal(first, 'import "./git-env.mjs";', `${name} must start with import "./git-env.mjs";`);
  }
});

test("private-check does not take a decorator in a diff for an email address", () => {
  for (const line of ["+" + "@pytest.mark.skip", "-" + "@app.route.get", "." + "@foo.bar"]) assert.deepEqual(scanText(line), [], line);
  assert.equal(scanText(`+.x@${"corp"}.io`).length, 1);
});

test("private-check exempts only GitHub bot trailers, before masking", () => {
  const support = `support@${"github"}.com`;
  for (const line of [
    `Signed-off-by: dependabot[bot] <${support}>`,
    `Co-authored-by: dependabot[bot] <${support}>`,
    "Co-authored-by: dependabot[bot] <49699333+dependabot[bot]@users.noreply.github.com>",
  ]) assert.deepEqual(scanText(line), [], line);
  for (const line of [
    `Signed-off-by: dependabot <${support}>`,
    `Co-authored-by: dependabot[bot] <person@${"corp"}.io>`,
    `Signed-off-by: dependabot[bot] <${"bot"}@${"github"}.com>`,
    `author: dependabot[bot] <${support}>`,
    `pull request by dependabot[bot] <${support}>`,
  ]) assert.equal(scanText(line).length > 0, true, line);
  assert.equal(scanText(`Signed-off-by: bluebird[bot] <${support}>`, { words: ["bluebird"] }).length, 1);
});

function gitIn(cwd, args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}

function historyWithTrailer(trailer) {
  const dir = mkdtempSync(join(tmpdir(), "pdz-history-"));
  gitIn(dir, ["init", "-q"]);
  gitIn(dir, ["config", "user.name", "Dev"]);
  gitIn(dir, ["config", "user.email", "dev@example.com"]);
  gitIn(dir, ["config", "commit.gpgsign", "false"]);
  writeFileSync(join(dir, "file.txt"), "clean\n");
  gitIn(dir, ["add", "file.txt"]);
  gitIn(dir, ["commit", "-q", "-m", "base"]);
  writeFileSync(join(dir, "file.txt"), "changed\n");
  gitIn(dir, ["add", "file.txt"]);
  gitIn(dir, ["commit", "-q", "-m", `chore: bot trailer\n\n${trailer}`]);
  const sha = gitIn(dir, ["rev-parse", "HEAD"]);
  gitIn(dir, ["update-ref", "refs/remotes/origin/dependabot/y", sha]);
  gitIn(dir, ["reset", "-q", "--hard", "HEAD~1"]);
  return { dir, sha };
}

async function historyCheck(trailer) {
  const { dir, sha } = historyWithTrailer(trailer);
  const home = mkdtempSync(join(tmpdir(), "pdz-home-"));
  const cwd = process.cwd();
  const prevHome = process.env.PDZ_HOME;
  process.env.PDZ_HOME = home;
  process.chdir(dir);
  const write = process.stdout.write.bind(process.stdout);
  let out = "";
  process.stdout.write = (s) => ((out += s), true);
  try {
    const { main } = await import("../scripts/private-check.mjs");
    const code = await main(["--history", "--json"]);
    return { code, result: JSON.parse(out), sha };
  } finally {
    process.stdout.write = write;
    process.chdir(cwd);
    if (prevHome === undefined) delete process.env.PDZ_HOME;
    else process.env.PDZ_HOME = prevHome;
  }
}

test("private-check passes a bot trailer on a remote-tracking ref", async () => {
  const support = `support@${"github"}.com`;
  for (const trailer of [
    `Signed-off-by: dependabot[bot] <${support}>`,
    `Co-authored-by: dependabot[bot] <${support}>`,
  ]) {
    const r = await historyCheck(trailer);
    assert.equal(r.code, 0, JSON.stringify(r.result));
    assert.deepEqual(r.result.found, []);
  }
});

test("private-check blocks a support trailer without a bot name and a bot with another address", async () => {
  const support = `support@${"github"}.com`;
  for (const trailer of [
    `Signed-off-by: dependabot <${support}>`,
    `Co-authored-by: dependabot[bot] <person@${"corp"}.io>`,
    `Signed-off-by: dependabot[bot] <${"bot"}@${"github"}.com>`,
  ]) {
    const r = await historyCheck(trailer);
    assert.equal(r.code, 1, trailer);
    assert.equal(r.result.found.some((f) => f.rule === "email address"), true, trailer);
  }
});

test("private-check names the commit for a history finding", async () => {
  const support = `support@${"github"}.com`;
  const r = await historyCheck(`Signed-off-by: dependabot <${support}>`);
  assert.equal(r.code, 1);
  assert.equal(r.result.found.some((f) => f.file === `git history ${r.sha}`), true, JSON.stringify(r.result));
  assert.equal(r.result.lines.some((line) => line.includes(r.sha)), true, JSON.stringify(r.result.lines));
});

async function privateCheckIn(dir, argv) {
  const home = mkdtempSync(join(tmpdir(), "pdz-home-"));
  const cwd = process.cwd();
  const prevHome = process.env.PDZ_HOME;
  process.env.PDZ_HOME = home;
  process.chdir(dir);
  const write = process.stdout.write.bind(process.stdout);
  let out = "";
  process.stdout.write = (s) => ((out += s), true);
  try {
    const { main } = await import("../scripts/private-check.mjs");
    const code = await main(argv);
    return { code, out, result: argv.includes("--json") ? JSON.parse(out) : null };
  } finally {
    process.stdout.write = write;
    process.chdir(cwd);
    if (prevHome === undefined) delete process.env.PDZ_HOME;
    else process.env.PDZ_HOME = prevHome;
  }
}

function tempRepo(files = {}) {
  const dir = mkdtempSync(join(tmpdir(), "pdz-private-"));
  gitIn(dir, ["init", "-q"]);
  gitIn(dir, ["config", "user.name", "Dev"]);
  gitIn(dir, ["config", "user.email", "dev@example.com"]);
  gitIn(dir, ["config", "commit.gpgsign", "false"]);
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return dir;
}

const skippedByFile = (result) => Object.fromEntries(result.skipped.map((s) => [s.file, s.reason]));

test("private-check reports files over 2 MB and NUL files as skipped", async () => {
  const dir = tempRepo({
    "big.txt": "a".repeat(2_000_001),
    "bin.dat": Buffer.from([0x61, 0, 0x62]),
    "small.txt": "clean\n",
  });
  const json = await privateCheckIn(dir, ["--all", "--json"]);
  assert.equal(json.code, 0);
  assert.deepEqual(skippedByFile(json.result), { "big.txt": "too large", "bin.dat": "binary" });
  assert.deepEqual(json.result.found, []);
  assert.doesNotMatch(json.result.title, /nothing private found/);
  assert.match(json.result.title, /2 file\(s\) skipped/);
  assert.equal(json.result.lines.some((line) => line.includes("big.txt") && line.includes("skipped")), true, JSON.stringify(json.result.lines));
  const human = await privateCheckIn(dir, ["--all"]);
  assert.equal(human.code, 0);
  assert.doesNotMatch(human.out, /OK: nothing private found/);
  assert.match(human.out, /big\.txt: skipped, too large/);
  assert.match(human.out, /bin\.dat: skipped, binary/);
});

test("private-check --staged reports skipped files instead of passing silently", async () => {
  const dir = tempRepo({
    "big.txt": "a".repeat(2_000_001),
    "bin.dat": Buffer.from([0x61, 0, 0x62]),
    "small.txt": "clean\n",
  });
  gitIn(dir, ["add", "big.txt", "bin.dat", "small.txt"]);
  const json = await privateCheckIn(dir, ["--staged", "--json"]);
  assert.equal(json.code, 0);
  assert.deepEqual(skippedByFile(json.result), { "big.txt": "too large", "bin.dat": "binary" });
  assert.deepEqual(json.result.found, []);
  assert.doesNotMatch(json.result.title, /nothing private found/);
  assert.match(json.result.title, /2 file\(s\) skipped/);
  const human = await privateCheckIn(dir, ["--staged"]);
  assert.equal(human.code, 0);
  assert.doesNotMatch(human.out, /OK: nothing private found/);
  assert.match(human.out, /big\.txt: skipped, too large/);
  assert.match(human.out, /bin\.dat: skipped, binary/);
});
