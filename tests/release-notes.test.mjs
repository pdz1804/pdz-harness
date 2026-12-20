import "./git-env.mjs";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { makeGh } from "../scripts/lib/cli.mjs";
import { main, readReleaseNotes, renderReleaseNotes, resolveRepo, tagUrl, transformBody } from "../scripts/release-notes.mjs";

const REPO = "owner/name";
const TAG = "v1.2.3";
const BASE = `https://github.com/${REPO}/blob/${TAG}`;

async function withRoot(files, fn) {
  const dir = mkdtempSync(join(tmpdir(), "pdz-notes-"));
  try {
    mkdirSync(join(dir, "docs", "releases"), { recursive: true });
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, "docs", "releases", name), text);
    return await fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function runMain(argv, deps = {}) {
  const out = [];
  const err = [];
  const writeOut = process.stdout.write;
  const writeErr = process.stderr.write;
  process.stdout.write = (s) => {
    out.push(String(s));
    return true;
  };
  process.stderr.write = (s) => {
    err.push(String(s));
    return true;
  };
  try {
    const code = await main(argv, deps);
    return { code, out: out.join(""), err: err.join("") };
  } finally {
    process.stdout.write = writeOut;
    process.stderr.write = writeErr;
  }
}

test("front matter is stripped and the body after it stays as written", () => {
  const text = "---\nversion: 1.2.3\ndate: 2026-12-20\n---\n\n# v1.2.3\n\nReleased today.\n";
  assert.equal(renderReleaseNotes(text, { repo: REPO, tag: TAG }), "\n# v1.2.3\n\nReleased today.\n");
});

test("a body without front matter is unchanged", () => {
  const text = "# v1.2.3\n\nPlain text with no links.\n";
  assert.equal(renderReleaseNotes(text, { repo: REPO, tag: TAG }), text);
});

test("a body that starts with a horizontal rule is unchanged", () => {
  const text = "---\n\nIntro paragraph.\n\n---\n\nMore.\n";
  assert.equal(renderReleaseNotes(text, { repo: REPO, tag: TAG }), text);
});

test("a horizontal rule after a heading stays in the body", () => {
  const text = "# v1.2.3\n\n---\n\nAfter\n";
  assert.equal(renderReleaseNotes(text, { repo: REPO, tag: TAG }), text);
});

test("relative link paths become tag URLs", () => {
  const text = [
    "[readme](../../README.md)",
    "[local](./x.md)",
    "[nested](docs/x.md)",
    "[root](/CONTRIBUTING.md)",
  ].join("\n");
  assert.equal(
    renderReleaseNotes(text, { repo: REPO, tag: TAG }),
    [
      `[readme](${BASE}/README.md)`,
      `[local](${BASE}/docs/releases/x.md)`,
      `[nested](${BASE}/docs/releases/docs/x.md)`,
      `[root](${BASE}/CONTRIBUTING.md)`,
    ].join("\n"),
  );
});

test("anchors, web links and mailto links stay untouched", () => {
  const text = "[a](#section) [b](https://example.com/page) [c](mailto:someone@example.com) [d](http://example.com)";
  assert.equal(renderReleaseNotes(text, { repo: REPO, tag: TAG }), text);
});

test("query strings and anchors on relative links are kept", () => {
  assert.equal(
    renderReleaseNotes("[x](../../docs/guide.md?plain=1#install)", { repo: REPO, tag: TAG }),
    `[x](${BASE}/docs/guide.md?plain=1#install)`,
  );
});

test("inline image links become tag URLs", () => {
  assert.equal(
    renderReleaseNotes("![diagram](../assets/diagram.png)", { repo: REPO, tag: TAG }),
    `![diagram](${BASE}/docs/assets/diagram.png)`,
  );
});

test("inline links keep titles and angle brackets and rewrite their targets", () => {
  const text = '[x](../../README.md "title") [z](<../../README.md>) [v](<../../README.md> "title") [w](../../README.md "T (1)")';
  assert.equal(
    renderReleaseNotes(text, { repo: REPO, tag: TAG }),
    `[x](${BASE}/README.md "title") [z](<${BASE}/README.md>) [v](<${BASE}/README.md> "title") [w](${BASE}/README.md "T (1)")`,
  );
});

test("links inside inline code spans are untouched", () => {
  const text = "Try `[x](../../README.md)` and ``[y](../../README.md)`` and [z](../../README.md).";
  assert.equal(
    renderReleaseNotes(text, { repo: REPO, tag: TAG }),
    `Try \`[x](../../README.md)\` and \`\`[y](../../README.md)\`\` and [z](${BASE}/README.md).`,
  );
  assert.equal(
    renderReleaseNotes("[`x`](../../README.md) and ``a ` [y](../../README.md)``", { repo: REPO, tag: TAG }),
    `[\`x\`](${BASE}/README.md) and \`\`a \` [y](../../README.md)\`\``,
  );
});

test("reference definitions, including image references, become tag URLs and keep their title", () => {
  const text = [
    "[guide]: ../../docs/guide.md \"Guide\"",
    "[logo]: <../assets/logo.svg> 'Logo'",
    "[site]: https://example.com",
    "[top]: #top",
  ].join("\n");
  assert.equal(
    renderReleaseNotes(text, { repo: REPO, tag: TAG }),
    [
      `[guide]: ${BASE}/docs/guide.md "Guide"`,
      `[logo]: <${BASE}/docs/assets/logo.svg> 'Logo'`,
      "[site]: https://example.com",
      "[top]: #top",
    ].join("\n"),
  );
});

test("links inside code fences are untouched", () => {
  const text = [
    "Before [a](../../README.md)",
    "```md",
    "[inside](../../README.md)",
    "```",
    "~~~",
    "[also inside](../../README.md)",
    "~~~",
    "After [b](../../README.md)",
  ].join("\n");
  assert.equal(
    renderReleaseNotes(text, { repo: REPO, tag: TAG }),
    [
      `Before [a](${BASE}/README.md)`,
      "```md",
      "[inside](../../README.md)",
      "```",
      "~~~",
      "[also inside](../../README.md)",
      "~~~",
      `After [b](${BASE}/README.md)`,
    ].join("\n"),
  );
});

test("a relative link that climbs out of the repository is refused", () => {
  assert.throws(() => tagUrl(REPO, TAG, "../../../README.md"), /leaves the repository/);
  assert.throws(() => renderReleaseNotes("See [x](../../..).", { repo: REPO, tag: TAG }), /leaves the repository/);
  assert.throws(() => transformBody("[x](../../../outside.md)", { repo: REPO, tag: TAG }), /leaves the repository/);
});

test("a missing notes file errors clearly", async () => {
  await withRoot({}, (root) => {
    assert.throws(() => readReleaseNotes({ root, tag: TAG, repo: REPO }), /release notes file not found: docs\/releases\/v1\.2\.3\.md/);
  });
});

test("readReleaseNotes renders the notes file from the repo root", async () => {
  await withRoot({ "v1.2.3.md": "---\nversion: 1.2.3\n---\n# v1.2.3\n[home](../../README.md)\n" }, (root) => {
    assert.equal(readReleaseNotes({ root, tag: TAG, repo: REPO }), `# v1.2.3\n[home](${BASE}/README.md)\n`);
  });
});

test("the repository defaults to the git remote through gh", () => {
  const calls = [];
  const gh = makeGh((_cmd, args) => {
    calls.push(args);
    return { code: 0, out: "owner/name\n", err: "" };
  });
  assert.equal(resolveRepo(gh, undefined), "owner/name");
  assert.deepEqual(calls[0].slice(0, 2), ["repo", "view"]);
  assert.equal(resolveRepo(gh, "other/repo"), "other/repo");
  assert.throws(() => resolveRepo(gh, "not-a-repo"), /--repo must be owner\/name/);
});

test("main prints the rendered body using --repo and the repo root", async () => {
  await withRoot({ "v1.2.3.md": "---\nversion: 1.2.3\n---\n\n# v1.2.3\n\nSee [home](../../README.md).\n" }, async (root) => {
    const res = await runMain([TAG, "--repo", REPO], { root });
    assert.equal(res.code, 0);
    assert.equal(res.err, "");
    assert.equal(res.out, `\n# v1.2.3\n\nSee [home](${BASE}/README.md).\n`);
  });
});

test("main uses the remote repository when --repo is omitted", async () => {
  await withRoot({ "v1.2.3.md": "# v1.2.3\n" }, async (root) => {
    const gh = makeGh(() => ({ code: 0, out: "owner/name\n", err: "" }));
    const res = await runMain([TAG], { root, gh });
    assert.equal(res.code, 0);
    assert.equal(res.out, "# v1.2.3\n");
  });
});

test("main errors for a missing notes file and refuses an escape path", async () => {
  await withRoot({}, async (root) => {
    const missing = await runMain([TAG, "--repo", REPO], { root });
    assert.equal(missing.code, 64);
    assert.match(missing.err, /release notes file not found/);
  });
  await withRoot({ "v1.2.3.md": "See [x](../../../outside.md).\n" }, async (root) => {
    const escaped = await runMain([TAG, "--repo", REPO], { root });
    assert.equal(escaped.code, 64);
    assert.match(escaped.err, /leaves the repository/);
  });
});

test("main exits with a usage error for a bad version", async () => {
  const badVersion = await runMain(["1.2.3", "--repo", REPO], { root: tmpdir() });
  assert.equal(badVersion.code, 64);
  assert.match(badVersion.err, /Usage: release-notes vX\.Y\.Z/);
});
