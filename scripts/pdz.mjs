#!/usr/bin/env node
import { EXIT, runMain } from "./lib/cli.mjs";

const COMMANDS = {
  approvals: "Record, list or check the owner's standing approvals for release and login steps",
  "commit-msg": "Check a commit message: format, no tool attribution, no private data",
  install: "Install, upgrade, uninstall or show the pdz skills for Claude Code and Codex",
  "merge-gate": "Say whether a pull request may be merged",
  mine: "Count repeated flows in your agent history, then lint, install or purge what it found",
  page: "Build a reading page from Markdown, or check a page in light, dark and phone width",
  "post-comment": "Post a comment from a file and re-read it to confirm GitHub kept it byte for byte",
  "post-review": "Post a review with line comments to a pull request",
  "private-check": "Refuse secrets, home folders and private words",
  "release-notes": "Print a release notes body without front matter and with tag links",
  "repo-check": "List what a repo is missing from the standard",
  "skill-check": "Check skill names, sizes, links and action owners",
  track: "Report and check a plan's task state from files and git, or track it as GitHub issues, milestones and a board; publish writes the state table to a milestone",
  worktree: "Create, list or remove task worktrees safely",
};

async function main(argv) {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === "help" || cmd === "--help" || !COMMANDS[cmd]) {
    const width = Math.max(...Object.keys(COMMANDS).map((k) => k.length));
    process.stdout.write("Usage: node scripts/pdz.mjs <command> [options]\n\n");
    for (const [k, v] of Object.entries(COMMANDS)) process.stdout.write(`  ${k.padEnd(width)}  ${v}\n`);
    return cmd && cmd !== "help" && cmd !== "--help" ? EXIT.USAGE : EXIT.OK;
  }
  const mod = await import(`./${cmd}.mjs`);
  return mod.main(rest);
}

runMain(import.meta.url, main);
