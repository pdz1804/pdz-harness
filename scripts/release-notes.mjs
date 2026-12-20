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

function protectCodeSpans(line) {
  const spans = [];
  let masked = "";
  let i = 0;
  let start = 0;
  while (i < line.length) {
    if (line[i] !== "`") {
      i++;
      continue;
    }
    let runEnd = i;
    while (line[runEnd] === "`") runEnd++;
    const length = runEnd - i;
    let close = runEnd;
    while (close < line.length) {
      if (line[close] !== "`") {
        close++;
        continue;
      }
      let end = close;
      while (line[end] === "`") end++;
      if (end - close === length) break;
      close = end;
    }
    if (close >= line.length) {
      i = runEnd;
      continue;
    }
    masked += `${line.slice(start, i)}\uE000${spans.length}\uE001`;
    spans.push(line.slice(i, close + length));
    i = close + length;
    start = i;
  }
  return { masked: masked + line.slice(start), spans };
}

function rewriteMarkdown(line, repo, tag) {
  const rewrite = (target) => {
    if (target.startsWith("<") && target.endsWith(">")) {
      const inner = target.slice(1, -1);
      return `<${tagUrl(repo, tag, inner) ?? inner}>`;
    }
    return tagUrl(repo, tag, target) ?? target;
  };
  const inline = line.replace(/(!?\[[^\]]*\]\(\s*)(<[^>]*>|[^\s)]+)([^)]*\))/g, (all, open, target, rest) => {
    return `${open}${rewrite(target)}${rest}`;
  });
  const ref = /^(\s{0,3}\[[^\]]+\]:\s*)(<[^>]*>|\S+)(.*)$/.exec(inline);
  if (!ref) return inline;
  return `${ref[1]}${rewrite(ref[2])}${ref[3]}`;
}

function rewriteLinks(line, repo, tag) {
  if (!line.includes("`")) return rewriteMarkdown(line, repo, tag);
  // Mask code spans with placeholders so a link label may still hold code while the span stays verbatim.
  const { masked, spans } = protectCodeSpans(line);
  return rewriteMarkdown(masked, repo, tag).replace(/\uE000(\d+)\uE001/g, (all, n) => spans[Number(n)]);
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

// A leading --- block is front matter only when every line is a key: value mapping; otherwise it is body text, such as a horizontal rule.
function stripFrontMatter(text) {
  const block = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!block) return text;
  const lines = block[1].split(/\r?\n/).filter((line) => line.trim() && !line.trim().startsWith("#"));
  if (!lines.length || !lines.every((line) => /^\s*[\w-]+\s*:/.test(line))) return text;
  return parseFrontMatter(text).body;
}

export function renderReleaseNotes(text, { repo, tag }) {
  if (!SLUG.test(repo ?? "")) throw new Error(`repository must be owner/name, not ${JSON.stringify(repo)}`);
  if (!VERSION.test(tag ?? "")) throw new Error(`tag must look like vX.Y.Z, not ${JSON.stringify(tag)}`);
  return transformBody(stripFrontMatter(text), { repo, tag });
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
    // --repo needs no remote lookup, so the gh runner is only built when the repository must be read from the remote.
    const gh = values.repo === undefined ? deps.gh ?? makeGh() : null;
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
