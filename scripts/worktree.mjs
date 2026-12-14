import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { EXIT, makeGh, print, run, runMain } from "./lib/cli.mjs";
import { pdzHome, repoConfig, repoRoot, userSettings } from "./lib/settings.mjs";

export const TASK_RE = /^[a-z0-9][a-z0-9-]{0,40}$/;

const real = (p) => realpathSync.native(p);
// Windows paths differ only by case and slash style; compare them the way the OS does.
const norm = (p) => (process.platform === "win32" ? resolve(p).toLowerCase() : resolve(p));
const same = (a, b) => norm(a) === norm(b);
const inside = (dir, p) => {
  const rel = relative(norm(dir), norm(p));
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
};

const git = (cwd, args) => run("git", args, { cwd });
const registryFile = () => join(pdzHome(), "worktrees.json");

export function readRegistry() {
  if (!existsSync(registryFile())) return [];
  return JSON.parse(readFileSync(registryFile(), "utf8"));
}

function writeRegistry(entries) {
  mkdirSync(pdzHome(), { recursive: true });
  const tmp = `${registryFile()}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(entries, null, 2)}\n`);
  renameSync(tmp, registryFile());
}

export function commonDirOf(cwd) {
  const r = git(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  if (r.code !== 0) throw new Error(`not inside a git repo: ${cwd}`);
  return real(r.out.trim());
}

// The folder that holds the main checkout; worktree commands run from there.
const mainDirOf = (commonDir) => (basename(commonDir) === ".git" ? dirname(commonDir) : commonDir);

function defaultRoot(commonDir) {
  const main = mainDirOf(commonDir);
  return userSettings().worktreeRoot || join(dirname(main), `${basename(main)}-worktrees`);
}

const usage = (title) => ({ status: "usage", title, reasons: [title] });
const blocked = (title, reasons = [title]) => ({ status: "blocked", title, reasons });

export function createWorktree({ cwd = process.cwd(), task, base = "main", root } = {}) {
  if (!TASK_RE.test(task ?? "")) {
    return usage("Task name must be lowercase letters, digits and dashes, 1 to 41 characters, starting with a letter or digit.");
  }
  const common = commonDirOf(cwd);
  const main = mainDirOf(common);
  if (readRegistry().some((e) => e.task === task && same(e.repo, common))) {
    return blocked(`Task "${task}" already has a worktree. Run "worktree list" to find it, or remove it first.`);
  }

  // A stale base would hide other people's work and cause conflicts later.
  const fetch = git(main, ["fetch", "origin", base]);
  if (fetch.code !== 0) {
    return blocked(`Could not fetch origin/${base}, so no worktree was made. Check the network and the base name, then try again.`, [
      (fetch.err || fetch.out).trim(),
    ]);
  }

  const rootDir = resolve(root || defaultRoot(common));
  const target = join(rootDir, task);
  const branch = `task/${task}`;
  if (existsSync(target)) return blocked(`${target} already exists. Pick another task name or remove that folder.`);
  mkdirSync(rootDir, { recursive: true });

  const add = git(main, ["worktree", "add", "-b", branch, target, `origin/${base}`]);
  if (add.code !== 0) return blocked(`git could not add the worktree for "${task}".`, [(add.err || add.out).trim()]);
  if (process.platform === "win32") git(target, ["config", "core.longpaths", "true"]);
  // Locking keeps `git worktree prune` and other tools from dropping a folder that is only on a disconnected drive.
  git(main, ["worktree", "lock", "--reason", `pdz task ${task}`, target]);

  const entry = { task, path: real(target), repo: common, branch, base, createdAt: new Date().toISOString(), root: real(rootDir) };
  writeRegistry([...readRegistry(), entry]);
  return { status: "ok", title: `worktree ready: ${entry.path}`, task, path: entry.path, branch, base };
}

export function listWorktrees({ cwd = process.cwd() } = {}) {
  const common = commonDirOf(cwd);
  const entries = readRegistry()
    .filter((e) => same(e.repo, common))
    .map((e) => ({ ...e, missing: !existsSync(e.path) }));
  return {
    status: "ok",
    title: `${entries.length} worktree(s)`,
    lines: entries.map((e) => `${e.task}  ${e.branch}  ${e.path}${e.missing ? "  (missing)" : ""}`),
    entries,
  };
}

// Lines look like "!! dist/". Safe entries are plain names, read the way .gitignore reads
// them: a leading slash ("/dist/") or a slash inside ("frontend/dist/") makes a path from the
// repo root; otherwise ("node_modules/") the name matches at any depth. A trailing slash means
// folders only. Globs and "!" are not supported and cover nothing.
export function unsafeIgnored(ignored, safeEntries = []) {
  const rules = safeEntries.map((e) => {
    const slashed = e.replace(/\\/g, "/");
    const rooted = /^\.?\//.test(slashed);
    const clean = slashed.replace(/^\.?\//, "");
    const folderOnly = clean.endsWith("/");
    const name = clean.replace(/\/+$/, "");
    return { name, folderOnly, anchored: rooted || name.includes("/") };
  });
  const covers = (rule, path) => {
    const isFolder = path.endsWith("/");
    const parts = path.replace(/\/+$/, "").split("/");
    if (rule.anchored) {
      const n = rule.name.split("/").length;
      const head = parts.slice(0, n).join("/");
      return head === rule.name && (!rule.folderOnly || parts.length > n || isFolder);
    }
    // Any segment with this name; a folder-only rule needs the segment to be a folder.
    return parts.some((seg, i) => seg === rule.name && (!rule.folderOnly || i < parts.length - 1 || isFolder));
  };
  return ignored.filter((p) => {
    const path = p.replace(/\\/g, "/");
    return !rules.some((rule) => covers(rule, path));
  });
}

// Splits `status --porcelain -z --ignored` into changes that need saving and ignored paths.
export function parseStatus(raw) {
  const changes = [];
  const ignored = [];
  const parts = raw.split("\0").filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    const line = parts[i];
    const code = line.slice(0, 2);
    const path = line.slice(3);
    if (code === "!!") ignored.push(path);
    else changes.push(`${code.trim() || "?"} ${path}`);
    // A rename or copy carries the old name as a separate entry.
    if (code[0] === "R" || code[0] === "C") i++;
  }
  return { changes, ignored };
}

export function checkRemove(entry, { repoDir, safeIgnored = [], isMerged, root }) {
  const checks = [];
  const add = (name, ok, detail = "") => checks.push({ name, ok, detail });

  let path = null;
  try {
    path = real(entry.path);
  } catch {
    add("folder exists", false, `${entry.path} is gone. Run "git worktree prune" in the repo, then drop the entry by hand.`);
  }
  if (path !== null) {
    const rootDir = entry.root ?? root;
    const fine = same(path, entry.path) && rootDir && inside(rootDir, path);
    add(
      "path is the recorded one and inside the worktree folder",
      fine,
      fine ? "" : `${entry.path} resolves to ${path}, or lies outside ${rootDir ?? "the worktree folder"}`,
    );

    const common = git(path, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
    const commonOk = common.code === 0 && same(real(common.out.trim()), entry.repo);
    add("belongs to the recorded repo", commonOk, commonOk ? "" : `expected ${entry.repo}, git says ${common.out.trim() || common.err.trim()}`);

    const br = git(path, ["branch", "--show-current"]);
    const branchOk = br.code === 0 && br.out.trim() === entry.branch;
    add("on the recorded branch", branchOk, branchOk ? "" : `expected ${entry.branch}, found ${br.out.trim() || "(detached)"}`);

    const st = git(path, ["status", "--porcelain", "-z", "--ignored"]);
    if (st.code !== 0) {
      add("no uncommitted or untracked files", false, st.err.trim());
      add("ignored files are on the safe list", false, "git status failed");
    } else {
      const { changes, ignored } = parseStatus(st.out);
      add("no uncommitted or untracked files", changes.length === 0, `commit or delete: ${changes.join(", ")}`);
      const bad = unsafeIgnored(ignored, safeIgnored);
      add(
        "ignored files are on the safe list",
        bad.length === 0,
        `not in worktreeSafeIgnored: ${bad.join(", ")}. Add the folder to .pdz/config.json if it is safe to delete.`,
      );
    }
  }

  let merged = false;
  let detail = "";
  try {
    merged = Boolean(isMerged(entry.branch));
  } catch (e) {
    detail = `could not ask GitHub: ${e.message}`;
  }
  add("pull request is merged", merged, detail || `no merged pull request found for ${entry.branch}`);
  return checks;
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function ghMerged(repoDir) {
  const gh = makeGh((cmd, args) => run(cmd, args, { cwd: repoDir }));
  return (branch) => {
    const prs = gh.json(["pr", "list", "--head", branch, "--state", "merged", "--json", "number,mergeCommit"]);
    return Array.isArray(prs) && prs.some((p) => p.mergeCommit);
  };
}

export function removeWorktree({
  cwd = process.cwd(),
  task,
  dryRun = false,
  isMerged,
  safeIgnored,
  retries = 10,
  retryMs = 500,
} = {}) {
  if (!TASK_RE.test(task ?? "")) return usage("Task name must be lowercase letters, digits and dashes.");
  const common = commonDirOf(cwd);
  const repoDir = mainDirOf(common);
  const entry = readRegistry().find((e) => e.task === task && same(e.repo, common));
  if (!entry) return blocked(`No worktree named "${task}" was made by this tool for this repo, so nothing was removed.`);

  const safe = safeIgnored ?? repoConfig(repoRoot(cwd))?.worktreeSafeIgnored ?? [];
  const checks = checkRemove(entry, { repoDir, safeIgnored: safe, isMerged: isMerged ?? ghMerged(repoDir), root: defaultRoot(common) });
  const failed = checks.filter((c) => !c.ok);
  if (failed.length) {
    return {
      status: "blocked",
      title: `Not removed: ${failed.length} check(s) failed`,
      reasons: failed.map((c) => `${c.name}: ${c.detail}`),
      checks,
    };
  }
  const marks = checks.map((c) => `ok  ${c.name}`);
  if (dryRun) {
    return {
      status: "ok",
      title: `dry run: would remove ${entry.path} and branch ${entry.branch}`,
      lines: marks,
      checks,
    };
  }

  git(repoDir, ["worktree", "unlock", entry.path]);
  // Windows keeps files locked for a moment after a program exits, so try again before giving up. Never --force.
  let removed = git(repoDir, ["worktree", "remove", entry.path]);
  for (let i = 0; removed.code !== 0 && i < retries; i++) {
    sleep(retryMs);
    removed = git(repoDir, ["worktree", "remove", entry.path]);
  }
  if (removed.code !== 0) {
    git(repoDir, ["worktree", "lock", "--reason", `pdz task ${task}`, entry.path]);
    return blocked(`Could not remove ${entry.path}. Close any program using it and run remove again.`, [(removed.err || removed.out).trim()]);
  }

  // -D is safe only because the merge was checked above; a squash merge makes -d refuse.
  const del = git(repoDir, ["branch", "-D", entry.branch]);
  writeRegistry(readRegistry().filter((e) => !(e.task === task && same(e.repo, common))));
  if (del.code !== 0) {
    return blocked(`Folder removed, but branch ${entry.branch} was not deleted.`, [(del.err || del.out).trim()]);
  }
  return { status: "ok", title: `removed ${entry.path} and branch ${entry.branch}`, lines: marks, checks };
}

export async function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      base: { type: "string", default: "main" },
      root: { type: "string" },
      "dry-run": { type: "boolean" },
      json: { type: "boolean" },
    },
  });
  const [sub, task] = positionals;
  let result;
  if (sub === "create") result = createWorktree({ task, base: values.base, root: values.root });
  else if (sub === "list") result = listWorktrees();
  else if (sub === "remove") result = removeWorktree({ task, dryRun: values["dry-run"] });
  else result = usage("Usage: worktree create <task> [--base main] [--root <dir>] | list | remove <task> [--dry-run]");
  print(result, values.json);
  return result.status === "ok" ? EXIT.OK : result.status === "usage" ? EXIT.USAGE : EXIT.BLOCKED;
}

runMain(import.meta.url, main);
