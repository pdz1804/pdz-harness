import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { run } from "./cli.mjs";

// Personal values (co-author line, footer, private words, review bot) live here, never in a repo.
export const pdzHome = () => process.env.PDZ_HOME || join(homedir(), ".pdz");

function readJson(file, fallback) {
  if (!existsSync(file)) return fallback;
  return JSON.parse(readFileSync(file, "utf8"));
}

export const userSettings = () => readJson(join(pdzHome(), "settings.json"), {});

export function repoRoot(cwd = process.cwd()) {
  const r = run("git", ["rev-parse", "--show-toplevel"], { cwd });
  if (r.code !== 0) throw new Error(`not inside a git repo: ${cwd}`);
  return r.out.trim();
}

export const repoConfig = (root) => readJson(join(root, ".pdz", "config.json"), null);

const MODES = ["files", "github"];

// A typo here would silently turn off the merge gate, so every odd value throws instead of picking a mode.
// Only a missing config, or one with neither key, means files.
export function trackerOf(config) {
  const has = (k) => config != null && Object.hasOwn(config, k);
  let fromNew;
  let fromOld;
  if (has("tracker")) {
    if (!MODES.includes(config.tracker)) throw new Error(`.pdz/config.json: "tracker" must be exactly "files" or "github", not ${JSON.stringify(config.tracker)}`);
    fromNew = config.tracker;
  }
  if (has("tracking")) {
    if (typeof config.tracking !== "boolean") throw new Error(`.pdz/config.json: "tracking" must be true or false, not ${JSON.stringify(config.tracking)}; use "tracker" instead`);
    fromOld = config.tracking ? "github" : "files";
  }
  if (fromNew && fromOld && fromNew !== fromOld) throw new Error(`.pdz/config.json: "tracker" is "${fromNew}" but "tracking" is ${config.tracking}: remove the old "tracking" key`);
  return fromNew ?? fromOld ?? "files";
}
