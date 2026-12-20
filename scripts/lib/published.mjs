import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseJsonStream } from "./json-stream.mjs";
import { run } from "./cli.mjs";

const SLUG = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const CI_VARS = ["CI", "GITHUB_ACTIONS"];

// The owner's words stay off CI: even a masked match in a public log can expose a short word.
export function refuseCi(env = process.env) {
  const set = CI_VARS.filter((k) => env[k] !== undefined);
  if (set.length) {
    throw new Error(`private-check --published must not run in CI: ${set.join(" and ")} is set, and the private words must stay off CI and its logs`);
  }
}

export function resolveRepo(gh, repo) {
  const slug = repo ?? gh.text(["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"]).trim();
  if (!SLUG.test(slug)) throw new Error(`--repo must be owner/name, not ${JSON.stringify(slug)}`);
  return slug;
}

function pages(gh, path) {
  const parsed = parseJsonStream(gh.text(["api", "--paginate", path]));
  if (!parsed.length) throw new Error(`gh api ${path} returned no JSON, nothing was checked`);
  const items = [];
  for (const page of parsed) {
    if (!Array.isArray(page)) throw new Error(`gh api ${path} returned a page that is not a list, nothing was checked`);
    items.push(...page);
  }
  return items;
}

function apiObject(gh, path) {
  const parsed = parseJsonStream(gh.text(["api", "--paginate", path]));
  if (parsed.length !== 1 || !parsed[0] || typeof parsed[0] !== "object" || Array.isArray(parsed[0])) {
    throw new Error(`gh api ${path} did not return one object, nothing was checked`);
  }
  return parsed[0];
}

function scanHistory({ slug, words, scan }) {
  const dir = mkdtempSync(join(tmpdir(), "pdz-published-"));
  const dest = join(dir, "remote.git");
  const found = [];
  try {
    const clone = run("gh", ["repo", "clone", slug, dest, "--", "--mirror"]);
    if (clone.code !== 0) throw new Error(`gh repo clone ${slug} failed, nothing was checked: ${(clone.err || clone.out).trim()}`);
    const log = run("git", ["log", "--all", "--format=%x1e%H%n%an <%ae>%n%B"], { cwd: dest });
    if (log.code !== 0) throw new Error(`git log failed, nothing was checked: ${(log.err || log.out).trim()}`);
    for (const chunk of log.out.split("\x1e").filter(Boolean)) {
      const nl = chunk.indexOf("\n");
      const sha = nl < 0 ? "" : chunk.slice(0, nl).trim();
      if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error("git history did not return a commit marker, nothing was checked");
      found.push(...scan(chunk.slice(nl + 1), { words, file: `git history ${sha}` }));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return found;
}

export function readPublished({ gh, slug, words, scan }) {
  const found = [];
  const api = `repos/${slug}`;
  const add = (file, ...parts) => {
    const text = parts.filter((p) => typeof p === "string" && p).join("\n");
    if (text) found.push(...scan(text, { words, file }));
  };

  add("repository description", apiObject(gh, api).description);

  const issues = pages(gh, `${api}/issues?state=all&per_page=100`);
  const pullNumbers = [];
  for (const item of issues) {
    if (item.pull_request) {
      add(`pull request #${item.number}`, item.title, item.body);
      pullNumbers.push(item.number);
    } else {
      add(`issue #${item.number}`, item.title, item.body);
    }
  }

  for (const c of pages(gh, `${api}/issues/comments?per_page=100`)) add(`issue comment ${c.id}`, c.body);
  for (const n of pullNumbers) {
    for (const r of pages(gh, `${api}/pulls/${n}/reviews?per_page=100`)) add(`pull request #${n} review ${r.id}`, r.body);
  }
  for (const c of pages(gh, `${api}/pulls/comments?per_page=100`)) add(`review comment ${c.id}`, c.body);
  for (const rel of pages(gh, `${api}/releases?per_page=100`)) add(`release ${rel.id}`, rel.tag_name, rel.name, rel.body);

  found.push(...scanHistory({ slug, words, scan }));
  return found;
}

export function publishedCheck({ gh, repo, words, scan, env = process.env }) {
  refuseCi(env);
  const slug = resolveRepo(gh, repo);
  return { repo: slug, found: readPublished({ gh, slug, words, scan }) };
}
