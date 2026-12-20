import "./git-env.mjs";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { evaluate, guessKind, main, parseJobs, pathFilters, unpinnedUses } from "../scripts/repo-check.mjs";

const SHA = "a".repeat(40);
const PRIVATE = () => false;

const CI = `name: ci
on:
  pull_request:
  push:
    branches: [main]
    paths: ["src/**"]
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@${SHA} # v4
      - uses: ./.github/actions/local
      - run: npm test
  gate:
    if: always()
    needs: [test]
    runs-on: ubuntu-latest
    steps:
      - run: echo ok
`;

function put(root, files) {
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
}

// A repo that satisfies every mechanical item for a small project.
function smallRepo(extra = {}) {
  const root = mkdtempSync(join(tmpdir(), "pdz-repo-check-"));
  put(root, {
    "README.md": "# Tool\n\n## What it is\nx\n\n## Install\nx\n\n## Run\nx\n\n## Test\nx\n",
    LICENSE: "MIT\n",
    "AGENTS.md": "# Rules\n",
    "CLAUDE.md": "@AGENTS.md\n",
    ".editorconfig": "root = true\n",
    ".gitattributes": "* text=auto\n",
    ".node-version": "22\n",
    "package.json": JSON.stringify({ scripts: { test: "node --test" } }),
    "src/index.mjs": "export const a = 1;\n",
    "docs/decisions/0001-x.md": "---\nstatus: accepted\ndate: 2026-12-12\n---\n# x\n",
    "docs/specs/0001-x.md": "---\nversion: 1.0\ncreated: 2026-12-12\nupdated: 2026-12-12\n---\n# x\n",
    "plans/v0.1.0/plan.md": "# plan\n",
    "docs/architecture/tests.md": "| Kind | Command | Where |\n|---|---|---|\n| Unit | `npm test` | CI |\n",
    ".github/workflows/ci.yml": CI,
    ".github/dependabot.yml": "version: 2\n",
    ".github/pull_request_template.md": "## Change\n",
    ".githooks/pre-commit": "gitleaks protect --staged\n",
    "CHANGELOG.md": "# Changes\n",
    ...extra,
  });
  return root;
}

const run = (root, kind, opts = {}) => evaluate(root, { kind, isPublic: PRIVATE, ...opts });
const find = (results, text) => results.find((r) => r.item.includes(text));
const failures = (results) => results.filter((r) => r.status === "fail").map((r) => r.item);

test("a complete small repo passes", () => {
  const root = smallRepo();
  try {
    const results = run(root, "small");
    assert.deepEqual(failures(results), []);
    assert.equal(find(results, "README").status, "pass");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("removing LICENSE fails", () => {
  const root = smallRepo();
  try {
    rmSync(join(root, "LICENSE"));
    assert.deepEqual(failures(run(root, "small")), ["LICENSE"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("kind is guessed from the files", () => {
  const small = smallRepo();
  const app = smallRepo({ "frontend/app.tsx": "export {};\n" });
  const start = smallRepo({ "package.json": JSON.stringify({ scripts: { start: "node ." } }) });
  const docs = mkdtempSync(join(tmpdir(), "pdz-repo-check-"));
  put(docs, { "README.md": "# Notes\n", "notes/a.md": "text\n" });
  try {
    assert.equal(guessKind(small).kind, "small");
    assert.equal(guessKind(app).kind, "app");
    assert.equal(guessKind(start).kind, "app");
    assert.equal(guessKind(docs).kind, "docs");
  } finally {
    for (const d of [small, app, start, docs]) rmSync(d, { recursive: true, force: true });
  }
});

test("docs and app repos leave out and add the right items", () => {
  const root = smallRepo();
  try {
    const docs = run(root, "docs");
    assert.equal(find(docs, "Test map file").status, "na");
    const app = run(root, "app");
    assert.equal(find(app, "Architecture page").status, "fail");
    put(root, { "docs/architecture/overview.md": "Parts: `src/` and `scripts/`.\n" });
    assert.equal(find(run(root, "app"), "Architecture page").status, "fail", "names a folder that is missing");
    put(root, { "docs/architecture/overview.md": "Parts: `src/`.\n" });
    assert.equal(find(run(root, "app"), "Architecture page").status, "pass");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an unpinned action fails", () => {
  const root = smallRepo({ ".github/workflows/ci.yml": CI.replace(`checkout@${SHA}`, "checkout@v4") });
  try {
    assert.deepEqual(failures(run(root, "small")), ["Actions pinned to a commit"]);
    assert.deepEqual(unpinnedUses("      - uses: ./local\n      # uses: a/b@v1\n"), []);
    assert.deepEqual(unpinnedUses("      - uses: a/b@main\n"), ["a/b@main"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a paths filter on pull_request fails but one on push does not", () => {
  const filtered = CI.replace("  pull_request:\n", "  pull_request:\n    paths-ignore: ['docs/**']\n");
  const root = smallRepo({ ".github/workflows/ci.yml": filtered });
  try {
    assert.deepEqual(failures(run(root, "small")), ["No path filter on the pull_request trigger"]);
    assert.deepEqual(pathFilters(CI), []);
    assert.equal(pathFilters(filtered).length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a gate job without always() or needs fails", () => {
  const noAlways = CI.replace("    if: always()\n", "");
  const noNeeds = CI.replace("    needs: [test]\n", "");
  const none = CI.replace("  gate:", "  done:");
  const dirs = [noAlways, noNeeds, none].map((ci) => smallRepo({ ".github/workflows/ci.yml": ci }));
  try {
    for (const d of dirs) assert.ok(failures(run(d, "small")).includes('One gate job: "if: always()" and "needs:"'));
  } finally {
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
  }
});

test("missing top-level permissions fails", () => {
  const root = smallRepo({ ".github/workflows/ci.yml": CI.replace("permissions:\n  contents: read\n", "") });
  try {
    assert.deepEqual(failures(run(root, "small")), ["Read-only token by default (top-level permissions)"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("front matter, CLAUDE.md and AGENTS.md are enforced", () => {
  const root = smallRepo({
    "docs/decisions/0002-y.md": "---\nstatus: accepted\n---\n",
    "docs/specs/0002-y.md": "# no front matter\n",
    "CLAUDE.md": "Some other text\n",
    "AGENTS.md": `${"line\n".repeat(200)}`,
  });
  try {
    assert.deepEqual(failures(run(root, "small")).sort(), ["AGENTS.md under 200 lines", "CLAUDE.md only imports AGENTS.md", "Decisions with status and date", "Specs with version, created, updated"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a test map command that no job runs fails", () => {
  const root = smallRepo({ "docs/architecture/tests.md": "| Unit | `npm test` | CI |\n| E2E | `npx playwright test` | CI |\n" });
  try {
    const r = find(run(root, "small"), "Every command on the test map");
    assert.equal(r.status, "fail");
    assert.match(r.detail, /playwright/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a judgement item shows as to review, never as passed", () => {
  const root = smallRepo();
  try {
    const r = find(run(root, "small"), "Comments say why");
    assert.equal(r.status, "review");
    assert.equal(find(run(root, "small"), "A bug fix comes with a test").status, "review");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an unlinked to-do marker fails, a linked one does not", () => {
  const marker = "TO" + "DO";
  const root = smallRepo({ "src/a.mjs": `// ${marker} fix later\n` });
  try {
    assert.equal(find(run(root, "small"), "Comments say why").status, "fail");
    put(root, { "src/a.mjs": `// ${marker} https://example.com/issues/1\n` });
    assert.equal(find(run(root, "small"), "Comments say why").status, "review");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("SECURITY.md is required for a public repo and unknown visibility is to review", () => {
  const root = smallRepo();
  try {
    assert.equal(find(run(root, "small", { isPublic: () => true }), "SECURITY.md").status, "fail");
    assert.equal(find(run(root, "small", { isPublic: () => null }), "SECURITY.md").status, "review");
    assert.equal(find(run(root, "small", { isPublic: PRIVATE }), "SECURITY.md").status, "na");
    put(root, { "SECURITY.md": "Report to security@example.com\n" });
    assert.equal(find(run(root, "small", { isPublic: () => true }), "SECURITY.md").status, "pass");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("gh failure is read through the injected runner", () => {
  const root = smallRepo();
  try {
    const seen = [];
    const broken = (cmd, args) => (seen.push([cmd, ...args]), { code: 1, out: "", err: "no gh" });
    const r = find(evaluate(root, { kind: "small", runner: broken }), "SECURITY.md");
    assert.equal(r.status, "review");
    assert.deepEqual(seen[0].slice(0, 3), ["gh", "repo", "view"]);
    const pub = () => ({ code: 0, out: '{"visibility":"PUBLIC"}', err: "" });
    assert.equal(find(evaluate(root, { kind: "small", runner: pub }), "SECURITY.md").status, "fail");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an old gh without visibility falls back to isPrivate and names the version problem when both fail", () => {
  const root = smallRepo();
  try {
    const oldGh = (isPrivate) => (cmd, args) => {
      assert.equal(cmd, "gh");
      if (args.includes("visibility")) return { code: 1, out: "", err: 'Unknown JSON field: "visibility"' };
      assert.ok(args.includes("isPrivate"));
      return { code: 0, out: JSON.stringify({ isPrivate }), err: "" };
    };
    const publicRepo = evaluate(root, { kind: "small", runner: oldGh(false) });
    assert.equal(find(publicRepo, "SECURITY.md").status, "fail");
    assert.equal(find(publicRepo, "Code scan").status, "review");
    const privateRepo = evaluate(root, { kind: "small", runner: oldGh(true) });
    assert.equal(find(privateRepo, "SECURITY.md").status, "na");
    const tooOld = evaluate(root, { kind: "small", runner: () => ({ code: 1, out: "", err: "Unknown JSON field" }) });
    const security = find(tooOld, "SECURITY.md");
    assert.equal(security.status, "review");
    assert.match(security.detail, /gh too old: cannot read repository visibility/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an unreadable README fails its item instead of crashing", () => {
  const root = smallRepo();
  try {
    const results = evaluate(root, { kind: "small", isPublic: PRIVATE, reader: () => null });
    const r = find(results, "README");
    assert.equal(r.status, "fail");
    assert.equal(r.detail, "README exists but could not be read");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("main exits 0 for a complete repo, 1 when a required item fails, 64 for a bad kind", async () => {
  const root = smallRepo();
  const out = [];
  const real = process.stdout.write;
  const privateGh = () => ({ code: 0, out: '{"visibility":"PRIVATE"}', err: "" });
  try {
    process.stdout.write = (s) => (out.push(String(s)), true);
    assert.equal(await main(["--dir", root, "--json"], { runner: privateGh }), 0);
    const json = JSON.parse(out.join(""));
    assert.equal(json.kind, "small");
    assert.equal(json.kindGuessed, true);
    rmSync(join(root, "LICENSE"));
    assert.equal(await main(["--dir", root], { runner: privateGh }), 1);
    assert.match(out.join(""), /Kind: small \(guessed/);
    assert.equal(await main(["--dir", root, "--kind", "huge"], { runner: privateGh }), 64);
  } finally {
    process.stdout.write = real;
    rmSync(root, { recursive: true, force: true });
  }
});

test("a gate that does not wait for every job fails", () => {
  const extra = CI.replace("  gate:", "  lint:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo lint\n  gate:");
  const listed = extra.replace("needs: [test]", "needs: [test, lint]");
  const block = extra.replace("needs: [test]", "needs:\n      - test\n      - lint");
  const scalar = CI.replace("needs: [test]", "needs: test");
  const dirs = [extra, listed, block, scalar].map((ci) => smallRepo({ ".github/workflows/ci.yml": ci }));
  try {
    const name = 'One gate job: "if: always()" and "needs:"';
    assert.ok(failures(run(dirs[0], "small")).includes(name), "lint is missing from needs");
    assert.ok(!failures(run(dirs[1], "small")).includes(name));
    assert.ok(!failures(run(dirs[2], "small")).includes(name), "block list");
    assert.ok(!failures(run(dirs[3], "small")).includes(name), "scalar needs");
  } finally {
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
  }
});

test("an always() on a step, not on the gate job, fails", () => {
  const stepOnly = CI.replace("    if: always()\n", "").replace("      - run: echo ok", "      - if: always()\n        run: echo ok");
  const root = smallRepo({ ".github/workflows/ci.yml": stepOnly });
  try {
    assert.ok(failures(run(root, "small")).includes('One gate job: "if: always()" and "needs:"'));
    assert.equal(parseJobs(stepOnly).gate.if, "");
    assert.deepEqual(parseJobs(CI).gate.needs, ["test"]);
    assert.deepEqual(parseJobs(CI).test.runs, ["npm test"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("inline path filters on pull_request are found", () => {
  const forms = [
    "on: { pull_request: { paths: ['src/**'] } }\n",
    "on:\n  pull_request: {paths-ignore: ['docs/**']}\n  push:\n",
    "on:\n  pull_request:\n    branches: [main]\n    paths:\n      - a\n",
    "on:\n  push:\n    paths: [a]\n  pull_request: {branches: [main]}\n",
    "on: [pull_request]\n",
  ];
  assert.deepEqual(forms.map((f) => pathFilters(f).length), [1, 1, 1, 0, 0]);
});

test("a test map command passes only when a run line starts with it", () => {
  const echo = CI.replace("run: npm test", 'run: echo "npm test"');
  const prefixed = CI.replace("run: npm test", "run: |\n          cd app && NODE_ENV=1 npm test -- --x");
  const dirs = [echo, prefixed].map((ci) => smallRepo({ ".github/workflows/ci.yml": ci }));
  try {
    assert.equal(find(run(dirs[0], "small"), "Every command on the test map").status, "fail");
    assert.equal(find(run(dirs[1], "small"), "Every command on the test map").status, "pass");
  } finally {
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
  }
});

test("a secret scan must be a real scanner, not a name or an echo", () => {
  const fake = CI.replace("  gate:", '  private-check:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo "private-check"\n  gate:');
  const real = CI.replace("  gate:", "  secrets:\n    runs-on: ubuntu-latest\n    steps:\n      - run: node scripts/pdz.mjs private-check --all\n  gate:");
  const action = CI.replace("      - run: npm test", `      - uses: gitleaks/gitleaks-action@${SHA}\n      - run: npm test`);
  const name = "Secret scan on commit and in CI";
  const make = (ci, hook) => smallRepo({ ".github/workflows/ci.yml": ci, ".githooks/pre-commit": hook });
  const dirs = [make(fake, 'echo "gitleaks"\n'), make(real, "true\n"), make(action, "true\n"), make(fake, "gitleaks protect --staged\n")];
  try {
    assert.ok(failures(run(dirs[0], "small")).includes(name), "echo only");
    assert.ok(!failures(run(dirs[1], "small")).includes(name), "private-check run");
    assert.ok(!failures(run(dirs[2], "small")).includes(name), "gitleaks action");
    assert.ok(!failures(run(dirs[3], "small")).includes(name), "gitleaks in a hook");
  } finally {
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
  }
});

const CLEARS = "A closed issue loses its status label";
const CLEAR_PATH = ".github/workflows/clear-status.yml";
const CLEAR = `name: clear-status
on:
  issues:
    types: [closed]
permissions: {}
jobs:
  clear:
    runs-on: ubuntu-latest
    steps:
      - run: |
          while IFS= read -r label; do
            gh issue edit "$NUMBER" --remove-label "$label"
          done < <(jq -r '.issue.labels[].name | select(startswith("status:"))' "$GITHUB_EVENT_PATH")
`;

test("with tracking on, a repo needs a workflow that clears status labels on close", () => {
  const root = smallRepo();
  const item = () => find(run(root, "small", { config: { tracking: true } }), CLEARS);
  try {
    assert.equal(item().status, "fail", "no such workflow");
    put(root, { [CLEAR_PATH]: CLEAR });
    assert.equal(item().status, "pass");
    put(root, { [CLEAR_PATH]: CLEAR.replace("    types: [closed]\n", "    types:\n      - closed\n") });
    assert.equal(item().status, "pass", "block list of types");
    put(root, { [CLEAR_PATH]: CLEAR.replace("  issues:\n    types: [closed]\n", "  issues:\n") });
    assert.equal(item().status, "pass", "no types filter");
    put(root, { [CLEAR_PATH]: CLEAR.replace("  issues:\n    types: [closed]\n", "  - issues\n").replace("on:\n", "on: [issues]\n").replace("  - issues\n", "") });
    assert.equal(item().status, "pass", "inline list");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a workflow that runs at the wrong time or removes nothing does not count", () => {
  const wrong = {
    "only echoes": CLEAR.replace("gh issue edit", "echo gh issue edit"),
    "removes labels that are not status labels": CLEAR.replace("status:", "triage:"),
    "names the labels but removes none": CLEAR.replace("gh issue edit", "gh issue view").replace("--remove-label", "--json"),
    "runs on pull requests": CLEAR.replace("  issues:\n", "  pull_request:\n"),
    "runs when an issue opens": CLEAR.replace("[closed]", "[opened]"),
    "closed belongs to another trigger": CLEAR.replace("[closed]", "[opened]\n  pull_request:\n    types: [closed]"),
  };
  for (const [why, text] of Object.entries(wrong)) {
    const root = smallRepo({ [CLEAR_PATH]: text });
    try {
      assert.equal(find(run(root, "small", { config: { tracking: true } }), CLEARS).status, "fail", why);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

test("with tracking off, no status workflow is asked for", () => {
  const root = smallRepo();
  try {
    for (const config of [null, { tracking: false }]) assert.equal(find(run(root, "small", { config }), CLEARS).status, "na");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});


test("the status workflow is asked for under tracker github, and under the old key alone", () => {
  const root = smallRepo();
  try {
    for (const config of [{ tracker: "github" }, { tracking: true }, { tracker: "github", tracking: true }]) assert.equal(find(run(root, "small", { config }), CLEARS).status, "fail", JSON.stringify(config));
    for (const config of [{ tracker: "files" }, { tracking: false }, {}]) assert.equal(find(run(root, "small", { config }), CLEARS).status, "na", JSON.stringify(config));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the old tracking key is a warning, and the new key alone is clean", () => {
  const root = smallRepo();
  try {
    const old = (config) => find(run(root, "small", { config }), "old tracking key is replaced");
    assert.equal(old({ tracking: true }).status, "warn");
    assert.equal(old({ tracking: false }).status, "warn");
    assert.equal(old({ tracker: "github", tracking: true }).status, "warn", "agreeing keys are allowed but still warned about");
    assert.equal(old({ tracker: "github" }).status, "na");
    assert.equal(old(null).status, "na");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a bad tracker setting stops repo-check", async () => {
  const root = smallRepo();
  try {
    for (const config of [{ tracker: "Github" }, { tracker: true }, { tracking: "true" }, { tracker: "files", tracking: true }]) {
      assert.throws(() => run(root, "small", { config }), /\.pdz\/config\.json/, JSON.stringify(config));
    }
    put(root, { ".pdz/config.json": JSON.stringify({ kind: "small", tracker: "Github" }) });
    const err = process.stderr.write.bind(process.stderr);
    let said = "";
    process.stderr.write = (s) => ((said += s), true);
    try {
      assert.equal(await main(["--dir", root, "--json"]), 64);
    } finally {
      process.stderr.write = err;
    }
    assert.match(said, /must be exactly/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
