import "./git-env.mjs";
import assert from "node:assert/strict";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after, before } from "node:test";
import { run } from "../scripts/lib/cli.mjs";
import { commonDirOf, createWorktree, listWorktrees, parseStatus, removeTree, removeWorktree, unsafeIgnored } from "../scripts/worktree.mjs";

let tmp;
let work; // the clone the tasks belong to
let other; // a second clone, used to push new commits to origin
let rootDir;

const git = (cwd, ...args) => {
  const r = run("git", args, { cwd });
  assert.equal(r.code, 0, `git ${args.join(" ")}: ${r.err}`);
  return r.out.trim();
};

function commit(dir, file, text, msg) {
  writeFileSync(join(dir, file), text);
  git(dir, "add", file);
  git(dir, "commit", "-q", "-m", msg);
}

function cloneOf(origin, name) {
  const dir = join(tmp, name);
  git(tmp, "clone", "-q", origin, dir);
  git(dir, "config", "user.name", "Test");
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "commit.gpgsign", "false");
  return dir;
}

before(() => {
  tmp = realpathSync.native(mkdtempSync(join(tmpdir(), "pdz-wt-")));
  process.env.PDZ_HOME = join(tmp, "home");
  mkdirSync(process.env.PDZ_HOME);
  const origin = join(tmp, "origin.git");
  git(tmp, "init", "-q", "--bare", "-b", "main", origin);
  const seed = join(tmp, "seed");
  mkdirSync(seed);
  git(seed, "init", "-q", "-b", "main");
  git(seed, "config", "user.name", "Test");
  git(seed, "config", "user.email", "test@example.com");
  git(seed, "config", "commit.gpgsign", "false");
  commit(seed, "README.md", "hello\n", "init");
  git(seed, "remote", "add", "origin", origin);
  git(seed, "push", "-q", "origin", "main");
  work = cloneOf(origin, "work");
  other = cloneOf(origin, "other");
  rootDir = join(tmp, "trees");
});

after(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

const registry = () => JSON.parse(readFileSync(join(process.env.PDZ_HOME, "worktrees.json"), "utf8"));
const merged = () => true;
const make = (task) => {
  const res = createWorktree({ cwd: work, task, root: rootDir });
  assert.equal(res.status, "ok", JSON.stringify(res));
  return res;
};
const remove = (task, extra = {}) =>
  removeWorktree({ cwd: work, task, isMerged: merged, safeIgnored: [], retries: 2, retryMs: 50, ...extra });

test("create fetches first, so the worktree starts from the newest base", () => {
  commit(other, "new.txt", "fresh\n", "add new");
  git(other, "push", "-q", "origin", "main");
  const res = make("fetch-first");
  assert.equal(res.branch, "task/fetch-first");
  assert.equal(res.base, "main");
  assert.ok(existsSync(join(res.path, "new.txt")), "the commit pushed after the clone must be present");
  assert.equal(git(res.path, "branch", "--show-current"), "task/fetch-first");
  const entry = registry().find((e) => e.task === "fetch-first");
  assert.equal(entry.path, res.path);
  assert.equal(entry.branch, "task/fetch-first");
  assert.equal(entry.base, "main");
  assert.ok(entry.createdAt && entry.repo);
  assert.match(git(work, "worktree", "list", "--porcelain"), /locked pdz task fetch-first/);
  assert.equal(remove("fetch-first").status, "ok");
});

test("create refuses a duplicate task", () => {
  make("dup");
  const again = createWorktree({ cwd: work, task: "dup", root: rootDir });
  assert.equal(again.status, "blocked");
  assert.match(again.title, /already has a worktree/);
  assert.equal(registry().filter((e) => e.task === "dup").length, 1);
  assert.equal(remove("dup").status, "ok");
});

test("create refuses bad task names with a usage error", () => {
  for (const bad of ["", "Bad", "-lead", "has space", "a/b", "x".repeat(42), "..", undefined]) {
    assert.equal(createWorktree({ cwd: work, task: bad, root: rootDir }).status, "usage", String(bad));
  }
  assert.equal(createWorktree({ cwd: work, task: "x".repeat(41), root: rootDir }).status, "ok");
  assert.equal(remove("x".repeat(41)).status, "ok");
});

test("create refuses when the base cannot be fetched", () => {
  const res = createWorktree({ cwd: work, task: "no-base", base: "nope", root: rootDir });
  assert.equal(res.status, "blocked");
  assert.match(res.title, /Could not fetch origin\/nope/);
  assert.match(res.title, /--no-fetch/);
  assert.equal(registry().some((e) => e.task === "no-base"), false);
  assert.equal(existsSync(join(rootDir, "no-base")), false);
});

test("create names the missing origin and works from the local base with no-fetch", () => {
  const local = join(tmp, "local-only");
  mkdirSync(local);
  git(local, "init", "-q", "-b", "main");
  git(local, "config", "user.name", "Test");
  git(local, "config", "user.email", "test@example.com");
  git(local, "config", "commit.gpgsign", "false");
  commit(local, "README.md", "local\n", "init");

  const refused = createWorktree({ cwd: local, task: "local-only", root: rootDir });
  assert.equal(refused.status, "blocked");
  const reason = `${refused.title}\n${(refused.reasons ?? []).join("\n")}`;
  assert.match(reason, /no "origin" remote/);
  assert.match(reason, /--no-fetch/);
  assert.equal(registry().some((e) => e.task === "local-only"), false);

  const made = createWorktree({ cwd: local, task: "local-only", root: rootDir, noFetch: true });
  assert.equal(made.status, "ok", JSON.stringify(made));
  assert.match((made.lines ?? []).join("\n"), /stale/i);
  assert.equal(git(made.path, "branch", "--show-current"), "task/local-only");
  assert.ok(existsSync(join(made.path, "README.md")));
  const done = removeWorktree({ cwd: local, task: "local-only", isMerged: merged, safeIgnored: [], retries: 2, retryMs: 50 });
  assert.equal(done.status, "ok", JSON.stringify(done));
});

test("no-fetch branches from the local base and warns it may be stale", () => {
  commit(other, "later.txt", "later\n", "commit after clone");
  git(other, "push", "-q", "origin", "main");
  const res = createWorktree({ cwd: work, task: "no-fetch-local", root: rootDir, noFetch: true });
  assert.equal(res.status, "ok", JSON.stringify(res));
  assert.match((res.lines ?? []).join("\n"), /stale/i);
  assert.equal(existsSync(join(res.path, "later.txt")), false, "local main was not fetched");
  assert.equal(remove("no-fetch-local").status, "ok");

  const fresh = make("fetched-base");
  assert.ok(existsSync(join(fresh.path, "later.txt")));
  assert.equal(remove("fetched-base").status, "ok");
});

test("list shows entries of this repo and marks a missing folder", () => {
  const res = make("listed");
  let list = listWorktrees({ cwd: work });
  assert.ok(list.entries.some((e) => e.task === "listed" && !e.missing));
  rmSync(res.path, { recursive: true, force: true });
  list = listWorktrees({ cwd: work });
  assert.ok(list.entries.find((e) => e.task === "listed").missing);
  assert.match(list.lines.find((l) => l.startsWith("listed")), /\(missing\)/);
  git(work, "worktree", "unlock", res.path);
  git(work, "worktree", "prune");
  git(work, "branch", "-D", "task/listed");
  writeFileSync(join(process.env.PDZ_HOME, "worktrees.json"), JSON.stringify(registry().filter((e) => e.task !== "listed")));
});

test("remove refuses an unknown task", () => {
  assert.equal(remove("never-made").status, "blocked");
});

test("remove refuses a tracked file with uncommitted changes", () => {
  const { path } = make("dirty");
  writeFileSync(join(path, "README.md"), "changed\n");
  const res = remove("dirty");
  assert.equal(res.status, "blocked");
  assert.match(res.reasons.join("\n"), /uncommitted or untracked/);
  assert.ok(existsSync(path));
  git(path, "checkout", "--", "README.md");
  assert.equal(remove("dirty").status, "ok");
});

test("remove refuses an untracked file and names it", () => {
  const { path } = make("untracked");
  writeFileSync(join(path, "scratch.txt"), "x");
  const res = remove("untracked");
  assert.equal(res.status, "blocked");
  assert.match(res.reasons.join("\n"), /scratch\.txt/);
  assert.ok(existsSync(path));
  rmSync(join(path, "scratch.txt"));
  assert.equal(remove("untracked").status, "ok");
});

test("ignored files block unless they sit in a safe folder", () => {
  const { path } = make("ignored");
  writeFileSync(join(path, ".gitignore"), "dist/\nsecret.env\n");
  git(path, "add", ".gitignore");
  git(path, "commit", "-q", "-m", "ignore");
  mkdirSync(join(path, "dist"));
  writeFileSync(join(path, "dist", "out.js"), "x");
  writeFileSync(join(path, "secret.env"), "x");

  const blockedRes = remove("ignored", { safeIgnored: ["dist"] });
  assert.equal(blockedRes.status, "blocked");
  const text = blockedRes.reasons.join("\n");
  assert.match(text, /secret\.env/);
  assert.doesNotMatch(text, /dist/);
  assert.ok(existsSync(path));

  rmSync(join(path, "secret.env"));
  assert.equal(remove("ignored", { safeIgnored: ["dist/"] }).status, "ok");
  assert.equal(existsSync(path), false);
});

test("remove refuses when the pull request is not merged", () => {
  const { path } = make("unmerged");
  const res = remove("unmerged", { isMerged: () => false });
  assert.equal(res.status, "blocked");
  assert.match(res.reasons.join("\n"), /no merged pull request/);
  assert.ok(existsSync(path));
  // A failing GitHub lookup must block too, never pass.
  const broken = remove("unmerged", {
    isMerged: () => {
      throw new Error("offline");
    },
  });
  assert.equal(broken.status, "blocked");
  assert.match(broken.reasons.join("\n"), /offline/);
  assert.equal(remove("unmerged").status, "ok");
});

test("remove refuses when the registry path was changed", () => {
  const a = make("path-a");
  const b = make("path-b");
  const file = join(process.env.PDZ_HOME, "worktrees.json");
  const original = readFileSync(file, "utf8");
  const edit = (task, patch) =>
    writeFileSync(file, JSON.stringify(JSON.parse(original).map((e) => (e.task === task ? { ...e, ...patch } : e))));

  // Points outside the worktree folder: the main checkout must never be deleted.
  edit("path-a", { path: work });
  let res = remove("path-a");
  assert.equal(res.status, "blocked");
  assert.match(res.reasons.join("\n"), /inside the worktree folder/);
  assert.ok(existsSync(work));

  // Points at another task's folder: the branch no longer matches.
  edit("path-a", { path: b.path });
  res = remove("path-a");
  assert.equal(res.status, "blocked");
  assert.match(res.reasons.join("\n"), /recorded branch/);
  assert.ok(existsSync(b.path));

  // A folder that is gone is refused, not silently dropped.
  edit("path-a", { path: join(rootDir, "ghost") });
  assert.equal(remove("path-a").status, "blocked");

  writeFileSync(file, original);
  assert.equal(remove("path-a").status, "ok");
  assert.equal(remove("path-b").status, "ok");
  assert.equal(existsSync(a.path), false);
});

test("remove refuses when the branch in the folder is not the recorded one", () => {
  const { path } = make("switched");
  git(path, "switch", "-q", "-c", "something-else");
  const res = remove("switched");
  assert.equal(res.status, "blocked");
  assert.match(res.reasons.join("\n"), /recorded branch/);
  git(path, "switch", "-q", "task/switched");
  assert.equal(remove("switched").status, "ok");
});

test("dry run deletes nothing", () => {
  const { path } = make("dry");
  const res = remove("dry", { dryRun: true });
  assert.equal(res.status, "ok");
  assert.match(res.title, /dry run/);
  assert.ok(existsSync(path));
  assert.ok(registry().some((e) => e.task === "dry"));
  assert.match(git(work, "branch", "--list", "task/dry"), /task\/dry/);
  assert.equal(remove("dry").status, "ok");
});

test("remove succeeds when merged and clean: folder, branch and entry are gone", () => {
  const { path } = make("done");
  commit(path, "feature.txt", "work\n", "feature");
  const res = remove("done");
  assert.equal(res.status, "ok", JSON.stringify(res));
  assert.equal(existsSync(path), false);
  assert.equal(git(work, "branch", "--list", "task/done"), "");
  assert.equal(registry().some((e) => e.task === "done"), false);
  assert.doesNotMatch(git(work, "worktree", "list", "--porcelain"), /task\/done/);
});

test("a failed branch delete keeps the entry so a re-run can finish", () => {
  const { path, branch } = make("branch-fail");
  const lock = `${join(commonDirOf(work), "refs", "heads", ...branch.split("/"))}.lock`;
  writeFileSync(lock, "");
  let res = remove("branch-fail");
  assert.equal(res.status, "blocked", JSON.stringify(res));
  const text = `${res.title}\n${res.reasons.join("\n")}`;
  assert.match(text, /not deleted/);
  assert.ok(text.includes(branch));
  assert.equal(existsSync(path), false);
  assert.ok(registry().some((e) => e.task === "branch-fail"));
  assert.notEqual(git(work, "branch", "--list", branch), "");
  unlinkSync(lock);
  res = remove("branch-fail");
  assert.equal(res.status, "ok", JSON.stringify(res));
  assert.equal(git(work, "branch", "--list", branch), "");
  assert.equal(registry().some((e) => e.task === "branch-fail"), false);
});

test("a re-run after a failed branch delete is blocked while the pull request is unmerged", () => {
  const { path, branch } = make("branch-fail-unmerged");
  const lock = `${join(commonDirOf(work), "refs", "heads", ...branch.split("/"))}.lock`;
  writeFileSync(lock, "");
  assert.equal(remove("branch-fail-unmerged").status, "blocked");
  unlinkSync(lock);
  const res = remove("branch-fail-unmerged", { isMerged: () => false });
  assert.equal(res.status, "blocked", JSON.stringify(res));
  assert.match(res.reasons.join("\n"), /no merged pull request/);
  assert.equal(existsSync(path), false);
  assert.notEqual(git(work, "branch", "--list", branch), "");
  assert.equal(registry().find((e) => e.task === "branch-fail-unmerged").folderRemoved, true);
  assert.equal(remove("branch-fail-unmerged").status, "ok");
  assert.equal(git(work, "branch", "--list", branch), "");
  assert.equal(registry().some((e) => e.task === "branch-fail-unmerged"), false);
});

test("a re-run whose branch delete fails again keeps the entry", () => {
  const { path, branch } = make("branch-fail-again");
  const lock = `${join(commonDirOf(work), "refs", "heads", ...branch.split("/"))}.lock`;
  writeFileSync(lock, "");
  assert.equal(remove("branch-fail-again").status, "blocked");
  let res = remove("branch-fail-again");
  assert.equal(res.status, "blocked", JSON.stringify(res));
  const text = `${res.title}\n${res.reasons.join("\n")}`;
  assert.match(text, /not deleted/);
  assert.ok(text.includes(branch));
  assert.equal(existsSync(path), false);
  assert.equal(registry().find((e) => e.task === "branch-fail-again").folderRemoved, true);
  assert.notEqual(git(work, "branch", "--list", branch), "");
  unlinkSync(lock);
  res = remove("branch-fail-again");
  assert.equal(res.status, "ok", JSON.stringify(res));
  assert.equal(git(work, "branch", "--list", branch), "");
  assert.equal(registry().some((e) => e.task === "branch-fail-again"), false);
});

test("a dry run on a half-finished remove deletes nothing", () => {
  const { path, branch } = make("branch-fail-dry");
  const lock = `${join(commonDirOf(work), "refs", "heads", ...branch.split("/"))}.lock`;
  writeFileSync(lock, "");
  assert.equal(remove("branch-fail-dry").status, "blocked");
  unlinkSync(lock);
  const entryBefore = registry().find((e) => e.task === "branch-fail-dry");
  const res = remove("branch-fail-dry", { dryRun: true });
  assert.equal(res.status, "ok", JSON.stringify(res));
  assert.match(res.title, /dry run/);
  assert.match(res.lines.join("\n"), /delete {2}branch task\/branch-fail-dry/);
  assert.ok(res.lines.includes(`drop    entry ${path}`), res.lines.join("\n"));
  assert.equal(existsSync(path), false);
  assert.notEqual(git(work, "branch", "--list", branch), "");
  assert.deepEqual(registry().find((e) => e.task === "branch-fail-dry"), entryBefore);
  assert.equal(remove("branch-fail-dry").status, "ok");
  assert.equal(git(work, "branch", "--list", branch), "");
  assert.equal(registry().some((e) => e.task === "branch-fail-dry"), false);
});

test("a re-run reports the merge check as failed when the branch name does not match the task", () => {
  const { branch } = make("branch-name-mismatch");
  const lock = `${join(commonDirOf(work), "refs", "heads", ...branch.split("/"))}.lock`;
  writeFileSync(lock, "");
  assert.equal(remove("branch-name-mismatch").status, "blocked");
  const file = join(process.env.PDZ_HOME, "worktrees.json");
  const original = readFileSync(file, "utf8");
  writeFileSync(file, JSON.stringify(JSON.parse(original).map((e) => (e.task === "branch-name-mismatch" ? { ...e, branch: "task/some-other" } : e))));
  const res = remove("branch-name-mismatch", { isMerged: () => true });
  assert.equal(res.status, "blocked");
  const mergeCheck = res.checks.find((c) => c.name === "pull request is merged");
  assert.equal(mergeCheck.ok, false);
  writeFileSync(file, original);
  unlinkSync(lock);
  assert.equal(remove("branch-name-mismatch").status, "ok");
});

test("parseStatus separates changes from ignored paths", () => {
  const raw = ["?? new.txt", " M a.js", "!! dist/", "R  b.js", "old.js", ""].join("\0");
  const { changes, ignored } = parseStatus(raw);
  assert.deepEqual(ignored, ["dist/"]);
  assert.equal(changes.length, 3);
  assert.ok(changes.some((c) => c.includes("new.txt")));
});

test("a safe name without an inner slash matches at any depth, like .gitignore", () => {
  const ignored = ["backend/.venv/", "frontend/node_modules/", "backend/src/app/__pycache__/", "backend/.coverage", "backend/secret.env"];
  assert.deepEqual(unsafeIgnored(ignored, [".venv/", "node_modules/", "__pycache__/", ".coverage"]), ["backend/secret.env"]);
});

test("a safe entry with an inner slash is anchored to the repo root", () => {
  assert.deepEqual(unsafeIgnored(["backend/dist/", "frontend/dist/"], ["frontend/dist/"]), ["backend/dist/"]);
  // A trailing-slash entry names a folder, so a file of that name is not covered.
  assert.deepEqual(unsafeIgnored(["src/dist"], ["dist/"]), ["src/dist"]);
  // A leading slash, as in .gitignore, means the root only.
  assert.deepEqual(unsafeIgnored(["backend/dist/", "dist/"], ["/dist/"]), ["backend/dist/"]);
  assert.deepEqual(unsafeIgnored(["backend/dist/", "dist/"], ["./dist/"]), ["backend/dist/"]);
});

// Dependency installs hold links to folders outside the worktree. Removal must unlink them and
// never delete through them. Junctions need no privilege on Windows; elsewhere a plain symlink does.
const linkType = process.platform === "win32" ? "junction" : "dir";
// Split so that tools which skip any text naming this folder do not skip this file.
const DEPS = "node" + "_modules";

function outsideFolder(name) {
  const dir = join(tmp, name);
  mkdirSync(join(dir, "deep"), { recursive: true });
  writeFileSync(join(dir, "sentinel.txt"), "keep me");
  writeFileSync(join(dir, "deep", "inner.txt"), "keep me too");
  return dir;
}

function withDeps(task, outside) {
  const { path } = make(task);
  writeFileSync(join(path, ".gitignore"), `${DEPS}/\n`);
  git(path, "add", ".gitignore");
  git(path, "commit", "-q", "-m", "ignore deps");
  mkdirSync(join(path, DEPS, "pkg"), { recursive: true });
  writeFileSync(join(path, DEPS, "pkg", "index.js"), "x");
  writeFileSync(join(path, DEPS, ".package-lock.json"), "{}"); // the marker that makes it an install
  symlinkSync(outside, join(path, DEPS, "store-link"), linkType);
  return path;
}

const kept = (outside) => existsSync(join(outside, "sentinel.txt")) && existsSync(join(outside, "deep", "inner.txt"));

// What a remove that died halfway leaves: the folder, but no record of it in git.
function makeGitForget(task, path) {
  git(work, "worktree", "unlock", path);
  rmSync(join(commonDirOf(work), "worktrees", task), { recursive: true, force: true });
  assert.doesNotMatch(git(work, "worktree", "list", "--porcelain"), new RegExp(`/${task}\\b`));
  assert.ok(existsSync(path));
}

test("remove unlinks a link in the dependency folder and leaves its target alone", () => {
  const outside = outsideFolder("outside-a");
  const path = withDeps("linked", outside);
  const res = remove("linked", { safeIgnored: [`${DEPS}/`] });
  assert.equal(res.status, "ok", JSON.stringify(res));
  assert.equal(existsSync(path), false);
  assert.ok(kept(outside), "files behind the link must survive");
  assert.equal(registry().some((e) => e.task === "linked"), false);
});

test("a half-removed folder that git forgot is finished, links included", () => {
  const outside = outsideFolder("outside-b");
  const path = withDeps("half", outside);
  makeGitForget("half", path);

  const res = remove("half", { safeIgnored: [`${DEPS}/`] });
  assert.equal(res.status, "ok", JSON.stringify(res));
  assert.equal(existsSync(path), false);
  assert.ok(kept(outside));
  assert.equal(git(work, "branch", "--list", "task/half"), "");
  assert.equal(registry().some((e) => e.task === "half"), false);
});

test("a half-removed folder is not finished while its pull request is unmerged", () => {
  const { path } = make("half-unmerged");
  makeGitForget("half-unmerged", path);
  const res = remove("half-unmerged", { isMerged: () => false });
  assert.equal(res.status, "blocked");
  assert.match(res.reasons.join("\n"), /no merged pull request/);
  assert.ok(existsSync(path));
  assert.equal(remove("half-unmerged").status, "ok");
});

test("safe ignored folders do not cover Unix filenames containing backslashes", (t) => {
  if (process.platform === "win32") return t.skip("backslash is a path separator on Windows");
  const { path } = make("literal-backslash");
  writeFileSync(join(path, ".gitignore"), "*personal.txt\n");
  git(path, "add", ".gitignore");
  git(path, "commit", "-q", "-m", "ignore personal notes");
  const personal = join(path, "notes\\node_modules\\personal.txt");
  writeFileSync(personal, "keep this file\n");
  const res = remove("literal-backslash", { safeIgnored: ["node_modules/"] });
  assert.equal(res.status, "blocked");
  assert.ok(existsSync(personal));
  rmSync(personal);
  assert.equal(remove("literal-backslash", { safeIgnored: ["node_modules/"] }).status, "ok");
});

test("a reused branch is not removed when its current tip differs from the merged pull request", () => {
  const { path, branch } = make("orphan-advanced");
  makeGitForget("orphan-advanced", path);
  const mergedHead = git(work, "rev-parse", `refs/heads/${branch}`);
  git(work, "switch", "-q", branch);
  git(work, "-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "--allow-empty", "-q", "-m", "advance after merge");
  git(work, "switch", "-q", "main");
  const res = remove("orphan-advanced", { isMerged: (_branch, head) => head === mergedHead });
  assert.equal(res.status, "blocked");
  assert.match(res.reasons.join("\n"), /no merged pull request/);
  assert.ok(existsSync(path));
  assert.notEqual(git(work, "rev-parse", `refs/heads/${branch}`), mergedHead);
  // Restore the branch tip so the normal cleanup fixture can be removed safely.
  git(work, "update-ref", `refs/heads/${branch}`, mergedHead);
  assert.equal(remove("orphan-advanced").status, "ok");
});

test("a half-removed folder is refused when the recorded path leaves the worktree folder", () => {
  const outside = outsideFolder("outside-c");
  const { path } = make("half-escape");
  makeGitForget("half-escape", path);
  const file = join(process.env.PDZ_HOME, "worktrees.json");
  const original = readFileSync(file, "utf8");
  writeFileSync(file, JSON.stringify(JSON.parse(original).map((e) => (e.task === "half-escape" ? { ...e, path: outside } : e))));
  const res = remove("half-escape");
  assert.equal(res.status, "blocked");
  assert.match(res.reasons.join("\n"), /inside the worktree folder/);
  assert.ok(kept(outside));
  writeFileSync(file, original);
  assert.equal(remove("half-escape").status, "ok");
});

test("a half-removed folder with its own .git folder is refused", () => {
  const { path } = make("orphan-repo");
  makeGitForget("orphan-repo", path);
  rmSync(join(path, ".git"), { force: true });
  mkdirSync(join(path, ".git"));
  writeFileSync(join(path, ".git", "HEAD"), "ref: refs/heads/main\n");
  const res = remove("orphan-repo");
  assert.equal(res.status, "blocked");
  assert.match(res.reasons.join("\n"), /\.git is a folder/);
  assert.ok(existsSync(path));
  rmSync(join(path, ".git"), { recursive: true, force: true });
  assert.equal(remove("orphan-repo").status, "ok");
});

test("a malformed .git pointer is refused, while an absent pointer is safe", () => {
  const { path } = make("orphan-bad-pointer");
  makeGitForget("orphan-bad-pointer", path);
  rmSync(join(path, ".git"), { force: true });
  writeFileSync(join(path, ".git"), "not a worktree pointer\n");
  let res = remove("orphan-bad-pointer");
  assert.equal(res.status, "blocked");
  assert.match(res.reasons.join("\n"), /\.git is not a valid worktree pointer/);
  assert.ok(existsSync(path));
  writeFileSync(join(path, ".git"), "gitdir: missing\0admin\n");
  res = remove("orphan-bad-pointer");
  assert.equal(res.status, "blocked");
  assert.match(res.reasons.join("\n"), /\.git is not a valid worktree pointer/);
  assert.ok(existsSync(path));
  rmSync(join(path, ".git"));
  assert.equal(remove("orphan-bad-pointer").status, "ok");
});

test("a half-removed folder with an extra or changed file is refused", () => {
  const { path } = make("orphan-dirty");
  makeGitForget("orphan-dirty", path);
  writeFileSync(join(path, "notes.txt"), "unsaved work");
  let res = remove("orphan-dirty");
  assert.equal(res.status, "blocked");
  assert.match(res.reasons.join("\n"), /notes\.txt is not a file of task\/orphan-dirty/);
  rmSync(join(path, "notes.txt"));

  writeFileSync(join(path, "README.md"), "edited\n");
  res = remove("orphan-dirty");
  assert.equal(res.status, "blocked");
  assert.match(res.reasons.join("\n"), /README\.md differs/);
  assert.ok(existsSync(path));

  // A tracked file that is missing is fine: git had already started deleting.
  rmSync(join(path, "README.md"));
  assert.equal(remove("orphan-dirty").status, "ok");
  assert.equal(existsSync(path), false);
});

test("a half-removed folder never excuses a file by a safe-ignored name like dist or build", () => {
  const { path } = make("orphan-names");
  mkdirSync(join(path, "dist"));
  writeFileSync(join(path, "dist", "x.js"), "built\n");
  git(path, "add", "-f", "dist/x.js");
  git(path, "commit", "-q", "-m", "track a build file");
  makeGitForget("orphan-names", path);
  const safe = ["dist/", "build/"];
  const reasons = (res) => res.reasons.join("\n");

  writeFileSync(join(path, "dist", "x.js"), "edited\n");
  let res = remove("orphan-names", { safeIgnored: safe });
  assert.equal(res.status, "blocked");
  assert.match(reasons(res), /dist\/x\.js differs/);
  assert.match(reasons(res), /by hand/);
  writeFileSync(join(path, "dist", "x.js"), "built\n");

  mkdirSync(join(path, "build"));
  writeFileSync(join(path, "build", "n.txt"), "new");
  res = remove("orphan-names", { safeIgnored: safe });
  assert.equal(res.status, "blocked");
  assert.match(reasons(res), /build\/n\.txt is not a file/);
  rmSync(join(path, "build"), { recursive: true });

  mkdirSync(join(path, "src", "dist"), { recursive: true });
  writeFileSync(join(path, "src", "dist", "n.txt"), "new");
  res = remove("orphan-names", { safeIgnored: safe });
  assert.equal(res.status, "blocked");
  assert.match(reasons(res), /src\/dist\/n\.txt is not a file/);
  assert.ok(existsSync(join(path, "src", "dist", "n.txt")));
  rmSync(join(path, "src"), { recursive: true });

  assert.equal(remove("orphan-names", { safeIgnored: safe }).status, "ok");
  assert.equal(existsSync(path), false);
});

// Makes an orphan whose branch also tracks the given files; returns its path.
function orphanWith(task, files) {
  const { path } = make(task);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(path, name, ".."), { recursive: true });
    writeFileSync(join(path, name), text);
    git(path, "add", "-f", name);
  }
  if (Object.keys(files).length) git(path, "commit", "-q", "-m", "track files");
  makeGitForget(task, path);
  return path;
}
const why = (res) => res.reasons.join("\n");

test("a half-removed folder with submodule content is refused; an empty one is fine", () => {
  const { path } = make("orphan-sub");
  git(path, "update-index", "--add", "--cacheinfo", `160000,${git(path, "rev-parse", "HEAD")},sub`);
  git(path, "commit", "-q", "-m", "add a submodule entry");
  makeGitForget("orphan-sub", path);
  mkdirSync(join(path, "sub"));
  writeFileSync(join(path, "sub", "wip.txt"), "uncommitted submodule work");
  const res = remove("orphan-sub");
  assert.equal(res.status, "blocked");
  assert.match(why(res), /sub is a submodule folder with content; nothing in it was compared/);
  assert.ok(existsSync(join(path, "sub", "wip.txt")));
  rmSync(join(path, "sub", "wip.txt"));
  assert.equal(remove("orphan-sub").status, "ok");
  assert.equal(existsSync(path), false);
});

test("a marked dependency folder that is itself a submodule is never exempt", () => {
  const { path } = make("orphan-sub-venv");
  git(path, "update-index", "--add", "--cacheinfo", `160000,${git(path, "rev-parse", "HEAD")},venv`);
  git(path, "commit", "-q", "-m", "add a marked dependency submodule");
  makeGitForget("orphan-sub-venv", path);
  mkdirSync(join(path, "venv"));
  writeFileSync(join(path, "venv", "pyvenv.cfg"), "home = python\n");
  writeFileSync(join(path, "venv", "uncommitted.txt"), "keep me\n");
  const res = remove("orphan-sub-venv");
  assert.equal(res.status, "blocked");
  assert.match(why(res), /venv is a submodule folder with content/);
  assert.ok(existsSync(join(path, "venv", "uncommitted.txt")));
  rmSync(join(path, "venv"), { recursive: true });
  assert.equal(remove("orphan-sub-venv").status, "ok");
});

test("a dependency folder with tracked files is not exempt when its ancestor casing changes", () => {
  const path = orphanWith("orphan-case-dep", {
    "Vendor/node_modules/.package-lock.json": "{}\n",
    "Vendor/node_modules/plugin.js": "tracked\n",
  });
  const original = join(path, "Vendor");
  const differentlyCased = join(path, "vendor");
  const intermediate = join(path, "vendor-temp");
  renameSync(original, intermediate);
  renameSync(intermediate, differentlyCased);
  writeFileSync(join(differentlyCased, "node_modules", "plugin.js"), "uncommitted edit\n");
  let res = remove("orphan-case-dep");
  assert.equal(res.status, "blocked");
  assert.ok(existsSync(join(differentlyCased, "node_modules", "plugin.js")));
  writeFileSync(join(differentlyCased, "node_modules", "plugin.js"), "tracked\n");
  renameSync(differentlyCased, intermediate);
  renameSync(intermediate, original);
  res = remove("orphan-case-dep");
  assert.equal(res.status, "ok");
});

test("a tracked dependency-name symlink is compared before it can be unlinked", (t) => {
  const probe = join(tmp, "symlink-probe");
  try {
    symlinkSync("target", probe);
  } catch {
    return t.skip("this system cannot create symlinks");
  }
  unlinkSync(probe);
  const { path } = make("orphan-link-venv");
  const link = join(path, "venv");
  symlinkSync("old-target", link);
  git(path, "add", "venv");
  git(path, "commit", "-q", "-m", "track dependency-name symlink");
  makeGitForget("orphan-link-venv", path);
  unlinkSync(link);
  symlinkSync("new-target", link);
  let res = remove("orphan-link-venv");
  assert.equal(res.status, "blocked");
  assert.match(why(res), /venv differs from task\/orphan-link-venv/);
  assert.ok(lstatSync(link).isSymbolicLink());
  unlinkSync(link);
  symlinkSync("old-target", link);
  res = remove("orphan-link-venv");
  assert.equal(res.status, "ok");
});

test("a tracked dependency symlink replaced by a file is refused", (t) => {
  const probe = join(tmp, "symlink-probe-type");
  try {
    symlinkSync("target", probe);
  } catch {
    return t.skip("this system cannot create symlinks");
  }
  unlinkSync(probe);
  const { path } = make("orphan-link-type");
  const link = join(path, "venv");
  symlinkSync("old-target", link);
  git(path, "add", "venv");
  git(path, "commit", "-q", "-m", "track dependency symlink type");
  makeGitForget("orphan-link-type", path);
  unlinkSync(link);
  writeFileSync(link, "old-target");
  let res = remove("orphan-link-type");
  assert.equal(res.status, "blocked");
  assert.match(why(res), /venv differs from task\/orphan-link-type \(file type\)/);
  assert.ok(lstatSync(link).isFile());
  unlinkSync(link);
  symlinkSync("old-target", link);
  res = remove("orphan-link-type");
  assert.equal(res.status, "ok");
});

test("a tracked dependency symlink with a case-changed ancestor is not exempt", (t) => {
  const probe = join(tmp, "symlink-probe-case");
  try {
    symlinkSync("target", probe);
  } catch {
    return t.skip("this system cannot create symlinks");
  }
  unlinkSync(probe);
  const { path } = make("orphan-case-link");
  const original = join(path, "Vendor");
  mkdirSync(original);
  const link = join(original, "venv");
  symlinkSync("old-target", link);
  git(path, "add", "Vendor/venv");
  git(path, "commit", "-q", "-m", "track case-sensitive dependency symlink");
  makeGitForget("orphan-case-link", path);
  const intermediate = join(path, "vendor-temp");
  const differentlyCased = join(path, "vendor");
  renameSync(original, intermediate);
  renameSync(intermediate, differentlyCased);
  const renamedLink = join(differentlyCased, "venv");
  unlinkSync(renamedLink);
  symlinkSync("new-target", renamedLink);
  const res = remove("orphan-case-link");
  assert.equal(res.status, "blocked");
  assert.match(why(res), /vendor\/venv is not a file of task\/orphan-case-link/);
  assert.ok(lstatSync(renamedLink).isSymbolicLink());
});

test("only marked dependency folders are exempt", () => {
  const path = orphanWith("orphan-marks", {});
  const put = (rel, text = "x") => {
    mkdirSync(join(path, rel, ".."), { recursive: true });
    writeFileSync(join(path, rel), text);
  };
  put("venv/notes.txt");
  let res = remove("orphan-marks");
  assert.match(why(res), /venv\/notes\.txt is not a file/);
  put("venv/pyvenv.cfg");
  put(`src/${DEPS}/deep/my-patch.js`);
  res = remove("orphan-marks");
  assert.equal(res.status, "blocked");
  assert.match(why(res), new RegExp(`src/${DEPS}/deep/my-patch\\.js is not a file`));
  assert.doesNotMatch(why(res), /venv\//);
  rmSync(join(path, "src"), { recursive: true });
  put(`${DEPS}/.pnpm/junk.js`);
  put("pkg/__pycache__/a.pyc");
  assert.equal(remove("orphan-marks").status, "ok");
  assert.equal(existsSync(path), false);
});

test("a __pycache__ folder with anything but compiled files is compared", () => {
  const path = orphanWith("orphan-pyc", {});
  mkdirSync(join(path, "__pycache__"));
  writeFileSync(join(path, "__pycache__", "a.pyc"), "x");
  writeFileSync(join(path, "__pycache__", "mine.txt"), "x");
  const res = remove("orphan-pyc");
  assert.equal(res.status, "blocked");
  assert.match(why(res), /__pycache__\/mine\.txt is not a file/);
  rmSync(join(path, "__pycache__", "mine.txt"));
  assert.equal(remove("orphan-pyc").status, "ok");
});

test("a marked dependency folder that git tracks is compared like any other folder", () => {
  const path = orphanWith("orphan-tracked-dep", { [`vendor/${DEPS}/.bin/a`]: "tracked\n", [`vendor/${DEPS}/.package-lock.json`]: "{}" });
  writeFileSync(join(path, "vendor", DEPS, "MYNOTES.js"), "my own work");
  let res = remove("orphan-tracked-dep");
  assert.equal(res.status, "blocked");
  assert.match(why(res), new RegExp(`vendor/${DEPS}/MYNOTES\\.js is not a file`));
  rmSync(join(path, "vendor", DEPS, "MYNOTES.js"));
  writeFileSync(join(path, "vendor", DEPS, ".bin", "a"), "edited\n");
  res = remove("orphan-tracked-dep");
  assert.equal(res.status, "blocked");
  assert.match(why(res), new RegExp(`vendor/${DEPS}/\\.bin/a differs`));
  writeFileSync(join(path, "vendor", DEPS, ".bin", "a"), "tracked\n");
  assert.equal(remove("orphan-tracked-dep").status, "ok");
});

test("an uncommitted chmod blocks a half-removed folder", (t) => {
  if (process.platform === "win32") return t.skip("Windows has no executable bit");
  const path = orphanWith("orphan-chmod", { "run.sh": "echo\n" });
  chmodSync(join(path, "run.sh"), 0o755);
  const res = remove("orphan-chmod");
  assert.equal(res.status, "blocked");
  assert.match(why(res), /run\.sh differs .*executable bit/);
  chmodSync(join(path, "run.sh"), 0o644);
  assert.equal(remove("orphan-chmod").status, "ok");
});

test("line endings alone are tolerated, a real edit with them is not, and binary files get no pass", () => {
  const path = orphanWith("orphan-eol", { "lf.txt": "a\nb\n", "bin.dat": "a\nb\0\n" });
  writeFileSync(join(path, "lf.txt"), "a\r\nb\r\n");
  writeFileSync(join(path, "bin.dat"), "a\r\nb\0\r\n");
  let res = remove("orphan-eol");
  assert.equal(res.status, "blocked");
  assert.match(why(res), /bin\.dat differs/);
  assert.doesNotMatch(why(res), /lf\.txt/);
  writeFileSync(join(path, "bin.dat"), "a\nb\0\n");
  writeFileSync(join(path, "lf.txt"), "a\r\nB\r\n");
  res = remove("orphan-eol");
  assert.equal(res.status, "blocked");
  assert.match(why(res), /lf\.txt differs/);
  writeFileSync(join(path, "lf.txt"), "a\r\nb\r\n");
  assert.equal(remove("orphan-eol").status, "ok");
});

test("names with a space or unicode are compared like any other", () => {
  const path = orphanWith("orphan-names-odd", { "my file.txt": "one\n", "café/naïve.txt": "two\n" });
  writeFileSync(join(path, "café", "naïve.txt"), "changed\n");
  const res = remove("orphan-names-odd");
  assert.equal(res.status, "blocked");
  assert.match(why(res), /naïve\.txt differs/);
  assert.doesNotMatch(why(res), /my file/);
  writeFileSync(join(path, "café", "naïve.txt"), "two\n");
  assert.equal(remove("orphan-names-odd").status, "ok");
  assert.equal(existsSync(path), false);
});

test("a half-removed folder compares a tracked symlink by its target", (t) => {
  const { path } = make("orphan-symlink");
  try {
    symlinkSync("README.md", join(path, "readme-link"), "file");
  } catch (e) {
    t.skip(`this system cannot create symlinks here: ${e.code}`);
    assert.equal(remove("orphan-symlink").status, "ok");
    return;
  }
  git(path, "add", "readme-link");
  if (!/^120000/.test(git(path, "ls-files", "-s", "readme-link"))) {
    t.skip("git is not storing symlinks as links on this system");
    rmSync(join(path, "readme-link"));
    git(path, "reset", "-q");
    assert.equal(remove("orphan-symlink").status, "ok");
    return;
  }
  git(path, "commit", "-q", "-m", "add a link");
  makeGitForget("orphan-symlink", path);
  rmSync(join(path, "readme-link"));
  symlinkSync("elsewhere.md", join(path, "readme-link"), "file");
  const res = remove("orphan-symlink");
  assert.equal(res.status, "blocked");
  assert.match(res.reasons.join("\n"), /readme-link differs/);
  rmSync(join(path, "readme-link"));
  symlinkSync("README.md", join(path, "readme-link"), "file");
  assert.equal(remove("orphan-symlink").status, "ok");
  assert.equal(existsSync(path), false);
});

test("a half-removed folder whose relative gitdir still exists is refused", () => {
  const { path } = make("orphan-live");
  const gitdir = join(commonDirOf(work), "worktrees", "orphan-live");
  git(work, "worktree", "unlock", path);
  rmSync(join(path, ".git"), { force: true });
  writeFileSync(join(path, ".git"), "gitdir: ./inner-gitdir\n");
  mkdirSync(join(path, "inner-gitdir"));
  // Make git forget it by hiding its record, so only the .git file could tell it is alive.
  rmSync(gitdir, { recursive: true, force: true });
  const res = remove("orphan-live");
  assert.equal(res.status, "blocked");
  assert.match(res.reasons.join("\n"), /still exists/);
  assert.ok(existsSync(path));
  rmSync(join(path, "inner-gitdir"), { recursive: true });
  assert.equal(remove("orphan-live").status, "ok");
});

test("a half-removed folder is refused when its branch is gone", () => {
  const { path } = make("orphan-nobranch");
  makeGitForget("orphan-nobranch", path);
  git(work, "branch", "-D", "task/orphan-nobranch");
  const res = remove("orphan-nobranch");
  assert.equal(res.status, "blocked");
  assert.match(res.reasons.join("\n"), /gone locally/);
  assert.ok(existsSync(path));
  git(work, "branch", "task/orphan-nobranch", "origin/main");
  const again = remove("orphan-nobranch");
  assert.equal(again.status, "ok", JSON.stringify(again));
});

test("a dry run on a half-removed folder says what it would delete and deletes nothing", () => {
  const outside = outsideFolder("outside-e");
  const path = withDeps("orphan-dry", outside);
  makeGitForget("orphan-dry", path);
  const res = remove("orphan-dry", { dryRun: true, safeIgnored: [`${DEPS}/`] });
  assert.equal(res.status, "ok", JSON.stringify(res));
  assert.match(res.title, /would finish deleting/);
  assert.match(res.lines.join("\n"), /delete .*orphan-dry/);
  assert.match(res.lines.join("\n"), /delete {2}branch task\/orphan-dry/);
  assert.ok(existsSync(path) && existsSync(join(path, DEPS)));
  assert.ok(kept(outside));
  assert.ok(registry().some((e) => e.task === "orphan-dry"));
  assert.equal(remove("orphan-dry", { safeIgnored: [`${DEPS}/`] }).status, "ok");
});

test("remove unlinks a safe-ignored entry that is itself a link", () => {
  const outside = outsideFolder("outside-f");
  const { path } = make("self-link");
  writeFileSync(join(path, ".gitignore"), `${DEPS}\n`); // no slash, so a link matches too
  git(path, "add", ".gitignore");
  git(path, "commit", "-q", "-m", "ignore deps");
  symlinkSync(outside, join(path, DEPS), linkType);
  const res = remove("self-link", { safeIgnored: [DEPS] });
  assert.equal(res.status, "ok", JSON.stringify(res));
  assert.equal(existsSync(path), false);
  assert.ok(kept(outside));
});

test("removeTree given a link with a trailing separator unlinks it and keeps the target", () => {
  const outside = outsideFolder("outside-g");
  const link = join(rootDir, "link-g");
  symlinkSync(outside, link, linkType);
  removeTree(`${link}/`, rootDir);
  assert.equal(existsSync(link), false);
  assert.ok(kept(outside));
});

test("removeTree keeps a Unix sibling whose name ends in a backslash", (t) => {
  if (process.platform === "win32") return t.skip("backslash is a path separator on Windows");
  const literal = join(rootDir, "tree-backslash\\");
  const sibling = join(rootDir, "tree-backslash");
  mkdirSync(literal, { recursive: true });
  mkdirSync(sibling, { recursive: true });
  writeFileSync(join(literal, "target.txt"), "target\n");
  writeFileSync(join(sibling, "sibling.txt"), "keep\n");
  removeTree(literal, rootDir);
  assert.equal(existsSync(literal), false);
  assert.ok(existsSync(join(sibling, "sibling.txt")));
});

test("removeTree unlinks links without entering them and refuses a target outside the root", () => {
  const outside = outsideFolder("outside-d");
  const inner = join(rootDir, "tree-d");
  mkdirSync(join(inner, "a"), { recursive: true });
  writeFileSync(join(inner, "a", "f.txt"), "x");
  symlinkSync(outside, join(inner, "a", "link"), linkType);
  symlinkSync(outside, join(inner, "top-link"), linkType);
  removeTree(inner, rootDir);
  assert.equal(existsSync(inner), false);
  assert.ok(kept(outside));

  assert.throws(() => removeTree(outside, rootDir), /outside/);
  assert.ok(kept(outside));
  // A link to it, given as the target itself, is only unlinked.
  const alias = join(rootDir, "alias-d");
  symlinkSync(outside, alias, linkType);
  removeTree(alias, rootDir);
  assert.equal(existsSync(alias), false);
  assert.ok(kept(outside));

  const parentAlias = join(rootDir, "parent-alias-d");
  symlinkSync(outside, parentAlias, linkType);
  const nestedAlias = join(outside, "nested-alias");
  symlinkSync(outsideFolder("outside-nested"), nestedAlias, linkType);
  assert.throws(() => removeTree(join(parentAlias, "nested-alias"), rootDir), /outside/);
  assert.ok(lstatSync(nestedAlias).isSymbolicLink());
});

test("glob and negated safe entries cover nothing", () => {
  const ignored = ["a.pyc", "build/x/", "dist/"];
  assert.deepEqual(unsafeIgnored(ignored, ["*.pyc", "build/*", "**/dist/", "!dist/"]), ignored);
});

test("unsafeIgnored matches folder prefixes only", () => {
  assert.deepEqual(unsafeIgnored(["dist/", "dist/a.js", "distant/x"], ["dist"]), ["distant/x"]);
  assert.deepEqual(unsafeIgnored(["build/"], ["dist", "build/"]), []);
  assert.deepEqual(unsafeIgnored(["a.env"], []), ["a.env"]);
});
