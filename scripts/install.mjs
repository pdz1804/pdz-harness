import { createHash } from "node:crypto";
import {
  cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync,
  rmdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { EXIT, print, runMain } from "./lib/cli.mjs";
import { parseFrontMatter } from "./lib/frontmatter.mjs";
import { pdzHome } from "./lib/settings.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WIN = process.platform === "win32";

export const SETTINGS_TEMPLATE = {
  coAuthor: "",
  footer: "",
  privateWords: [],
  reviewBot: { trigger: "", login: "" },
  decider: "",
  worktreeRoot: "",
};

const tryLstat = (p) => {
  try {
    return lstatSync(p);
  } catch {
    return null;
  }
};
const isLink = (p) => !!tryLstat(p)?.isSymbolicLink();
const real = (p) => {
  try {
    const r = realpathSync.native(p);
    return WIN ? r.toLowerCase() : r;
  } catch {
    return null;
  }
};
const samePlace = (a, b) => real(a) !== null && real(a) === real(b);

export function skillsOf(repo) {
  const dir = join(repo, "skills");
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && e.name.startsWith("pdz-"))
    .map((e) => e.name)
    .sort();
}

// Hash covers names and bytes, so a hand edit or an added file is noticed.
export function hashDir(dir) {
  const h = createHash("sha256");
  const walk = (rel) => {
    for (const e of readdirSync(join(dir, rel), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const child = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(child);
      else h.update(`${child}\0`).update(readFileSync(join(dir, child)));
    }
  };
  walk("");
  return h.digest("hex");
}

const sha = (data) => createHash("sha256").update(data).digest("hex");

// Codex reads agents as TOML; the Markdown file stays the one source.
export function codexAgent(markdown) {
  const { data, body } = parseFrontMatter(markdown);
  const block = body.trim().replace(/\\/g, "\\\\").replace(/"""/g, '""\\"');
  return `name = ${JSON.stringify(data.name)}\ndescription = ${JSON.stringify(data.description)}\ndeveloper_instructions = """\n${block}\n"""\n`;
}

export function agentsOf(repo) {
  const dir = join(repo, "agents");
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.startsWith("pdz-") && f.endsWith(".md")).sort() : [];
}

// npx runs us from a cache that may vanish, so the files are copied somewhere that stays.
export const fromCache = (repo) => /[\\/](_npx|node_modules)[\\/]/.test(repo);
const VENDORED = ["package.json", "skills", "scripts", "agents", "LICENSE"];
const OURS = ".pdz-copy";
export function vendor(repo, home) {
  const to = join(home, "source");
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  writeFileSync(join(to, OURS), "made by the pdz installer; safe to delete\n");
  for (const name of VENDORED) if (existsSync(join(repo, name))) cpSync(join(repo, name), join(to, name), { recursive: true });
  return to;
}

const makeLink = (target, path) => symlinkSync(target, path, WIN ? "junction" : "dir");

// Removes the link itself and never the folder behind it.
function removeLink(path) {
  if (!isLink(path)) throw new Error(`${path} is not a link; refusing to remove it`);
  if (WIN) {
    try {
      rmdirSync(path);
      return;
    } catch {
      /* a file symlink: fall through */
    }
  }
  unlinkSync(path);
}

const manifestFile = (home) => join(home, "installed.json");
function readManifest(home) {
  try {
    return JSON.parse(readFileSync(manifestFile(home), "utf8"));
  } catch {
    return null;
  }
}
const writeManifest = (home, m) => writeFileSync(manifestFile(home), `${JSON.stringify(m, null, 2)}\n`);

// Why an item may not be touched, or null when it is ours and unchanged.
function whyNotOurs(item) {
  const st = tryLstat(item.path);
  if (!st) return null;
  if (item.kind === "link") return st.isSymbolicLink() ? null : `${item.path} was a link we made but is now a folder; move it away first`;
  if (item.kind === "file") return !st.isFile() || sha(readFileSync(item.path)) !== item.hash ? `${item.path} was changed by hand; copy your changes out or remove it, then run install again` : null;
  if (st.isSymbolicLink() || !st.isDirectory()) return `${item.path} was a copy we made but was replaced; move it away first`;
  return hashDir(item.path) === item.hash ? null : `${item.path} was changed by hand; copy your changes out or remove it, then run install again`;
}

function wanted({ repo, claudeDir, codexDir, claudeAgentsDir, codexAgentsDir, copy, home }) {
  const items = [{ path: join(home, "harness"), kind: "link", target: repo }];
  for (const skill of skillsOf(repo)) {
    for (const dir of [claudeDir, codexDir]) items.push({ path: join(dir, skill), kind: copy ? "copy" : "link", target: join(repo, "skills", skill) });
  }
  for (const file of agentsOf(repo)) {
    const text = readFileSync(join(repo, "agents", file), "utf8");
    if (claudeAgentsDir) items.push({ path: join(claudeAgentsDir, file), kind: "file", target: join(repo, "agents", file), content: text });
    if (codexAgentsDir) items.push({ path: join(codexAgentsDir, file.replace(/\.md$/, ".toml")), kind: "file", target: join(repo, "agents", file), content: codexAgent(text) });
  }
  return items;
}

// CLI flags decide what to install now; only a source the repo stopped shipping may be removed.
function sourceGone(repo, manifest, item) {
  if (typeof manifest.source !== "string" || typeof item.target !== "string") return false;
  const rel = relative(manifest.source, item.target);
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return false;
  return !existsSync(join(repo, rel));
}

export function planInstall(opts) {
  const manifest = readManifest(opts.home);
  const owned = new Map((manifest?.items ?? []).map((i) => [i.path, i]));
  const actions = [];
  const refusals = [];
  const wants = wanted(opts);
  const wantPaths = new Set(wants.map((w) => w.path));
  for (const want of wants) {
    const exists = tryLstat(want.path);
    if (!exists) {
      actions.push({ op: "create", ...want });
      continue;
    }
    const mine = owned.get(want.path);
    if (!mine) refusals.push(`${want.path} already exists and was not installed by pdz; move it or remove it`);
    else {
      const why = whyNotOurs(mine);
      if (why) refusals.push(why);
      else actions.push({ op: "replace", old: mine, ...want });
    }
  }
  for (const item of manifest?.items ?? []) {
    if (wantPaths.has(item.path) || !sourceGone(opts.repo, manifest, item)) continue;
    const why = whyNotOurs(item);
    if (why) refusals.push(why);
    else actions.push({ op: "remove", kind: item.kind, path: item.path, old: item });
  }
  return { actions, refusals, manifest };
}

function place(a) {
  mkdirSync(dirname(a.path), { recursive: true });
  if (a.kind === "link") {
    makeLink(a.target, a.path);
    return { path: a.path, kind: "link", target: a.target };
  }
  if (a.kind === "file") {
    writeFileSync(a.path, a.content);
    return { path: a.path, kind: "file", target: a.target, hash: sha(a.content) };
  }
  cpSync(a.target, a.path, { recursive: true });
  return { path: a.path, kind: "copy", target: a.target, hash: hashDir(a.path) };
}

function drop(item) {
  if (item.kind === "link") removeLink(item.path);
  else rmSync(item.path, { recursive: true, force: true });
}

export function install(given) {
  // Refusals depend only on what is already there, so they are settled before anything is copied.
  const first = planInstall(given).refusals;
  const source = join(given.home, "source");
  if (fromCache(given.repo) && tryLstat(source) && !existsSync(join(source, OURS))) first.push(`${source} already exists and was not made by pdz; move it or remove it`);
  if (first.length) return { code: EXIT.BLOCKED, result: { status: "blocked", title: "nothing was changed", reasons: first } };
  const opts = !given.dryRun && fromCache(given.repo) ? { ...given, repo: vendor(given.repo, given.home) } : given;
  const { actions, manifest } = planInstall(opts);
  const lines = actions.map((a) => (a.op === "remove" ? `remove ${a.kind} ${a.path}` : `${a.op} ${a.kind} ${a.path} -> ${a.target}`));
  if (opts.dryRun) return { code: EXIT.OK, result: { status: "ok", title: "dry run, nothing was changed", lines } };

  mkdirSync(opts.home, { recursive: true });
  const placed = new Map((manifest?.items ?? []).map((i) => [i.path, i]));
  for (const a of actions) {
    if (a.op === "remove") {
      if (tryLstat(a.path)) drop(a.old);
      placed.delete(a.path);
      continue;
    }
    if (a.op === "replace") drop(a.old);
    placed.set(a.path, place(a));
  }
  const version = JSON.parse(readFileSync(join(opts.repo, "package.json"), "utf8")).version;
  writeManifest(opts.home, { version, source: opts.repo, items: [...placed.values()] });

  const settings = join(opts.home, "settings.json");
  if (!existsSync(settings)) {
    writeFileSync(settings, `${JSON.stringify(SETTINGS_TEMPLATE, null, 2)}\n`);
    lines.push(`wrote ${settings}: fill in your own values`);
  }
  return { code: EXIT.OK, result: { status: "ok", title: `installed ${skillsOf(opts.repo).length} skill(s), version ${version}`, lines } };
}

export function uninstall({ home, dryRun = false }) {
  const vendored = join(home, "source");
  const manifest = readManifest(home);
  if (!manifest) return { code: EXIT.OK, result: { status: "ok", title: "nothing installed", lines: [] } };
  const lines = [];
  const reasons = [];
  const keep = [];
  // The harness link goes last, after every skill that points through it.
  const items = [...manifest.items].sort((a, b) => Number(a.path.startsWith(join(home, "harness"))) - Number(b.path.startsWith(join(home, "harness"))));
  for (const item of items) {
    const why = whyNotOurs(item);
    if (why) {
      reasons.push(why);
      keep.push(item);
    } else if (!tryLstat(item.path)) lines.push(`already gone ${item.path}`);
    else {
      if (!dryRun) drop(item);
      lines.push(`${dryRun ? "would remove" : "removed"} ${item.path}`);
      if (!dryRun && item.kind === "link" && !existsSync(item.target)) reasons.push(`${item.target} is missing after removing ${item.path}; check it`);
    }
  }
  if (!dryRun && keep.length) writeManifest(home, { ...manifest, items: keep });
  else if (!dryRun) rmSync(manifestFile(home), { force: true });
  if (!dryRun && !keep.length && existsSync(join(vendored, OURS))) rmSync(vendored, { recursive: true, force: true });
  const blocked = reasons.length > 0;
  return { code: blocked ? EXIT.BLOCKED : EXIT.OK, result: { status: blocked ? "blocked" : "ok", title: blocked ? "some items were left in place" : dryRun ? "dry run, nothing was changed" : "uninstalled; settings.json was kept", lines, reasons } };
}

export function status({ home, claudeDir, codexDir }) {
  const manifest = readManifest(home);
  if (!manifest) return { code: EXIT.OK, result: { status: "ok", title: "not installed", lines: [] } };
  const lines = [];
  let problems = 0;
  for (const item of manifest.items) {
    let state;
    if (!tryLstat(item.path)) state = "missing";
    else if (item.kind === "link") state = isLink(item.path) && samePlace(item.path, item.target) ? "ok, points to the source" : "wrong: does not point to the source";
    else state = whyNotOurs(item) ? "changed by hand" : "ok, unchanged copy";
    if (!state.startsWith("ok")) problems++;
    lines.push(`${item.kind.padEnd(4)} ${item.path}  ${state}`);
  }
  const known = new Set(manifest.items.map((i) => i.path));
  for (const dir of [claudeDir, codexDir]) {
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir).filter((n) => n.startsWith("pdz-"))) {
      if (!known.has(join(dir, name))) lines.push(`not ours: ${join(dir, name)}`);
    }
  }
  return { code: problems ? EXIT.BLOCKED : EXIT.OK, result: { status: problems ? "blocked" : "ok", title: `version ${manifest.version} from ${manifest.source}`, lines } };
}

export async function main(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      "claude-dir": { type: "string" },
      "codex-dir": { type: "string" },
      source: { type: "string" },
      copy: { type: "boolean" },
      "dry-run": { type: "boolean" },
      uninstall: { type: "boolean" },
      status: { type: "boolean" },
      json: { type: "boolean" },
    },
  });
  if (values.uninstall && values.status) throw new Error("use either --uninstall or --status, not both");
  const opts = {
    repo: resolve(values.source ?? REPO),
    home: pdzHome(),
    claudeDir: resolve(values["claude-dir"] ?? join(homedir(), ".claude", "skills")),
    codexDir: resolve(values["codex-dir"] ?? join(homedir(), ".agents", "skills")),
    claudeAgentsDir: values["claude-dir"] ? undefined : join(homedir(), ".claude", "agents"),
    codexAgentsDir: values["codex-dir"] ? undefined : join(process.env.CODEX_HOME || join(homedir(), ".codex"), "agents"),
    copy: !!values.copy,
    dryRun: !!values["dry-run"],
  };
  const { code, result } = values.uninstall ? uninstall(opts) : values.status ? status(opts) : install(opts);
  print(result, values.json);
  if (result.status === "blocked" && !values.json && !values.status) process.stdout.write("  Fix the items above, then run the command again.\n");
  return code;
}

runMain(import.meta.url, main);
