import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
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
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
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

export function createWorktree({ cwd = process.cwd(), task, base = "main", root, noFetch = false } = {}) {
  if (!TASK_RE.test(task ?? "")) {
    return usage("Task name must be lowercase letters, digits and dashes, 1 to 41 characters, starting with a letter or digit.");
  }
  const common = commonDirOf(cwd);
  const main = mainDirOf(common);
  if (readRegistry().some((e) => e.task === task && same(e.repo, common))) {
    return blocked(`Task "${task}" already has a worktree. Run "worktree list" to find it, or remove it first.`);
  }

  // A stale base would hide other people's work and cause conflicts later.
  if (!noFetch) {
    const remote = git(main, ["remote", "get-url", "origin"]);
    if (remote.code !== 0) {
      return blocked(
        `This repo has no "origin" remote, so ${base} cannot be fetched. Run create again with --no-fetch to branch from local ${base} (it may be stale), or add an origin remote.`,
      );
    }
    const fetch = git(main, ["fetch", "origin", base]);
    if (fetch.code !== 0) {
      return blocked(
        `Could not fetch origin/${base}, so no worktree was made. Check the network and the base name, or use --no-fetch to branch from local ${base} (it may be stale), then try again.`,
        [(fetch.err || fetch.out).trim()],
      );
    }
  }

  const rootDir = resolve(root || defaultRoot(common));
  const target = join(rootDir, task);
  const branch = `task/${task}`;
  if (existsSync(target)) return blocked(`${target} already exists. Pick another task name or remove that folder.`);
  mkdirSync(rootDir, { recursive: true });

  const start = noFetch ? base : `origin/${base}`;
  const add = git(main, ["worktree", "add", "-b", branch, target, start]);
  if (add.code !== 0) return blocked(`git could not add the worktree for "${task}" from ${start}.`, [(add.err || add.out).trim()]);
  if (process.platform === "win32") git(target, ["config", "core.longpaths", "true"]);
  // Locking keeps `git worktree prune` and other tools from dropping a folder that is only on a disconnected drive.
  git(main, ["worktree", "lock", "--reason", `pdz task ${task}`, target]);

  const entry = { task, path: real(target), repo: common, branch, base, createdAt: new Date().toISOString(), root: real(rootDir) };
  writeRegistry([...readRegistry(), entry]);
  const lines = noFetch ? [`Branch made from local ${base} without fetching; it may be stale. Update it before opening the pull request.`] : [];
  return { status: "ok", title: `worktree ready: ${entry.path}`, task, path: entry.path, branch, base, lines };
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
    // Git uses slash as its path separator, but backslash is an ordinary filename character on Unix.
    return !rules.some((rule) => covers(rule, p));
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
      fine ? "" : `${entry.path} resolves to ${path}, or lies outside ${rootDir ?? "the worktree folder"}. A short 8.3 name is refused on purpose.`,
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
    const head = git(repoDir, ["rev-parse", `refs/heads/${entry.branch}`]);
    merged = head.code === 0 && Boolean(isMerged(entry.branch, head.out.trim()));
  } catch (e) {
    detail = `could not ask GitHub: ${e.message}`;
  }
  add("pull request is merged", merged, detail || `no merged pull request found for ${entry.branch}`);
  return checks;
}

const isLink = (p) => {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
};

// Deletes a folder without ever following a link. A pnpm install holds junctions (Windows) or
// symlinks to a shared store, and a recursive delete that enters one would erase files outside the
// worktree. Each folder is checked to be a real folder still inside the target before it is read
// and again before each child is deleted, so a link swapped in meanwhile is normally caught. The
// check and the delete are separate calls, though: plain Node has no openat, so a swap in the gap
// between them is not ruled out. Nothing else should be writing in a folder that is being removed.
export function removeTree(target, rootDir) {
  // A trailing separator makes lstat follow a link, so it would be entered instead of unlinked.
  const trailingSeparators = process.platform === "win32" ? /[\\/]+$/ : /\/+$/;
  const start = target.length > 1 ? target.replace(trailingSeparators, "") : target;
  if (!existsSync(start) && !isLink(start)) return;
  const rootReal = real(rootDir);
  const parentReal = real(dirname(start));
  if (!(same(rootReal, parentReal) || inside(rootReal, parentReal))) {
    throw new Error(`${dirname(start)} resolves to ${parentReal}, outside ${rootReal}; nothing was deleted through it`);
  }
  let base = null;
  if (!isLink(start)) {
    base = real(start);
    if (!inside(rootReal, base)) throw new Error(`${start} resolves to ${base}, outside ${rootReal}; nothing was deleted through it`);
  }
  const unlinkLink = (p) => {
    try {
      unlinkSync(p);
    } catch {
      rmdirSync(p); // a directory junction on Windows goes like an empty folder
    }
  };
  // Throws unless p is still a plain folder that resolves to base or below it.
  const guard = (p) => {
    const st = lstatSync(p);
    if (st.isSymbolicLink() || !st.isDirectory()) throw new Error(`${p} changed while it was being deleted; stopped`);
    const here = real(p);
    if (!(same(here, base) || inside(base, here))) throw new Error(`${p} resolves to ${here}, outside ${base}; nothing was deleted through it`);
  };
  const drop = (p) => {
    const st = lstatSync(p);
    if (st.isSymbolicLink()) return unlinkLink(p);
    if (!st.isDirectory()) {
      try {
        return unlinkSync(p);
      } catch (e) {
        if (e.code !== "EPERM" && e.code !== "EACCES") throw e;
        chmodSync(p, 0o666); // git marks some files read-only
        return unlinkSync(p);
      }
    }
    guard(p);
    const names = readdirSync(p);
    guard(p);
    for (const name of names) {
      guard(p);
      drop(join(p, name));
    }
    rmdirSync(p);
  };
  if (base === null) return unlinkLink(start);
  drop(start);
}

// Absolute paths of ignored folders and files that the safe list covers, as git sees them now.
function safeIgnoredPaths(dir, safeEntries) {
  const st = git(dir, ["status", "--porcelain", "-z", "--ignored"]);
  if (st.code !== 0) return [];
  const { ignored } = parseStatus(st.out);
  const unsafe = new Set(unsafeIgnored(ignored, safeEntries));
  return ignored.filter((p) => !unsafe.has(p)).map((p) => join(dir, p));
}

function listedByGit(repoDir, path) {
  const r = git(repoDir, ["worktree", "list", "--porcelain"]);
  if (r.code !== 0) return true; // unknown: take the normal, stricter path
  return r.out.split(/\r?\n/).some((l) => l.startsWith("worktree ") && same(l.slice(9).trim(), path));
}

// With git's record of the folder gone, nothing proves a path is ignored, so a config name such as
// dist/ cannot excuse a file. Only these dependency folders, and only when marked (see below), are
// skipped, wherever they sit, and a tracked file inside one is still compared.
const DEP_FOLDERS = new Set(["node_modules", ".venv", "venv", "__pycache__"]);
// A dependency folder is exempt only when it carries its tool's own marker; a folder that merely
// has the name (src/node_modules/deep/my-patch.js, venv/notes.txt) is compared like any other.
const MARKERS = {
  node_modules: [".package-lock.json", ".pnpm", ".bin", ".yarn-integrity"],
  ".venv": ["pyvenv.cfg"],
  venv: ["pyvenv.cfg"],
};
function hasMarker(abs, name) {
  try {
    if (name === "__pycache__") {
      return readdirSync(abs).every((f) => f.endsWith(".pyc") && lstatSync(join(abs, f)).isFile());
    }
    return MARKERS[name].some((m) => {
      try {
        lstatSync(join(abs, m));
        return true;
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}
const MAX_DIFFERING = 2000;
const nfc = (s) => s.normalize("NFC");
const blobSha1 = (buf) => createHash("sha1").update(`blob ${buf.length}\0`).update(buf).digest("hex");

// Proves a folder holds only the branch's own committed files (plus dependency folders), so that
// deleting it loses nothing git could not restore. Returns the reasons it does not.
function contentProblems(path, entry, repoDir) {
  const tree = git(repoDir, ["ls-tree", "-r", "-z", "--full-tree", `refs/heads/${entry.branch}`]);
  if (tree.code !== 0) return [`branch ${entry.branch} is gone locally, so the folder cannot be compared with it`];
  const tracked = new Map(); // NFC path -> { mode, sha, name }; macOS may store names decomposed
  for (const rec of tree.out.split("\0").filter(Boolean)) {
    const m = /^(\d+) (\w+) ([0-9a-f]+)\t([\s\S]*)$/.exec(rec);
    if (m) tracked.set(nfc(m[4]), { mode: m[1], sha: m[3], name: m[4] });
  }
  // Use case-folded ancestors only for the exemption check. A case collision forces a normal
  // comparison, which may refuse the folder but cannot hide a tracked file on a case-insensitive FS.
  const trackedPathsFolded = new Set();
  for (const name of tracked.keys()) {
    const parts = nfc(name).toLowerCase().split("/");
    for (let i = 1; i <= parts.length; i++) trackedPathsFolded.add(parts.slice(0, i).join("/"));
  }
  const problems = [];
  const toHash = [];
  const check = (abs, rel, st) => {
    const t = tracked.get(nfc(rel));
    if (!t) return problems.push(`${rel} is not a file of ${entry.branch}`);
    if (t.mode === "160000") return problems.push(`${rel} is a submodule folder with content; nothing in it was compared`);
    if (/[\r\n]/.test(rel)) return problems.push(`${rel} has a line break in its name`);
    if (st.isSymbolicLink()) {
      const blob = t.mode === "120000" ? git(repoDir, ["cat-file", "blob", t.sha]) : null;
      if (!blob || blob.code !== 0 || blob.out !== readlinkSync(abs)) problems.push(`${rel} differs from ${entry.branch}`);
    } else if (st.isFile()) {
      if (t.mode !== "100644" && t.mode !== "100755") {
        return problems.push(`${rel} differs from ${entry.branch} (file type)`);
      }
      // An uncommitted chmod is a change too; Windows has no exec bit to compare.
      const execChanged = process.platform !== "win32" && (t.mode === "100644" || t.mode === "100755") && ((st.mode & 0o111) !== 0) !== (t.mode === "100755");
      if (execChanged) problems.push(`${rel} differs from ${entry.branch} (executable bit)`);
      toHash.push({ abs, rel, sha: t.sha });
    }
    else problems.push(`${rel} is not a file of ${entry.branch}`);
  };
  const walk = (abs, rel) => {
    for (const name of readdirSync(abs)) {
      const r = rel ? `${rel}/${name}` : name;
      if (r === ".git") continue; // the link file is checked on its own
      const st = lstatSync(join(abs, name));
      const folder = st.isDirectory() && !st.isSymbolicLink();
      if (DEP_FOLDERS.has(name) && st.isSymbolicLink() && !trackedPathsFolded.has(nfc(r).toLowerCase())) continue; // an untracked link holds nothing; it is only unlinked
      // A folder that git tracks anything in is compared like any other, so a file added beside the
      // tracked ones cannot hide behind the marker.
      if (DEP_FOLDERS.has(name) && folder && hasMarker(join(abs, name), name)) {
        if (!trackedPathsFolded.has(nfc(r).toLowerCase())) continue;
      }
      if (folder) {
        if (tracked.get(nfc(r))?.mode === "160000") {
          // Git never saw inside a submodule folder, so only an empty one is safe to drop.
          if (readdirSync(join(abs, name)).length) problems.push(`${r} is a submodule folder with content; nothing in it was compared`);
        } else walk(join(abs, name), r);
      } else check(join(abs, name), r, st);
    }
  };
  try {
    walk(path, "");
  } catch (e) {
    return [`could not read the folder: ${e.message}`];
  }
  if (toHash.length) {
    const h = run("git", ["hash-object", "--no-filters", "--stdin-paths"], { cwd: repoDir, input: toHash.map((f) => f.abs).join("\n") });
    if (h.code !== 0) return [...problems, `could not hash the files: ${(h.err || h.out).trim()}`];
    const hashes = h.out.split(/\r?\n/);
    const differing = toHash.filter((f, i) => hashes[i] !== f.sha);
    if (differing.length > MAX_DIFFERING) return [...problems, `too many files differ (${differing.length}); they may differ only in line endings, which is not enough to check them all`];
    // A checkout may have turned line endings into CRLF. Accept a file that matches once those are
    // put back; git's own filters (attributes, LFS) are not run, so anything else is refused.
    const sha1 = git(repoDir, ["rev-parse", "--show-object-format"]).out.trim() === "sha1";
    for (const f of differing) {
      let ok = false;
      if (sha1) {
        try {
          const raw = readFileSync(f.abs);
          // Binary files are never converted by a checkout, so a difference is a real one.
          if (!raw.includes(0)) ok = blobSha1(Buffer.from(raw.toString("latin1").replace(/\r\n/g, "\n"), "latin1")) === f.sha;
        } catch {}
      }
      if (!ok) problems.push(`${f.rel} differs from ${entry.branch}`);
    }
  }
  return problems;
}

// Git has dropped the worktree but the folder is still here, as after a remove that died halfway.
export function checkOrphan(entry, { isMerged, root, repoDir }) {
  const checks = [];
  const add = (name, ok, detail = "") => checks.push({ name, ok, detail });
  let path = null;
  try {
    path = real(entry.path);
  } catch {
    add("folder exists", false, `${entry.path} is gone.`);
  }
  if (path !== null) {
    const rootDir = entry.root ?? root;
    const fine = same(path, entry.path) && rootDir && inside(rootDir, path);
    add(
      "path is the recorded one and inside the worktree folder",
      fine,
      fine ? "" : `${entry.path} resolves to ${path}, or lies outside ${rootDir ?? "the worktree folder"}. A short 8.3 name is refused on purpose.`,
    );
    if (fine && /[\r\n]/.test(path)) {
      add("path has no line break", false, `${JSON.stringify(path)} contains a line break, which the file comparison cannot handle. Delete the folder by hand.`);
    } else if (fine) {
      // A folder with its own repository, or a link to a git directory that still exists, is not
      // something git forgot; leave it to a person.
      let why = "";
      let st = null;
      try {
        st = lstatSync(join(path, ".git"));
      } catch {}
      if (st?.isDirectory()) why = ".git is a folder here: this is a repository of its own, not a worktree git forgot";
      else if (st) {
        try {
          if (st.isSymbolicLink() || !st.isFile()) throw new Error();
          const pointer = readFileSync(join(path, ".git"), "utf8");
          const match = /^gitdir: ([^\r\n]+)\r?\n?$/.exec(pointer);
          if (!match) throw new Error();
          const gitdir = match[1];
          if (gitdir.includes("\0")) throw new Error();
          try {
            lstatSync(resolve(path, gitdir));
            why = `${gitdir} still exists, so git did not forget this worktree. Run "git worktree repair" and try again`;
          } catch (e) {
            if (e.code !== "ENOENT") throw e;
          }
        } catch {
          why = ".git is not a valid worktree pointer";
        }
      }
      add("git's record of it is gone", why === "", why);
      const problems = contentProblems(path, entry, repoDir);
      add(
        "the folder holds only the branch's own files",
        problems.length === 0,
        `${problems.slice(0, 10).join("; ")}${problems.length > 10 ? `; and ${problems.length - 10} more` : ""}. Delete or commit them by hand, then run remove again.`,
      );
    }
  }
  let merged = false;
  let detail = "";
  try {
    const head = git(repoDir, ["rev-parse", `refs/heads/${entry.branch}`]);
    merged = head.code === 0 && Boolean(isMerged(entry.branch, head.out.trim()));
  } catch (e) {
    detail = `could not ask GitHub: ${e.message}`;
  }
  add("pull request is merged", merged, detail || `no merged pull request found for ${entry.branch}`);
  return checks;
}

function checkRemovedFolder(entry, { task, isMerged, repoDir }) {
  const checks = [];
  const add = (name, ok, detail = "") => checks.push({ name, ok, detail });
  const present = existsSync(entry.path);
  add("folder is gone", !present, present ? `${entry.path} exists again; delete it by hand before finishing the branch removal.` : "");
  const branchOk = entry.branch === `task/${task}`;
  add("branch name matches the task", branchOk, branchOk ? "" : `expected task/${task}, found ${entry.branch}`);
  const hasBranch = branchOk && git(repoDir, ["branch", "--list", entry.branch]).out.trim() !== "";
  let merged = branchOk && !hasBranch;
  let detail = "";
  if (hasBranch) {
    try {
      const head = git(repoDir, ["rev-parse", `refs/heads/${entry.branch}`]);
      merged = head.code === 0 && Boolean(isMerged(entry.branch, head.out.trim()));
    } catch (e) {
      detail = `could not ask GitHub: ${e.message}`;
    }
  }
  add("pull request is merged", merged, detail || `no merged pull request found for ${entry.branch}`);
  return { checks, hasBranch };
}

// What a dry run says it would delete: the folder (or, for a tracked worktree, the safe-ignored paths first) and the branch.
function wouldDelete(entry, orphan, safe, repoDir) {
  const lines = [];
  if (!orphan) for (const p of safeIgnoredPaths(entry.path, safe)) lines.push(`delete  ${p}`);
  lines.push(`delete  ${entry.path}${orphan ? " (git no longer lists it)" : ""}`);
  if (git(repoDir, ["branch", "--list", entry.branch]).out.trim() !== "") lines.push(`delete  branch ${entry.branch}`);
  return lines;
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function ghMerged(repoDir) {
  const gh = makeGh((cmd, args) => run(cmd, args, { cwd: repoDir }));
  return (branch, headOid) => {
    const prs = gh.json(["pr", "list", "--head", branch, "--state", "merged", "--json", "headRefOid,mergeCommit"]);
    return Array.isArray(prs) && prs.some((p) => p.mergeCommit && p.headRefOid === headOid);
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
  const mergedFn = isMerged ?? ghMerged(repoDir);
  const rootDir = entry.root ?? defaultRoot(common);
  // A previous remove deleted the folder but could not delete the branch; finish that work first.
  if (entry.folderRemoved) {
    const { checks, hasBranch } = checkRemovedFolder(entry, { task, isMerged: mergedFn, repoDir });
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
      const lines = [...marks];
      if (hasBranch) lines.push(`delete  branch ${entry.branch}`);
      lines.push(`drop    entry ${entry.path}`);
      return { status: "ok", title: `dry run: would finish removing branch ${entry.branch} for ${entry.path}`, lines, checks };
    }
    if (hasBranch) {
      const del = git(repoDir, ["branch", "-D", entry.branch]);
      if (del.code !== 0) {
        return blocked(
          `Folder ${entry.path} is gone, but branch ${entry.branch} was not deleted. The entry stays; run remove again to finish.`,
          [(del.err || del.out).trim()],
        );
      }
    }
    writeRegistry(readRegistry().filter((e) => !(e.task === task && same(e.repo, common))));
    return {
      status: "ok",
      title: hasBranch ? `removed branch ${entry.branch} and the entry for ${entry.path}` : `removed the entry for ${entry.path}`,
      lines: marks,
      checks,
    };
  }
  const orphan = existsSync(entry.path) && !listedByGit(repoDir, entry.path);
  const checks = orphan
    ? checkOrphan(entry, { isMerged: mergedFn, root: defaultRoot(common), repoDir })
    : checkRemove(entry, { repoDir, safeIgnored: safe, isMerged: mergedFn, root: defaultRoot(common) });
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
      title: `dry run: would ${orphan ? "finish deleting" : "remove"} ${entry.path} and branch ${entry.branch}`,
      lines: [...marks, ...wouldDelete(entry, orphan, safe, repoDir)],
      checks,
    };
  }

  let finishByHand = orphan;
  if (!orphan) {
    git(repoDir, ["worktree", "unlock", entry.path]);
    try {
      // Dependency folders hold links that git's own delete can trip on; take them out first, as links.
      for (const p of safeIgnoredPaths(entry.path, safe)) removeTree(p, rootDir);
    } catch (e) {
      git(repoDir, ["worktree", "lock", "--reason", `pdz task ${task}`, entry.path]);
      return blocked(`Could not clear the dependency folders in ${entry.path}.`, [e.message]);
    }
    // Windows keeps files locked for a moment after a program exits, so try again before giving up. Never --force.
    let removed = git(repoDir, ["worktree", "remove", entry.path]);
    for (let i = 0; removed.code !== 0 && i < retries; i++) {
      sleep(retryMs);
      removed = git(repoDir, ["worktree", "remove", entry.path]);
    }
    if (removed.code !== 0) {
      // Git may have forgotten the worktree before it died; the folder left behind is finished below.
      if (existsSync(entry.path) && !listedByGit(repoDir, entry.path)) finishByHand = true;
      else {
        git(repoDir, ["worktree", "lock", "--reason", `pdz task ${task}`, entry.path]);
        return blocked(`Could not remove ${entry.path}. Close any program using it and run remove again.`, [(removed.err || removed.out).trim()]);
      }
    }
  }
  if (finishByHand && existsSync(entry.path)) {
    try {
      removeTree(entry.path, rootDir);
    } catch (e) {
      return blocked(`Could not finish deleting ${entry.path}. Close any program using it and run remove again.`, [e.message]);
    }
  }

  // -D is safe only because the merge was checked above; a squash merge makes -d refuse.
  const hasBranch = git(repoDir, ["branch", "--list", entry.branch]).out.trim() !== "";
  const del = hasBranch ? git(repoDir, ["branch", "-D", entry.branch]) : { code: 0, out: "", err: "" };
  if (del.code !== 0) {
    // Keep the entry so a re-run can delete the branch; the folder is already gone, so record that.
    writeRegistry(readRegistry().map((e) => (e.task === task && same(e.repo, common) ? { ...e, folderRemoved: true } : e)));
    return blocked(
      `Folder ${entry.path} was removed, but branch ${entry.branch} was not deleted. The entry stays so remove can be run again to finish.`,
      [(del.err || del.out).trim()],
    );
  }
  writeRegistry(readRegistry().filter((e) => !(e.task === task && same(e.repo, common))));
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
      "no-fetch": { type: "boolean" },
      json: { type: "boolean" },
    },
  });
  const [sub, task] = positionals;
  let result;
  if (sub === "create") result = createWorktree({ task, base: values.base, root: values.root, noFetch: values["no-fetch"] });
  else if (sub === "list") result = listWorktrees();
  else if (sub === "remove") result = removeWorktree({ task, dryRun: values["dry-run"] });
  else result = usage("Usage: worktree create <task> [--base main] [--root <dir>] [--no-fetch] | list | remove <task> [--dry-run]");
  print(result, values.json);
  return result.status === "ok" ? EXIT.OK : result.status === "usage" ? EXIT.USAGE : EXIT.BLOCKED;
}

runMain(import.meta.url, main);
