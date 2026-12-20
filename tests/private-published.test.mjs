import "./git-env.mjs";
import assert from "node:assert/strict";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, test } from "node:test";

const WORD = ["blue", "bird"].join("");
const SLUG = "owner/repo";
const API = `repos/${SLUG}`;
const ROOT = mkdtempSync(join(tmpdir(), "pdz-published-test-"));
const BIN = join(ROOT, "bin");
const SHIM = join(ROOT, "shim");
mkdirSync(BIN);
mkdirSync(SHIM);

const FAKE = [
  'const fs = require("node:fs");',
  'const { spawnSync } = require("node:child_process");',
  "function main(args) {",
  '  const data = process.env.FAKE_GH_DATA ? JSON.parse(fs.readFileSync(process.env.FAKE_GH_DATA, "utf8")) : { endpoints: {} };',
  '  if (data.calls) fs.appendFileSync(data.calls, JSON.stringify(args) + "\\n");',
  '  if (args[0] === "repo" && args[1] === "clone") {',
  '    const r = spawnSync("git", ["clone", "--quiet", "--mirror", data.bare, args[3]], { encoding: "utf8" });',
  '    if (r.status !== 0) { process.stderr.write(r.stderr || String(r.error)); process.exit(r.status || 1); }',
  "    process.exit(0);",
  "  }",
  '  if (args[0] === "repo" && args[1] === "view") { process.stdout.write((data.slug || "owner/repo") + "\\n"); process.exit(0); }',
  '  if (args[0] !== "api") { process.stderr.write("fake gh: unexpected " + JSON.stringify(args) + "\\n"); process.exit(2); }',
  "  const endpoint = args[args.length - 1];",
  "  const endpoints = data.endpoints || {};",
  "  const fallback = /^repos\\/[^/]+\\/[^/]+$/.test(endpoint) ? {} : [];",
  "  const value = Object.prototype.hasOwnProperty.call(endpoints, endpoint) ? endpoints[endpoint] : fallback;",
  '  const special = value && typeof value === "object" && !Array.isArray(value) && ("pages" in value || "fail" in value || "raw" in value);',
  "  if (special) {",
  '    if (typeof value.raw === "string") process.stdout.write(value.raw);',
  '    for (const page of value.pages || []) process.stdout.write(JSON.stringify(page) + "\\n");',
  '    if (value.fail) { process.stderr.write(value.fail + "\\n"); process.exit(1); }',
  "    process.exit(0);",
  "  }",
  '  process.stdout.write(JSON.stringify(value) + "\\n");',
  "  process.exit(0);",
  "}",
  "module.exports = main;",
  "if (require.main === module) main(process.argv.slice(2));",
].join("\n");

const FAKE_CJS = join(SHIM, "fake.cjs");
writeFileSync(FAKE_CJS, `${FAKE}\n`);

function shellQuote(s) {
  return `'${s.replaceAll("'", "'\\''")}'`;
}

if (process.platform === "win32") {
  copyFileSync(process.execPath, join(BIN, "gh.exe"));
} else {
  writeFileSync(join(BIN, "gh"), `#!/bin/sh\nexec ${shellQuote(process.execPath)} ${shellQuote(FAKE_CJS)} "$@"\n`);
  chmodSync(join(BIN, "gh"), 0o755);
}

const shimFor = (name) => `require(${JSON.stringify(FAKE_CJS)})([${JSON.stringify(name)}, ...process.argv.slice(2)]);\n`;

function installShims(dir) {
  if (process.platform !== "win32") return;
  writeFileSync(join(dir, "api"), shimFor("api"));
  writeFileSync(join(dir, "repo"), shimFor("repo"));
}

installShims(SHIM);

function gitIn(cwd, args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}

function makeBare(messages = []) {
  const dir = mkdtempSync(join(ROOT, "bare-"));
  const work = join(dir, "work");
  mkdirSync(work);
  gitIn(work, ["init", "-q"]);
  gitIn(work, ["config", "user.name", "Dev"]);
  gitIn(work, ["config", "user.email", "dev@example.com"]);
  gitIn(work, ["config", "commit.gpgsign", "false"]);
  writeFileSync(join(work, "file.txt"), "base\n");
  gitIn(work, ["add", "file.txt"]);
  gitIn(work, ["commit", "-q", "-m", "chore: base"]);
  const shas = [];
  for (const [i, msg] of messages.entries()) {
    writeFileSync(join(work, "file.txt"), `change ${i}\n`);
    gitIn(work, ["add", "file.txt"]);
    gitIn(work, ["commit", "-q", "-m", msg]);
    shas.push(gitIn(work, ["rev-parse", "HEAD"]));
  }
  const bare = join(dir, "bare.git");
  gitIn(dir, ["clone", "-q", "--bare", work, bare]);
  return { bare, shas };
}

const CLEAN = makeBare();

after(() => rmSync(ROOT, { recursive: true, force: true }));

function endpoints(over = {}) {
  return {
    [API]: { description: "A clean repository" },
    [`${API}/issues?state=all&per_page=100`]: [],
    [`${API}/issues/comments?per_page=100`]: [],
    [`${API}/pulls/comments?per_page=100`]: [],
    [`${API}/releases?per_page=100`]: [],
    ...over,
  };
}

async function withFake({ data = {}, words = [WORD], env = {}, cwd = SHIM, recordCalls = false }, fn) {
  const base = mkdtempSync(join(ROOT, "run-"));
  const home = join(base, "home");
  mkdirSync(home);
  writeFileSync(join(home, "settings.json"), JSON.stringify({ privateWords: words }));
  const calls = recordCalls ? join(base, "calls.log") : undefined;
  const dataFile = join(base, "data.json");
  writeFileSync(dataFile, JSON.stringify({ slug: SLUG, bare: CLEAN.bare, ...data, ...(calls ? { calls } : {}) }));
  const saved = { PATH: process.env.PATH, PDZ_HOME: process.env.PDZ_HOME, CI: process.env.CI, GITHUB_ACTIONS: process.env.GITHUB_ACTIONS, FAKE_GH_DATA: process.env.FAKE_GH_DATA, cwd: process.cwd() };
  const setOrDelete = (k, v) => {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  };
  process.env.PATH = `${BIN}${delimiter}${saved.PATH ?? ""}`;
  process.env.PDZ_HOME = home;
  process.env.FAKE_GH_DATA = dataFile;
  delete process.env.CI;
  delete process.env.GITHUB_ACTIONS;
  for (const [k, v] of Object.entries(env)) setOrDelete(k, v);
  installShims(cwd);
  process.chdir(cwd);
  const write = process.stdout.write.bind(process.stdout);
  let out = "";
  process.stdout.write = (s) => ((out += s), true);
  try {
    const code = await fn();
    const recorded = calls && existsSync(calls) ? readFileSync(calls, "utf8").trim().split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l)) : [];
    return { code, out, calls: recorded };
  } finally {
    process.stdout.write = write;
    process.chdir(saved.cwd);
    setOrDelete("PATH", saved.PATH);
    setOrDelete("PDZ_HOME", saved.PDZ_HOME);
    setOrDelete("CI", saved.CI);
    setOrDelete("GITHUB_ACTIONS", saved.GITHUB_ACTIONS);
    setOrDelete("FAKE_GH_DATA", saved.FAKE_GH_DATA);
  }
}

async function runPublished(data, { json = true, args, ...opts } = {}) {
  const { main } = await import("../scripts/private-check.mjs");
  const argv = args ?? ["--published", "--repo", SLUG, ...(json ? ["--json"] : [])];
  const r = await withFake({ data, ...opts }, () => main(argv));
  return { ...r, result: json && r.out.trim() ? JSON.parse(r.out) : null };
}

const blockedIn = (r, file) => {
  assert.equal(r.code, 1, JSON.stringify(r.result));
  assert.equal(r.result.found.some((f) => f.rule === "private word" && f.file === file), true, JSON.stringify(r.result));
  assert.equal(r.out.includes(WORD), false);
};

test("private-check --published blocks a private word in a repository description", async () => {
  const r = await runPublished({
    endpoints: endpoints({
      [API]: { description: `a repository about ${WORD}` },
    }),
  });
  blockedIn(r, "repository description");
});

test("private-check --published blocks a private word in an issue across pages", async () => {
  const r = await runPublished({
    endpoints: endpoints({
      [`${API}/issues?state=all&per_page=100`]: {
        pages: [
          [{ number: 1, title: "clean", body: "nothing here" }],
          [{ number: 2, title: "later", body: `see ${WORD} now` }],
        ],
      },
    }),
  });
  blockedIn(r, "issue #2");
});

test("private-check --published blocks a private word in a pull request title or body", async () => {
  const inTitle = await runPublished({
    endpoints: endpoints({
      [`${API}/issues?state=all&per_page=100`]: [{ number: 4, title: `a pull request about ${WORD}`, body: "clean", pull_request: {} }],
    }),
  });
  blockedIn(inTitle, "pull request #4");
  const inBody = await runPublished({
    endpoints: endpoints({
      [`${API}/issues?state=all&per_page=100`]: [{ number: 5, title: "A pull request", body: `the body mentions ${WORD}`, pull_request: {} }],
    }),
  });
  blockedIn(inBody, "pull request #5");
});

test("private-check --published blocks a private word in an issue comment", async () => {
  const r = await runPublished({
    endpoints: endpoints({
      [`${API}/issues/comments?per_page=100`]: [{ id: 7, body: `a comment about ${WORD}` }],
    }),
  });
  blockedIn(r, "issue comment 7");
});

test("private-check --published blocks a private word in a pull request review", async () => {
  const r = await runPublished({
    endpoints: endpoints({
      [`${API}/issues?state=all&per_page=100`]: [{ number: 3, title: "A pull request", body: "clean", pull_request: {} }],
      [`${API}/pulls/3/reviews?per_page=100`]: [{ id: 9, body: `review mentions ${WORD}` }],
    }),
  });
  blockedIn(r, "pull request #3 review 9");
});

test("private-check --published blocks a private word in a review comment", async () => {
  const r = await runPublished({
    endpoints: endpoints({
      [`${API}/pulls/comments?per_page=100`]: [{ id: 11, body: `inline note about ${WORD}` }],
    }),
  });
  blockedIn(r, "review comment 11");
});

test("private-check --published blocks a private word in a release body", async () => {
  const r = await runPublished({
    endpoints: endpoints({
      [`${API}/releases?per_page=100`]: [{ id: 5, tag_name: "v1.0.0", name: "Release", body: `notes mention ${WORD}` }],
    }),
  });
  blockedIn(r, "release 5");
});

test("private-check --published blocks a private word in a release tag and labels it by id", async () => {
  const tag = `v1-${WORD}`;
  const r = await runPublished({
    endpoints: endpoints({
      [`${API}/releases?per_page=100`]: [{ id: 6, tag_name: tag, name: "Release", body: "clean notes" }],
    }),
  });
  blockedIn(r, "release 6");
  assert.equal(r.result.lines.some((line) => line.includes(tag)), false, JSON.stringify(r.result.lines));
});

test("private-check --published blocks a private word in an old commit", async () => {
  const old = makeBare([`chore: notes mention ${WORD}`, "chore: a later clean commit"]);
  const r = await runPublished({ bare: old.bare, endpoints: endpoints() });
  blockedIn(r, `git history ${old.shas[0]}`);
  assert.equal(r.result.lines.some((line) => line.includes(old.shas[0])), true, JSON.stringify(r.result.lines));
});

test("private-check --published passes clean published data and reads every page", async () => {
  const r = await runPublished(
    {
      endpoints: endpoints({
        [`${API}/issues?state=all&per_page=100`]: {
          pages: [
            [{ number: 1, title: "Issue", body: "clean text" }],
            [{ number: 2, title: "Pull request", body: "also clean", pull_request: {} }],
          ],
        },
        [`${API}/issues/comments?per_page=100`]: [{ id: 4, body: "looks fine" }],
        [`${API}/pulls/2/reviews?per_page=100`]: [{ id: 6, body: "approved" }],
        [`${API}/pulls/comments?per_page=100`]: [{ id: 8, body: "nit" }],
        [`${API}/releases?per_page=100`]: [{ id: 10, tag_name: "v1.0.0", name: "Release", body: "notes" }],
      }),
    },
    { recordCalls: true },
  );
  assert.equal(r.code, 0, JSON.stringify(r.result));
  assert.equal(r.result.status, "ok");
  assert.deepEqual(r.result.found, []);
  const apiCalls = r.calls.filter((args) => args[0] === "api");
  assert.ok(apiCalls.length > 0);
  for (const args of apiCalls) assert.equal(args.includes("--paginate"), true, JSON.stringify(args));
  const clone = r.calls.find((args) => args[0] === "repo" && args[1] === "clone");
  assert.ok(clone, JSON.stringify(r.calls));
  assert.equal(existsSync(dirname(clone[3])), false, "the temporary mirror directory must be removed");
});

test("private-check --published rejects a failed clone", async () => {
  await assert.rejects(
    () => runPublished({ bare: join(ROOT, "missing-repo.git"), endpoints: endpoints() }),
    /gh repo clone .* failed/i,
  );
});

test("private-check --published treats a failed or partial page as an error, never clean", async () => {
  await assert.rejects(
    () =>
      runPublished({
        endpoints: endpoints({
          [`${API}/issues?state=all&per_page=100`]: { pages: [[{ number: 1, body: "clean" }]], fail: "HTTP 502" },
        }),
      }),
    /failed|502/i,
  );
  await assert.rejects(
    () =>
      runPublished({
        endpoints: endpoints({
          [`${API}/releases?per_page=100`]: { raw: '[{"id":1' },
        }),
      }),
    /half way|JSON/i,
  );
  await assert.rejects(
    () =>
      runPublished({
        endpoints: endpoints({
          [`${API}/issues?state=all&per_page=100`]: { pages: [{ message: "not a list" }] },
        }),
      }),
    /not a list/i,
  );
  await assert.rejects(
    () =>
      runPublished({
        endpoints: endpoints({
          [`${API}/issues?state=all&per_page=100`]: { raw: "" },
        }),
      }),
    /no JSON/i,
  );
  await assert.rejects(
    () =>
      runPublished({
        endpoints: endpoints({
          [`${API}/issues?state=all&per_page=100`]: { raw: "not json at all\n" },
        }),
      }),
    /no JSON/i,
  );
});

test("private-check --published refuses to run in CI", async () => {
  for (const key of ["CI", "GITHUB_ACTIONS"]) {
    await assert.rejects(
      () => runPublished({ endpoints: endpoints() }, { env: { [key]: "true" } }),
      new RegExp(key),
    );
  }
});

test("private-check --published masks private words in its output", async () => {
  const data = {
    endpoints: endpoints({
      [`${API}/issues?state=all&per_page=100`]: [{ number: 1, title: "x", body: `the ${WORD} appears` }],
    }),
  };
  const json = await runPublished(data);
  assert.equal(json.code, 1);
  assert.equal(json.out.includes(WORD), false);
  assert.equal(json.result.found[0].match, `${WORD.slice(0, 1)}…`);
  const plain = await runPublished(data, { json: false });
  assert.equal(plain.code, 1);
  assert.equal(plain.out.includes(WORD), false);
  assert.match(plain.out, /…/);
});

test("private-check --published reads private words from the owner's settings, never a repo file", async () => {
  const repo = join(ROOT, "repo-config");
  mkdirSync(join(repo, ".pdz"), { recursive: true });
  writeFileSync(join(repo, ".pdz", "config.json"), JSON.stringify({ privateWords: [WORD] }));
  const data = {
    endpoints: endpoints({
      [`${API}/issues?state=all&per_page=100`]: [{ number: 1, body: `mentions ${WORD}` }],
    }),
  };
  const ignored = await runPublished(data, { words: [], cwd: repo });
  assert.equal(ignored.code, 0, JSON.stringify(ignored.result));
  assert.equal(ignored.result.status, "ok");
  writeFileSync(join(repo, ".pdz", "config.json"), JSON.stringify({ privateWords: [] }));
  const used = await runPublished(data, { words: [WORD], cwd: repo });
  assert.equal(used.code, 1, JSON.stringify(used.result));
  assert.equal(used.result.found.some((f) => f.rule === "private word"), true);
});
