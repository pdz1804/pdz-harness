import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { EXIT, makeGh, print, runMain } from "./lib/cli.mjs";
import { checkText } from "./lib/text-check.mjs";

const SLUG = /^[\w.-]+\/[\w.-]+$/;
const USAGE = "Usage: post-comment --pr <n> | --issue <n> --file <file> [--repo owner/name] [--json]";

const parseNumber = (value) => (/^[1-9]\d*$/.test(value ?? "") ? Number(value) : null);

function firstDifference(a, b) {
  const limit = Math.min(a.length, b.length);
  let at = 0;
  while (at < limit && a[at] === b[at]) at++;
  return at;
}

export function postComment({ pr, issue, file, repo }, { gh = makeGh() } = {}) {
  const errors = [];
  const hasPr = pr !== undefined;
  const hasIssue = issue !== undefined;
  if (hasPr === hasIssue) errors.push("Pass exactly one of --pr or --issue.");
  const number = hasPr ? parseNumber(String(pr)) : hasIssue ? parseNumber(String(issue)) : null;
  if (hasPr !== hasIssue && number === null) errors.push(`${hasPr ? "--pr" : "--issue"} must be a positive number.`);
  if (!file) errors.push("--file is required.");
  if (repo !== undefined && !SLUG.test(repo)) errors.push("--repo must be owner/name.");
  if (errors.length) return { status: "usage", title: "The comment cannot be posted.", reasons: errors };

  let raw;
  try {
    raw = readFileSync(file);
  } catch (e) {
    return { status: "usage", title: "The file cannot be read.", reasons: [e.message] };
  }
  const problems = checkText(raw.toString("utf8"));
  if (problems.length) {
    return { status: "usage", title: "The text has characters that PowerShell or an editor may have mangled.", reasons: problems };
  }

  const where = `${repo ?? "this repository"}#${number}`;
  const base = `repos/${repo ?? "{owner}/{repo}"}`;
  const dir = mkdtempSync(join(tmpdir(), "pdz-comment-"));
  try {
    const bodyFile = join(dir, "comment.json");
    writeFileSync(bodyFile, JSON.stringify({ body: raw.toString("utf8") }));
    const created = JSON.parse(gh.text(["api", `${base}/issues/${number}/comments`, "--method", "POST", "--input", bodyFile]) || "{}");
    if (!Number.isInteger(created.id)) {
      return { status: "blocked", title: "GitHub did not return the new comment.", reasons: ["No comment id came back, so the posted text cannot be re-read."] };
    }
    const reread = JSON.parse(gh.text(["api", `${base}/issues/comments/${created.id}`]) || "{}");
    const posted = Buffer.from(typeof reread.body === "string" ? reread.body : "", "utf8");
    if (!posted.equals(raw)) {
      const at = firstDifference(raw, posted);
      const line = raw.subarray(0, at).toString("utf8").split("\n").length;
      return {
        status: "blocked",
        title: `The posted comment does not match ${file} byte for byte.`,
        reasons: [`file: ${raw.length} bytes, GitHub: ${posted.length} bytes; first difference at byte ${at + 1} (line ${line}).`],
        url: created.html_url,
      };
    }
    return {
      status: "ok",
      title: `comment posted to ${where}`,
      lines: [`${raw.length} bytes match the file after re-reading comment ${created.id}`, ...(created.html_url ? [created.html_url] : [])],
      url: created.html_url,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function main(argv, deps = {}) {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        pr: { type: "string" },
        issue: { type: "string" },
        file: { type: "string" },
        repo: { type: "string" },
        json: { type: "boolean" },
      },
    }));
  } catch (e) {
    process.stderr.write(`${e.message}\n${USAGE}\n`);
    return EXIT.USAGE;
  }
  if (!values.file || (values.pr === undefined) === (values.issue === undefined)) {
    process.stderr.write(`${USAGE}\n`);
    return EXIT.USAGE;
  }
  const result = postComment({ pr: values.pr, issue: values.issue, file: values.file, repo: values.repo }, { gh: deps.gh });
  print(result, values.json);
  return result.status === "ok" ? EXIT.OK : result.status === "usage" ? EXIT.USAGE : EXIT.BLOCKED;
}

runMain(import.meta.url, main);
