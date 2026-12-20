import "./git-env.mjs";
import assert from "node:assert/strict";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { hashDir, install, main, status, uninstall } from "../scripts/install.mjs";

function setup() {
  const base = mkdtempSync(join(tmpdir(), "pdz-install-"));
  const repo = join(base, "repo");
  for (const name of ["pdz-a", "pdz-b"]) {
    mkdirSync(join(repo, "skills", name, "references"), { recursive: true });
    writeFileSync(join(repo, "skills", name, "SKILL.md"), `---\nname: ${name}\n---\nbody\n`);
    writeFileSync(join(repo, "skills", name, "references", "more.md"), "more\n");
  }
  writeFileSync(join(repo, "skills", "actions.json"), "{}");
  writeFileSync(join(repo, "package.json"), JSON.stringify({ version: "1.2.3" }));
  const home = join(base, "home");
  const opts = { repo, home, claudeDir: join(base, "claude"), codexDir: join(base, "codex"), copy: false, dryRun: false };
  const prev = process.env.PDZ_HOME;
  process.env.PDZ_HOME = home;
  const done = () => {
    if (prev === undefined) delete process.env.PDZ_HOME;
    else process.env.PDZ_HOME = prev;
    rmSync(base, { recursive: true, force: true });
  };
  return { base, repo, home, opts, done };
}

const samePlace = (a, b) => realpathSync.native(a).toLowerCase() === realpathSync.native(b).toLowerCase();
// A junction goes with rmdir, a symlink with unlink; neither touches the folder behind it.
const dropLink = (p) => {
  try {
    rmdirSync(p);
  } catch {
    unlinkSync(p);
  }
};
const manifest = (home) => JSON.parse(readFileSync(join(home, "installed.json"), "utf8"));

test("install creates links, the harness link and the manifest", () => {
  const s = setup();
  try {
    const { code } = install(s.opts);
    assert.equal(code, 0);
    for (const dir of [s.opts.claudeDir, s.opts.codexDir]) {
      for (const skill of ["pdz-a", "pdz-b"]) {
        assert.ok(lstatSync(join(dir, skill)).isSymbolicLink());
        assert.ok(samePlace(join(dir, skill), join(s.repo, "skills", skill)));
        assert.ok(existsSync(join(dir, skill, "SKILL.md")));
      }
    }
    assert.ok(samePlace(join(s.home, "harness"), s.repo));
    const m = manifest(s.home);
    assert.equal(m.version, "1.2.3");
    assert.equal(m.source, s.repo);
    assert.equal(m.items.length, 5);
    assert.ok(m.items.every((i) => i.kind === "link"));
  } finally {
    s.done();
  }
});

test("a second install upgrades cleanly", () => {
  const s = setup();
  try {
    install(s.opts);
    const again = install(s.opts);
    assert.equal(again.code, 0);
    assert.equal(manifest(s.home).items.length, 5);
    assert.ok(samePlace(join(s.opts.claudeDir, "pdz-a"), join(s.repo, "skills", "pdz-a")));
  } finally {
    s.done();
  }
});

test("a folder we did not install is refused and nothing changes", () => {
  const s = setup();
  try {
    mkdirSync(join(s.opts.codexDir, "pdz-b"), { recursive: true });
    writeFileSync(join(s.opts.codexDir, "pdz-b", "mine.txt"), "keep");
    const { code, result } = install(s.opts);
    assert.equal(code, 1);
    assert.match(result.reasons.join("\n"), /pdz-b/);
    assert.ok(!existsSync(join(s.opts.claudeDir, "pdz-a")), "nothing else was created");
    assert.ok(!existsSync(join(s.home, "installed.json")));
    assert.ok(!existsSync(join(s.home, "harness")));
    assert.equal(readFileSync(join(s.opts.codexDir, "pdz-b", "mine.txt"), "utf8"), "keep");
  } finally {
    s.done();
  }
});

test("uninstall removes the links and keeps the source files", () => {
  const s = setup();
  try {
    install(s.opts);
    const { code } = uninstall(s.opts);
    assert.equal(code, 0);
    for (const dir of [s.opts.claudeDir, s.opts.codexDir]) {
      for (const skill of ["pdz-a", "pdz-b"]) assert.ok(!existsSync(join(dir, skill)));
    }
    assert.ok(!existsSync(join(s.home, "harness")));
    assert.ok(!existsSync(join(s.home, "installed.json")));
    assert.ok(existsSync(join(s.repo, "skills", "pdz-a", "SKILL.md")));
    assert.ok(existsSync(join(s.repo, "skills", "pdz-b", "references", "more.md")));
    assert.ok(existsSync(join(s.repo, "package.json")));
    assert.ok(existsSync(join(s.home, "settings.json")), "settings stay");
  } finally {
    s.done();
  }
});

test("uninstall leaves a folder that replaced a link", () => {
  const s = setup();
  try {
    install(s.opts);
    dropLink(join(s.opts.claudeDir, "pdz-a"));
    mkdirSync(join(s.opts.claudeDir, "pdz-a"));
    writeFileSync(join(s.opts.claudeDir, "pdz-a", "mine.txt"), "keep");
    const { code } = uninstall(s.opts);
    assert.equal(code, 1);
    assert.equal(readFileSync(join(s.opts.claudeDir, "pdz-a", "mine.txt"), "utf8"), "keep");
    assert.ok(existsSync(join(s.repo, "skills", "pdz-a", "SKILL.md")));
    assert.ok(existsSync(join(s.home, "installed.json")), "manifest keeps what is left");
  } finally {
    s.done();
  }
});

test("copy mode copies, and a copy changed by hand is refused on upgrade and uninstall", () => {
  const s = setup();
  try {
    const copy = { ...s.opts, copy: true };
    assert.equal(install(copy).code, 0);
    const dest = join(s.opts.claudeDir, "pdz-a");
    assert.ok(!lstatSync(dest).isSymbolicLink());
    assert.equal(hashDir(dest), hashDir(join(s.repo, "skills", "pdz-a")));
    assert.equal(install(copy).code, 0, "an unchanged copy upgrades");

    writeFileSync(join(dest, "SKILL.md"), "edited by hand\n");
    const refused = install(copy);
    assert.equal(refused.code, 1);
    assert.match(refused.result.reasons.join("\n"), /changed by hand/);
    assert.equal(readFileSync(join(dest, "SKILL.md"), "utf8"), "edited by hand\n");
    assert.equal(uninstall(s.opts).code, 1);
    assert.ok(existsSync(dest));
  } finally {
    s.done();
  }
});

test("settings template is written once and never overwritten", () => {
  const s = setup();
  try {
    install(s.opts);
    const file = join(s.home, "settings.json");
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), {
      coAuthor: "",
      footer: "",
      privateWords: [],
      reviewBot: { trigger: "", login: "" },
      decider: "",
      worktreeRoot: "",
    });
    writeFileSync(file, '{"coAuthor":"mine"}');
    install(s.opts);
    assert.equal(readFileSync(file, "utf8"), '{"coAuthor":"mine"}');
  } finally {
    s.done();
  }
});

test("dry run changes nothing", () => {
  const s = setup();
  try {
    const { code, result } = install({ ...s.opts, dryRun: true });
    assert.equal(code, 0);
    assert.ok(result.lines.length >= 5);
    assert.ok(!existsSync(s.home));
    assert.ok(!existsSync(s.opts.claudeDir));
  } finally {
    s.done();
  }
});

test("status lists items and skills that are not ours", () => {
  const s = setup();
  try {
    assert.equal(status(s.opts).result.title, "not installed");
    install(s.opts);
    mkdirSync(join(s.opts.codexDir, "pdz-x"));
    const ok = status(s.opts);
    assert.equal(ok.code, 0);
    assert.match(ok.result.lines.join("\n"), /not ours: .*pdz-x/);
    dropLink(join(s.opts.claudeDir, "pdz-a"));
    const broken = status(s.opts);
    assert.equal(broken.code, 1);
    assert.match(broken.result.lines.join("\n"), /missing/);
  } finally {
    s.done();
  }
});

test("main works end to end and rejects --uninstall with --status", async () => {
  const s = setup();
  const real = process.stdout.write;
  try {
    process.stdout.write = () => true;
    const args = ["--source", s.repo, "--claude-dir", s.opts.claudeDir, "--codex-dir", s.opts.codexDir, "--json"];
    assert.equal(await main(args), 0);
    assert.ok(existsSync(join(s.opts.codexDir, "pdz-a", "SKILL.md")));
    assert.equal(await main([...args, "--status"]), 0);
    assert.equal(await main([...args, "--uninstall"]), 0);
    assert.ok(!existsSync(join(s.opts.codexDir, "pdz-a")));
    await assert.rejects(main([...args, "--uninstall", "--status"]), /not both/);
  } finally {
    process.stdout.write = real;
    s.done();
  }
});

test("uninstall in dry-run mode lists removals and changes nothing", () => {
  const s = setup();
  try {
    install(s.opts);
    const { code, result } = uninstall({ ...s.opts, dryRun: true });
    assert.equal(code, 0);
    assert.ok(result.lines.every((l) => l.startsWith("would remove")));
    assert.equal(result.lines.length, 5);
    for (const dir of [s.opts.claudeDir, s.opts.codexDir]) {
      for (const skill of ["pdz-a", "pdz-b"]) assert.ok(existsSync(join(dir, skill, "SKILL.md")));
    }
    assert.ok(existsSync(join(s.home, "harness")));
    assert.ok(existsSync(join(s.home, "installed.json")));
  } finally {
    s.done();
  }
});

test("main --uninstall --dry-run keeps the links", async () => {
  const s = setup();
  const real = process.stdout.write;
  try {
    process.stdout.write = () => true;
    const args = ["--source", s.repo, "--claude-dir", s.opts.claudeDir, "--codex-dir", s.opts.codexDir];
    await main(args);
    assert.equal(await main([...args, "--uninstall", "--dry-run"]), 0);
    assert.ok(existsSync(join(s.opts.claudeDir, "pdz-a", "SKILL.md")));
  } finally {
    process.stdout.write = real;
    s.done();
  }
});

test("agents are installed for Claude Code and, as TOML, for Codex, and removed again", () => {
  const s = setup();
  try {
    mkdirSync(join(s.repo, "agents"));
    writeFileSync(join(s.repo, "agents", "pdz-x.md"), '---\nname: pdz-x\ndescription: Does "x"\n---\n\nUse C:\\\\tmp and """quotes""".\n');
    const opts = { ...s.opts, claudeAgentsDir: join(s.base, "ca"), codexAgentsDir: join(s.base, "xa") };
    assert.equal(install(opts).code, 0);
    assert.equal(install(opts).code, 0, "a second run replaces what it made");
    const toml = readFileSync(join(s.base, "xa", "pdz-x.toml"), "utf8");
    assert.match(toml, /^name = "pdz-x"\ndescription = "Does \\"x\\""\ndeveloper_instructions = """\n/);
    assert.ok(!toml.slice(toml.indexOf('"""') + 3, -4).includes('"""'), "the body cannot end the string early");
    writeFileSync(join(s.base, "ca", "pdz-x.md"), "mine now");
    assert.equal(uninstall({ home: s.home }).code, 1);
    assert.equal(readFileSync(join(s.base, "ca", "pdz-x.md"), "utf8"), "mine now");
    assert.ok(!existsSync(join(s.base, "xa", "pdz-x.toml")));
  } finally {
    s.done();
  }
});

test("run from an npx cache, the files are copied to the pdz home, and a refused run copies nothing", () => {
  const s = setup();
  try {
    const cached = join(s.base, "_npx", "pkg");
    cpSync(s.repo, cached, { recursive: true });
    const taken = join(s.opts.claudeDir, "pdz-a");
    mkdirSync(taken, { recursive: true });
    assert.equal(install({ ...s.opts, repo: cached }).code, 1);
    assert.ok(!existsSync(join(s.home, "source")));
    rmSync(taken, { recursive: true });
    assert.equal(install({ ...s.opts, repo: cached }).code, 0);
    rmSync(join(s.base, "_npx"), { recursive: true });
    assert.ok(existsSync(join(s.opts.claudeDir, "pdz-b", "SKILL.md")), "the skills outlive the cache");
    assert.equal(uninstall({ home: s.home }).code, 0);
    assert.ok(!existsSync(join(s.home, "source")));
  } finally {
    s.done();
  }
});

test("an upgrade removes a skill and agents the repo no longer ships", () => {
  const s = setup();
  try {
    mkdirSync(join(s.repo, "agents"));
    writeFileSync(join(s.repo, "agents", "pdz-x.md"), "---\nname: pdz-x\ndescription: x\n---\nbody\n");
    const opts = { ...s.opts, claudeAgentsDir: join(s.base, "ca"), codexAgentsDir: join(s.base, "xa") };
    assert.equal(install(opts).code, 0);
    rmSync(join(s.repo, "skills", "pdz-b"), { recursive: true, force: true });
    rmSync(join(s.repo, "agents", "pdz-x.md"));
    const upgraded = install(opts);
    assert.equal(upgraded.code, 0);
    const out = upgraded.result.lines.join("\n");
    assert.match(out, /remove .*pdz-b/);
    assert.match(out, /remove .*pdz-x/);
    for (const dir of [opts.claudeDir, opts.codexDir]) assert.ok(!existsSync(join(dir, "pdz-b")));
    assert.ok(!existsSync(join(opts.claudeAgentsDir, "pdz-x.md")));
    assert.ok(!existsSync(join(opts.codexAgentsDir, "pdz-x.toml")));
    const m = manifest(s.home);
    assert.equal(m.items.length, 3);
    assert.ok(!m.items.some((i) => /pdz-b|pdz-x/.test(i.path)));
    const st = status(opts);
    assert.equal(st.code, 0);
    assert.ok(!/pdz-b|pdz-x/.test(st.result.lines.join("\n")));
  } finally {
    s.done();
  }
});

test("an upgrade in copy mode removes what the repo dropped", () => {
  const s = setup();
  try {
    mkdirSync(join(s.repo, "agents"));
    writeFileSync(join(s.repo, "agents", "pdz-x.md"), "---\nname: pdz-x\ndescription: x\n---\nbody\n");
    const opts = { ...s.opts, copy: true, claudeAgentsDir: join(s.base, "ca"), codexAgentsDir: join(s.base, "xa") };
    assert.equal(install(opts).code, 0);
    rmSync(join(s.repo, "skills", "pdz-b"), { recursive: true, force: true });
    rmSync(join(s.repo, "agents", "pdz-x.md"));
    assert.equal(install(opts).code, 0);
    for (const dir of [opts.claudeDir, opts.codexDir]) assert.ok(!existsSync(join(dir, "pdz-b")));
    assert.ok(!existsSync(join(opts.claudeAgentsDir, "pdz-x.md")));
    assert.ok(!existsSync(join(opts.codexAgentsDir, "pdz-x.toml")));
    assert.ok(!manifest(s.home).items.some((i) => /pdz-b|pdz-x/.test(i.path)));
    const st = status(opts);
    assert.equal(st.code, 0);
    assert.ok(!/pdz-b|pdz-x/.test(st.result.lines.join("\n")));
  } finally {
    s.done();
  }
});

test("a changed directory flag keeps installed items the repo still ships", () => {
  const s = setup();
  try {
    mkdirSync(join(s.repo, "agents"));
    writeFileSync(join(s.repo, "agents", "pdz-x.md"), "---\nname: pdz-x\ndescription: x\n---\nbody\n");
    const opts = { ...s.opts, claudeAgentsDir: join(s.base, "ca"), codexAgentsDir: join(s.base, "xa") };
    assert.equal(install(opts).code, 0);
    const moved = { ...opts, claudeDir: join(s.base, "claude2"), claudeAgentsDir: undefined };
    const second = install(moved);
    assert.equal(second.code, 0);
    assert.ok(!second.result.lines.some((l) => l.startsWith("remove")), second.result.lines.join("\n"));
    for (const dir of [opts.claudeDir, opts.codexDir]) {
      for (const skill of ["pdz-a", "pdz-b"]) assert.ok(existsSync(join(dir, skill, "SKILL.md")));
    }
    assert.ok(existsSync(join(opts.claudeAgentsDir, "pdz-x.md")));
    assert.ok(existsSync(join(opts.codexAgentsDir, "pdz-x.toml")));
    assert.ok(existsSync(join(moved.claudeDir, "pdz-a", "SKILL.md")), "the new folder gets its links");
    const kept = manifest(s.home).items.map((i) => i.path);
    for (const dir of [opts.claudeDir, opts.codexDir]) {
      for (const skill of ["pdz-a", "pdz-b"]) assert.ok(kept.includes(join(dir, skill)));
    }
    assert.ok(kept.includes(join(opts.claudeAgentsDir, "pdz-x.md")));
    assert.ok(kept.includes(join(opts.codexAgentsDir, "pdz-x.toml")));
  } finally {
    s.done();
  }
});

test("a dropped item changed by hand is refused and stays on disk", () => {
  const s = setup();
  try {
    const opts = { ...s.opts, copy: true };
    assert.equal(install(opts).code, 0);
    const dest = join(opts.claudeDir, "pdz-b");
    writeFileSync(join(dest, "SKILL.md"), "edited by hand\n");
    rmSync(join(s.repo, "skills", "pdz-b"), { recursive: true, force: true });
    const refused = install(opts);
    assert.equal(refused.code, 1);
    assert.match(refused.result.reasons.join("\n"), /changed by hand/);
    assert.equal(readFileSync(join(dest, "SKILL.md"), "utf8"), "edited by hand\n");
    assert.ok(manifest(s.home).items.some((i) => i.path === dest));
  } finally {
    s.done();
  }
});

test("a dropped link replaced by a folder is refused and wanted items stay untouched", () => {
  const s = setup();
  try {
    assert.equal(install(s.opts).code, 0);
    const before = readFileSync(join(s.home, "installed.json"), "utf8");
    const dest = join(s.opts.claudeDir, "pdz-b");
    dropLink(dest);
    mkdirSync(dest);
    writeFileSync(join(dest, "mine.txt"), "keep");
    rmSync(join(s.repo, "skills", "pdz-b"), { recursive: true, force: true });
    const refused = install(s.opts);
    assert.equal(refused.code, 1);
    assert.match(refused.result.reasons.join("\n"), /pdz-b.*now a folder/);
    assert.equal(readFileSync(join(dest, "mine.txt"), "utf8"), "keep");
    for (const dir of [s.opts.claudeDir, s.opts.codexDir]) {
      assert.ok(samePlace(join(dir, "pdz-a"), join(s.repo, "skills", "pdz-a")));
    }
    assert.ok(lstatSync(join(s.opts.codexDir, "pdz-b")).isSymbolicLink(), "the other dropped link stays while blocked");
    assert.equal(readFileSync(join(s.home, "installed.json"), "utf8"), before);
  } finally {
    s.done();
  }
});

test("a dropped agent file changed by hand is refused and wanted items stay untouched", () => {
  const s = setup();
  try {
    mkdirSync(join(s.repo, "agents"));
    writeFileSync(join(s.repo, "agents", "pdz-x.md"), "---\nname: pdz-x\ndescription: x\n---\nbody\n");
    const opts = { ...s.opts, claudeAgentsDir: join(s.base, "ca"), codexAgentsDir: join(s.base, "xa") };
    assert.equal(install(opts).code, 0);
    const before = readFileSync(join(s.home, "installed.json"), "utf8");
    const file = join(opts.claudeAgentsDir, "pdz-x.md");
    writeFileSync(file, "edited by hand\n");
    rmSync(join(s.repo, "agents", "pdz-x.md"));
    const refused = install(opts);
    assert.equal(refused.code, 1);
    assert.match(refused.result.reasons.join("\n"), /changed by hand/);
    assert.equal(readFileSync(file, "utf8"), "edited by hand\n");
    assert.ok(existsSync(join(opts.codexAgentsDir, "pdz-x.toml")), "the untouched agent copy stays while blocked");
    for (const dir of [opts.claudeDir, opts.codexDir]) {
      for (const skill of ["pdz-a", "pdz-b"]) {
        assert.ok(samePlace(join(dir, skill), join(s.repo, "skills", skill)));
      }
    }
    assert.equal(readFileSync(join(s.home, "installed.json"), "utf8"), before);
  } finally {
    s.done();
  }
});

test("a dry-run upgrade with a dropped item lists the removal and changes nothing", () => {
  const s = setup();
  try {
    assert.equal(install(s.opts).code, 0);
    const file = join(s.home, "installed.json");
    const before = readFileSync(file, "utf8");
    rmSync(join(s.repo, "skills", "pdz-b"), { recursive: true, force: true });
    const { code, result } = install({ ...s.opts, dryRun: true });
    assert.equal(code, 0);
    const out = result.lines.join("\n");
    assert.match(out, /^remove link .*pdz-b$/m);
    assert.equal(result.lines.filter((l) => l.startsWith("remove")).length, 2);
    for (const dir of [s.opts.claudeDir, s.opts.codexDir]) assert.ok(lstatSync(join(dir, "pdz-b")).isSymbolicLink());
    for (const dir of [s.opts.claudeDir, s.opts.codexDir]) {
      assert.ok(samePlace(join(dir, "pdz-a"), join(s.repo, "skills", "pdz-a")));
    }
    assert.equal(readFileSync(file, "utf8"), before);
  } finally {
    s.done();
  }
});

test("a source folder pdz did not make is neither overwritten nor removed", () => {
  const s = setup();
  try {
    const mine = join(s.home, "source", "notes.txt");
    mkdirSync(join(s.home, "source"), { recursive: true });
    writeFileSync(mine, "keep");
    const cached = join(s.base, "_npx", "pkg");
    cpSync(s.repo, cached, { recursive: true });
    assert.equal(install({ ...s.opts, repo: cached }).code, 1);
    assert.equal(install(s.opts).code, 0);
    assert.equal(uninstall({ home: s.home }).code, 0);
    assert.equal(readFileSync(mine, "utf8"), "keep");
  } finally {
    s.done();
  }
});
