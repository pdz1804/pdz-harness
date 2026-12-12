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
