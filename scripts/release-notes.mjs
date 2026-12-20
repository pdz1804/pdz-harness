import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { EXIT, makeGh, runMain } from "./lib/cli.mjs";
import { parseFrontMatter } from "./lib/frontmatter.mjs";
import { repoRoot } from "./lib/settings.mjs";

const VERSION = /^v\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
const SLUG = /^[\w.-]+\/[\w.-]+$/;
const SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const NOTES_DIR = "docs/releases";

// A tag URL must point at the tagged tree, not a branch, so the path is resolved as if from the notes file and kept inside the repo.
export function tagUrl(repo, tag, target, base = NOTES_DIR) {
  if (!target || target.startsWith("#") || target.startsWith("//") || SCHEME.test(target)) return null;
  const cut = target.search(/[?#]/);
  const rawPath = cut === -1 ? target : target.slice(0, cut);
  const suffix = cut === -1 ? "" : target.slice(cut);
  if (!rawPath) return null;
  const parts = rawPath.startsWith("/") ? [] : base.split("/");
  for (const segment of rawPath.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (!parts.length) throw new Error(`link "${target}" leaves the repository`);
      parts.pop();
    } else {
      parts.push(segment);
    }
  }
  if (!parts.length) throw new Error(`link "${target}" does not name a file in the repository`);
  return `https://github.com/${repo}/blob/${tag}/${parts.join("/")}${suffix}`;
}

function rewriteLinks(line, repo, tag) {
  const rewrite = (target) => tagUrl(repo, tag, target) ?? target;
  const inline = line.replace(/(!?\[[^\]]*\]\(\s*)(<[^>]*>|[^\s)]+)([^)]*\))/g, (all, open, target, rest) => {
    if (target.startsWith("<") && target.endsWith(">")) return `${open}<${rewrite(target.slice(1, -1))}>${rest}`;
    return `${open}${rewrite(target)}${rest}`;
  });
  const ref = /^(\s{0,3}\[[^\]]+\]:\s*)(<[^>]*>|\S+)(.*)$/.exec(inline);
  if (!ref) return inline;
  const [, open, target, rest] = ref;
  if (target.startsWith("<") && target.endsWith(">")) return `${open}<${rewrite(target.slice(1, -1))}>${rest}`;
  return `${open}${rewrite(target)}${rest}`;
}

export function transformBody(body, { repo, tag }) {
  let fence = null;
  const out = [];
  for (const raw of body.split(/(?<=\n)/)) {
    const line = raw.replace(/\r?\n$/, "");
    const opening = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      if (/^\s{0,3}(`{3,}|~{3,})\s*$/.test(line) && opening[1][0] === fence[0] && opening[1].length >= fence.length) fence = null;
      out.push(raw);
      continue;
    }
    if (opening) {
      fence = opening[1];
      out.push(raw);
      continue;
    }
    const eol = raw.slice(line.length);
    out.push(rewriteLinks(line, repo, tag) + eol);
  }
  return out.join("");
}

export function renderReleaseNotes(text, { repo, tag }) {
  if (!SLUG.test(repo ?? "")) throw new Error(`repository must be owner/name, not ${JSON.stringify(repo)}`);
  if (!VERSION.test(tag ?? "")) throw new Error(`tag must look like vX.Y.Z, not ${JSON.stringify(tag)}`);
  const { body } = parseFrontMatter(text);
  return transformBody(body, { repo, tag });
}

export function readReleaseNotes({ root, tag, repo }) {
  if (!SLUG.test(repo ?? "")) throw new Error(`repository must be owner/name, not ${JSON.stringify(repo)}`);
  if (!VERSION.test(tag ?? "")) throw new Error(`tag must look like vX.Y.Z, not ${JSON.stringify(tag)}`);
  const rel = `${NOTES_DIR}/${tag}.md`;
  const file = join(root, ...rel.split("/"));
  if (!existsSync(file)) throw new Error(`release notes file not found: ${rel}`);
  return renderReleaseNotes(readFileSync(file, "utf8"), { repo, tag });
}

export function resolveRepo(gh, repo) {
  if (repo !== undefined) {
    if (!SLUG.test(repo)) throw new Error(`--repo must be owner/name, not ${JSON.stringify(repo)}`);
    return repo;
  }
  const slug = gh.text(["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"]).trim();
  if (!SLUG.test(slug)) throw new Error(`could not read the repository from the git remote; pass --repo owner/name`);
  return slug;
}

export async function main(argv, deps = {}) {
  let values;
  let positionals;
  try {
    ({ values, positionals } = parseArgs({
      args: argv,
      options: { repo: { type: "string" } },
      allowPositionals: true,
    }));
  } catch (e) {
    process.stderr.write(`${e.message}\n`);
    return EXIT.USAGE;
  }
  const tag = positionals[0];
  if (positionals.length !== 1 || !VERSION.test(tag ?? "")) {
    process.stderr.write("Usage: release-notes vX.Y.Z [--repo owner/name]\n");
    return EXIT.USAGE;
  }
  try {
    const gh = deps.gh ?? makeGh();
    const repo = resolveRepo(gh, values.repo);
    const root = deps.root ?? repoRoot();
    process.stdout.write(readReleaseNotes({ root, tag, repo }));
    return EXIT.OK;
  } catch (e) {
    process.stderr.write(`${e.message}\n`);
    return EXIT.USAGE;
  }
}

runMain(import.meta.url, main);
