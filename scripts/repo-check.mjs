import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { EXIT, makeGh, print, run, runMain } from "./lib/cli.mjs";
import { parseFrontMatter } from "./lib/frontmatter.mjs";
import { repoConfig, repoRoot, trackerOf } from "./lib/settings.mjs";

export const KINDS = ["docs", "small", "app"];

const CODE_EXT = new Set(["js", "mjs", "cjs", "ts", "tsx", "jsx", "vue", "svelte", "py", "go", "rs", "java", "kt", "rb", "php", "c", "cpp", "cs", "swift", "sh", "ps1"]);
const SKIP_DIRS = new Set(["node_modules", "dist", "build", "target", "vendor", "venv", "__pycache__", "coverage"]);
const APP_DIRS = ["frontend", "backend", "web", "client", "server", "api", "apps", "services"];
const UI_DIRS = ["frontend", "web", "client", "ui"];
const UI_EXT = new Set(["tsx", "jsx", "vue", "svelte"]);
// Built from parts so this file does not flag itself.
const BARE_TODO = new RegExp(`\\b${"TO"}${"DO"}\\b`);
const TODO_LINK = /https?:\/\/|#\d+|\b[A-Z]{2,}-\d+\b/;
const SHA40 = /@[0-9a-f]{40}$/;

const read = (dir, rel) => {
  try {
    return readFileSync(join(dir, rel), "utf8");
  } catch {
    return null;
  }
};
const ls = (dir, rel = ".") => {
  try {
    return readdirSync(join(dir, rel));
  } catch {
    return [];
  }
};
const isDir = (dir, rel) => {
  try {
    return statSync(join(dir, rel)).isDirectory();
  } catch {
    return false;
  }
};
const has = (c, rel) => existsSync(join(c.dir, rel));
const findName = (names, re) => names.find((n) => re.test(n));
const stripComments = (t) => t.split(/\r?\n/).filter((l) => !/^\s*#/.test(l)).join("\n");

// Walks code files only; capped so a huge repo cannot make the check slow.
function codeFiles(dir, max = 3000) {
  const out = [];
  const stack = ["."];
  while (stack.length && out.length < max) {
    const rel = stack.pop();
    let entries;
    try {
      entries = readdirSync(join(dir, rel), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const child = rel === "." ? e.name : `${rel}/${e.name}`;
      if (e.isDirectory()) {
        if (!e.name.startsWith(".") && !SKIP_DIRS.has(e.name)) stack.push(child);
      } else if (CODE_EXT.has(e.name.split(".").pop().toLowerCase())) out.push(child);
    }
  }
  return out;
}

function readPackage(dir) {
  try {
    return JSON.parse(read(dir, "package.json") ?? "null");
  } catch {
    return null;
  }
}

export function guessKind(dir) {
  const pkg = readPackage(dir);
  const folder = ls(dir).find((n) => APP_DIRS.includes(n.toLowerCase()) && isDir(dir, n));
  if (folder) return { kind: "app", why: `has a "${folder}" folder` };
  const script = ["dev", "start"].find((s) => pkg?.scripts?.[s]);
  if (script) return { kind: "app", why: `package.json has a "${script}" script` };
  if (!codeFiles(dir, 1).length) return { kind: "docs", why: "no code file found" };
  return { kind: "small", why: "code, but no frontend or backend folder and no dev or start script" };
}

function workflowsOf(dir) {
  return ls(dir, ".github/workflows")
    .filter((f) => /\.ya?ml$/i.test(f))
    .map((file) => ({ file, text: read(dir, `.github/workflows/${file}`) ?? "" }));
}

const indentOf = (l) => l.match(/^ */)[0].length;
const unquote = (s) => s.trim().replace(/^(["'])(.*)\1$/, "$2");

// Job-level keys are read by indentation, so a step's own "if" or "needs" is never mistaken for the job's.
export function parseJobs(yamlText) {
  const lines = stripComments(yamlText).split(/\r?\n/);
  const start = lines.findIndex((l) => /^jobs:\s*$/.test(l));
  const jobs = {};
  if (start < 0) return jobs;
  const body = [];
  for (const l of lines.slice(start + 1)) {
    if (/^\S/.test(l)) break;
    body.push(l);
  }
  const first = body.find((l) => l.trim());
  if (!first) return jobs;
  const idIndent = indentOf(first);
  let cur = null;
  for (const l of body) {
    if (l.trim() && indentOf(l) === idIndent) {
      const m = l.match(/^\s*["']?([\w-]+)["']?:\s*$/);
      cur = m ? (jobs[m[1]] = { id: m[1], lines: [] }) : null;
    } else cur?.lines.push(l);
  }
  for (const job of Object.values(jobs)) fillJob(job);
  return jobs;
}

function fillJob(job) {
  const ls = job.lines;
  const keyIndent = indentOf(ls.find((l) => l.trim()) ?? "");
  Object.assign(job, { if: "", name: "", needs: [], runs: [], uses: [] });
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i];
    const key = indentOf(l) === keyIndent ? l.match(/^\s*([\w-]+):\s*(.*)$/) : null;
    if (key?.[1] === "if") job.if = unquote(key[2]).replace(/^\$\{\{\s*|\s*\}\}$/g, "");
    if (key?.[1] === "name") job.name = unquote(key[2]);
    if (key?.[1] === "needs") {
      const v = key[2].trim();
      if (v.startsWith("[")) job.needs = v.slice(1, v.indexOf("]")).split(",").map(unquote).filter(Boolean);
      else if (v) job.needs = [unquote(v)];
      else for (let j = i + 1; j < ls.length && (!ls[j].trim() || indentOf(ls[j]) >= keyIndent); j++) {
        const item = ls[j].match(/^\s*-\s*(.+)$/);
        if (item) job.needs.push(unquote(item[1]));
        else if (ls[j].trim() && indentOf(ls[j]) === keyIndent && !ls[j].trim().startsWith("-")) break;
      }
    }
    const step = l.match(/^(\s*)(?:-\s+)?(run|uses):\s*(.*)$/);
    if (!step) continue;
    if (step[2] === "uses") {
      job.uses.push(unquote(step[3]).split(/\s/)[0]);
    } else if (/^[|>][+-]?$/.test(step[3].trim())) {
      const at = l.indexOf("run:");
      for (let j = i + 1; j < ls.length && (!ls[j].trim() || indentOf(ls[j]) > at); j++) if (ls[j].trim()) job.runs.push(ls[j].trim());
    } else job.runs.push(unquote(step[3]));
  }
  delete job.lines;
}

const allJobs = (c) => c.workflows.flatMap((w) => Object.values(parseJobs(w.text)));

// Strips a leading "cd dir &&" or "VAR=1" so the real command can be compared.
const bareCommand = (line) => {
  let s = line.trim();
  for (let prev; prev !== s; ) {
    prev = s;
    s = s.replace(/^cd\s+\S+\s*&&\s*/, "").replace(/^env\s+/, "").replace(/^[A-Za-z_]\w*=\S*\s+/, "");
  }
  return s;
};
const startsWithCommand = (line, cmd) => {
  const s = bareCommand(line);
  return s === cmd || (s.startsWith(cmd) && /\s/.test(s[cmd.length]));
};

// Lines of the pull_request trigger that restrict it by file path, in block or inline form.
export function pathFilters(text) {
  const lines = stripComments(text).split(/\r?\n/);
  const on = lines.findIndex((l) => /^["']?on["']?:/.test(l));
  if (on < 0) return [];
  let end = on + 1;
  while (end < lines.length && !/^\S/.test(lines[end])) end++;
  const sec = lines.slice(on, end);
  const hits = [];
  sec.forEach((line, i) => {
    for (const m of line.matchAll(/pull_request(?:_target)?["']?\s*:/g)) {
      const rest = line.slice(m.index + m[0].length);
      let seg = "";
      if (rest.trim().startsWith("{")) {
        const flat = [rest, ...sec.slice(i + 1)].join("\n");
        let depth = 0;
        for (let k = flat.indexOf("{"); k < flat.length; k++) {
          if (flat[k] === "{") depth++;
          if (flat[k] === "}" && --depth === 0) {
            seg = flat.slice(0, k);
            break;
          }
        }
      } else if (!rest.trim() && line.trim().startsWith("pull_request")) {
        const body = [];
        for (let j = i + 1; j < sec.length && (!sec[j].trim() || indentOf(sec[j]) > indentOf(line)); j++) body.push(sec[j]);
        seg = body.join("\n");
      }
      for (const f of seg.matchAll(/\bpaths(-ignore)?["']?\s*:/g)) hits.push(f[0].replace(/["':\s]/g, ""));
    }
  });
  return hits;
}

export function unpinnedUses(text) {
  const bad = [];
  for (const line of stripComments(text).split(/\r?\n/)) {
    const m = line.match(/^\s*-?\s*uses:\s*["']?([^\s"'#]+)/);
    if (!m) continue;
    const ref = m[1];
    if (ref.startsWith("./")) continue;
    if (ref.startsWith("docker://") ? !/@sha256:[0-9a-f]{64}$/.test(ref) : !SHA40.test(ref)) bad.push(ref);
  }
  return bad;
}

function buildContext(dir, { kind, config, runner, isPublic, reader = read }) {
  const c = {
    dir,
    kind,
    config: config ?? {},
    // Read once, here, so a bad setting stops the whole check instead of one item.
    tracker: trackerOf(config),
    pkg: readPackage(dir),
    workflows: workflowsOf(dir),
    code: codeFiles(dir),
    traits: new Set(config?.traits ?? []),
    read: reader,
  };
  c.workflowText = c.workflows.map((w) => stripComments(w.text)).join("\n");
  const ask = isPublic ? () => ({ value: isPublic() }) : () => visibility(dir, runner);
  let cached;
  c.visibility = () => (cached === undefined ? (cached = ask()) : cached);
  c.isPublic = () => c.visibility().value;
  return c;
}

const OLD_GH = "gh too old: cannot read repository visibility";

// null means we could not ask, which the report shows as "to review", with the reason when known.
function visibility(dir, runner) {
  const gh = makeGh((cmd, args) => runner(cmd, args, { cwd: dir }));
  try {
    const v = gh.json(["repo", "view", "--json", "visibility"]);
    if (v?.visibility) return { value: String(v.visibility).toUpperCase() === "PUBLIC" };
  } catch {
    // Older gh has no visibility field; isPrivate is asked next.
  }
  try {
    const v = gh.json(["repo", "view", "--json", "isPrivate"]);
    if (typeof v?.isPrivate === "boolean") return { value: !v.isPrivate };
  } catch {
    // Neither query works, so the report needs the reason, not a generic message.
  }
  return { value: null, detail: OLD_GH };
}

function scanCode(c, re, { skipLinked = false } = {}) {
  const hits = [];
  for (const rel of c.code) {
    const text = read(c.dir, rel);
    if (text === null || text.length > 1_000_000) continue;
    text.split(/\r?\n/).forEach((line, i) => {
      if (re.test(line) && !(skipLinked && TODO_LINK.test(line))) hits.push(`${rel}:${i + 1}`);
    });
  }
  return hits;
}

const trait = (c, name) => c.traits.has(name);
const hasUi = (c) =>
  trait(c, "ui") || ls(c.dir).some((n) => UI_DIRS.includes(n.toLowerCase()) && isDir(c.dir, n)) || c.code.some((f) => UI_EXT.has(f.split(".").pop()));
const hasRelease = (c) => trait(c, "release") || has(c, "docs/releases") || !!findName(ls(c.dir), /^changelog/i) || /release|tags\s*:/i.test(c.workflowText);
const hasDeploy = (c) => trait(c, "deploy") || has(c, "Dockerfile") || /deploy/i.test(c.workflowText);
const hasDeps = (c) => {
  const p = c.pkg;
  if (p && (Object.keys(p.dependencies ?? {}).length || Object.keys(p.devDependencies ?? {}).length)) return true;
  return ["requirements.txt", "pyproject.toml", "go.sum", "Cargo.toml", "Gemfile", "pom.xml"].some((f) => has(c, f)) || c.workflows.length > 0;
};

const ok = (detail = "") => ({ ok: true, detail });
const fail = (detail) => ({ ok: false, detail });
const review = (detail) => ({ review: true, detail });
const ALWAYS = () => true;
const unlessDocs = (why) => (c) => (c.kind === "docs" ? why : true);
const onlyApp = (c) => (c.kind === "app" ? true : c.kind === "small" ? "a small repo needs a paragraph in the README, not a page" : "a docs repo has no architecture page");
const mapPath = (c) => c.config.testMap ?? "docs/architecture/tests.md";
const DOCS_TESTS = "docs repo: only links and spelling are checked";

const readmeCheck = (c) => {
  const name = findName(ls(c.dir), /^readme(\.md)?$/i);
  if (!name) return fail("no README.md");
  const text = c.read(c.dir, name);
  if (text === null) return fail("README exists but could not be read");
  const heads = [...text.matchAll(/^#{1,6}\s+(.+)$/gm)].map((m) => m[1].toLowerCase());
  const want = {
    "what it is": /what|about|overview|intro|why|purpose|summary/,
    install: /install|setup|set up|getting started|quick ?start|requirements|prerequisite/,
    run: /\brun|usage|\buse\b|start|launch/,
    test: /test|check|verif/,
  };
  const missing = Object.entries(want).filter(([, re]) => !heads.some((h) => re.test(h))).map(([k]) => k);
  return missing.length ? fail(`README has no heading for: ${missing.join(", ")}`) : ok();
};

const versionCheck = (c) => {
  const files = [".node-version", ".nvmrc", ".python-version", ".tool-versions", "rust-toolchain.toml", "rust-toolchain", "go.mod"];
  const found = files.find((f) => has(c, f)) ?? (c.pkg?.packageManager ? "package.json packageManager" : null);
  return found ? ok(found) : fail("no .node-version, .nvmrc, .python-version, .tool-versions, rust-toolchain.toml, go.mod or packageManager");
};

const exampleCheck = (c) => {
  const names = ls(c.dir);
  const found = findName(names, /\.(example|sample)$|^(\.env\.|config\.|settings\.)?(example|sample)/i);
  return found ? ok(found) : fail("code reads settings but there is no .env.example or similar file");
};

const agentsCheck = (c) => {
  const t = read(c.dir, "AGENTS.md");
  if (t === null) return fail("no AGENTS.md");
  const n = t.replace(/\s+$/, "").split(/\r?\n/).length;
  return n < 200 ? ok(`${n} lines`) : fail(`AGENTS.md has ${n} lines; keep it under 200 and move detail to docs`);
};

const claudeCheck = (c) => (read(c.dir, "CLAUDE.md").trim() === "@AGENTS.md" ? ok() : fail('CLAUDE.md must contain only "@AGENTS.md"'));

function frontMatterCheck(folder, keys) {
  return (c) => {
    if (!isDir(c.dir, folder)) return fail(`no ${folder}/ folder`);
    const files = ls(c.dir, folder).filter((f) => /^\d{4}-.+\.md$/.test(f));
    const bad = [];
    for (const f of files) {
      const data = parseFrontMatter(read(c.dir, `${folder}/${f}`) ?? "").data;
      const missing = keys.filter((k) => !data || !String(data[k] ?? "").trim());
      if (missing.length) bad.push(`${f} lacks ${missing.join(", ")}`);
    }
    return bad.length ? fail(bad.join("; ")) : ok(`${files.length} file(s)`);
  };
}

const archCheck = (c) => {
  const pages = ls(c.dir, "docs/architecture").filter((f) => f.endsWith(".md") && `docs/architecture/${f}` !== mapPath(c));
  if (!pages.length) return fail("no page in docs/architecture/ (the test map does not count)");
  const gone = [];
  for (const f of pages) {
    for (const m of (read(c.dir, `docs/architecture/${f}`) ?? "").matchAll(/`([\w.-]+(?:\/[\w.-]+)*\/)`/g)) if (!has(c, m[1])) gone.push(m[1]);
  }
  return gone.length ? fail(`names folders that do not exist: ${[...new Set(gone)].join(", ")}`) : ok();
};

const mapCommands = (text) => {
  const rows = text.split(/\r?\n/).filter((l) => l.trim().startsWith("|"));
  const re = /^(npm|pnpm|yarn|npx|node|python3?|pytest|uv|go|cargo|make|deno|bun|dotnet|mvn|gradle|bash|sh|pwsh|playwright|vitest|jest)\b/;
  return rows.flatMap((r) => [...r.matchAll(/`([^`\n]+)`/g)].map((m) => m[1].trim()).filter((s) => re.test(s)));
};

const mapRunCheck = (c) => {
  const text = read(c.dir, mapPath(c));
  if (text === null) return review("no test map to read");
  const cmds = mapCommands(text);
  if (!cmds.length) return review("the test map names no command");
  const runs = allJobs(c).flatMap((j) => j.runs);
  const missing = cmds.filter((cmd) => !runs.some((r) => startsWithCommand(r, cmd)));
  return missing.length ? fail(`no CI job runs: ${missing.join(", ")}`) : ok(`${cmds.length} command(s) run in CI`);
};

const e2eCheck = (c) => (/e2e|end.to.end|playwright|cypress/i.test(read(c.dir, mapPath(c)) ?? "") ? ok() : fail("the test map does not name end-to-end tests"));

function gateCheck(c) {
  if (!c.workflows.length) return fail("no workflow files");
  let found = false;
  const problems = [];
  for (const w of c.workflows) {
    const jobs = parseJobs(w.text);
    for (const j of Object.values(jobs)) {
      if (j.id.toLowerCase() !== "gate" && j.name.toLowerCase() !== "gate") continue;
      found = true;
      const missing = Object.keys(jobs).filter((id) => id !== j.id && !j.needs.includes(id));
      if (!/^always\(\)$/.test(j.if)) problems.push(`${w.file}: the gate job needs "if: always()" so a failed job cannot skip it`);
      else if (missing.length) problems.push(`${w.file}: the gate job does not wait for: ${missing.join(", ")}`);
      else return ok();
    }
  }
  return fail(found ? problems.join("; ") : 'no job named "gate"');
}

const eachWorkflow = (c, test) => c.workflows.flatMap((w) => test(w).map((x) => `${w.file}: ${x}`));

const pathsCheck = (c) => {
  const hits = eachWorkflow(c, (w) => pathFilters(w.text));
  return hits.length ? fail(`pull_request is filtered by path, so a required job can be skipped: ${hits.join("; ")}`) : ok();
};
const pinCheck = (c) => {
  const hits = eachWorkflow(c, (w) => unpinnedUses(w.text));
  return hits.length ? fail(`not pinned to a 40-character commit: ${hits.join("; ")}`) : ok();
};
const permCheck = (c) => {
  const missing = c.workflows.filter((w) => !/^permissions:/m.test(stripComments(w.text))).map((w) => w.file);
  const wide = c.workflows.filter((w) => /^permissions:\s*write-all/m.test(stripComments(w.text))).map((w) => w.file);
  if (missing.length) return fail(`no top-level permissions: in ${missing.join(", ")}`);
  return wide.length ? fail(`write-all permissions in ${wide.join(", ")}`) : ok();
};

const SCAN_ACTION = /^(gitleaks\/gitleaks-action|trufflesecurity\/trufflehog|gitguardian\/ggshield-action)(\/|@|$)/;
const SCAN_RUN = /^(gitleaks|trufflehog|ggshield)\s|^node\s+\S*pdz\.mjs\s+private-check\b/;
// Only an invocation counts; a job that is named or echoes "private-check" scans nothing.
function hookScans(c) {
  const files = ["lefthook.yml", "lefthook.yaml", ".pre-commit-config.yaml"];
  for (const d of [".githooks", ".husky"]) files.push(...ls(c.dir, d).map((f) => `${d}/${f}`));
  return files.some((f) =>
    (read(c.dir, f) ?? "").split(/\r?\n/).some((l) => {
      const s = l.trim();
      return s && !s.startsWith("#") && !/^(echo|printf)\b/.test(s) && /\b(gitleaks|trufflehog|ggshield)\b|pdz\.mjs\s+private-check\b/.test(s);
    }),
  );
}
const secretCheck = (c) => {
  const jobs = allJobs(c);
  if (jobs.some((j) => j.uses.some((u) => SCAN_ACTION.test(u)) || j.runs.some((r) => SCAN_RUN.test(bareCommand(r))))) return ok("CI job");
  return hookScans(c) ? ok("hook") : fail("no secret scan in CI (gitleaks, trufflehog, ggshield or private-check) and none in the hooks");
};

// Reads only the issues trigger, so "closed" under another trigger does not count.
function runsOnIssueClosed(text) {
  const lines = stripComments(text).split(/\r?\n/);
  const on = lines.findIndex((l) => /^["']?on["']?:/.test(l));
  if (on < 0) return false;
  let end = on + 1;
  while (end < lines.length && !/^\S/.test(lines[end])) end++;
  const sec = lines.slice(on, end);
  // Without a "types" filter the trigger fires for every issue event, closing included.
  const fires = (t) => !/\btypes\b/.test(t) || /\bclosed\b/.test(t);
  const at = sec.findIndex((l, i) => i > 0 && /^\s*issues["']?\s*:/.test(l));
  if (at < 0) return /\bissues\b/.test(sec[0]) && fires(sec[0]);
  const body = [sec[at].replace(/^\s*issues["']?\s*:/, "")];
  for (let j = at + 1; j < sec.length && (!sec[j].trim() || indentOf(sec[j]) > indentOf(sec[at])); j++) body.push(sec[j]);
  return fires(body.join("\n"));
}

// A job on the close trigger that reads status labels and runs "gh issue edit --remove-label"; naming the labels in an echo removes nothing.
const clearStatusCheck = (c) => {
  const found = c.workflows.some(
    (w) =>
      runsOnIssueClosed(w.text) &&
      Object.values(parseJobs(w.text)).some((j) => j.runs.some((r) => /\bstatus:/.test(r)) && j.runs.some((r) => /^gh\s+issue\s+edit\b.*--remove-label\b/.test(bareCommand(r)))),
  );
  return found ? ok() : fail("no workflow on issues: closed that removes the status: labels (copy skills/pdz-setup/assets/clear-status.yml)");
};

const depsCheck = (c) => {
  const found = [".github/dependabot.yml", ".github/dependabot.yaml", "renovate.json", "renovate.json5", ".renovaterc", ".renovaterc.json", ".github/renovate.json", ".github/renovate.json5"].find((f) => has(c, f));
  return found ? ok(found) : fail("no .github/dependabot.yml or renovate.json");
};
const vulnCheck = (c) => (/audit|dependency-review|trivy|osv|grype|snyk|codeql/i.test(c.workflowText) ? ok() : fail("no vulnerability scan job found in CI"));

const hooksCheck = (c) => {
  const r = run("git", ["config", "--local", "--get", "core.hooksPath"], { cwd: c.dir });
  if (r.code === 0 && r.out.trim()) return ok(`core.hooksPath ${r.out.trim()}`);
  const found = [".githooks", ".husky", "lefthook.yml", "lefthook.yaml", ".pre-commit-config.yaml"].find((f) => has(c, f));
  return found ? ok(found) : fail("no core.hooksPath, .husky, lefthook.yml or .pre-commit-config.yaml");
};
const prTemplateCheck = (c) => {
  const found = [".github", "docs", "."].some((d) => ls(c.dir, d).some((n) => /^pull_request_template(\.md)?$/i.test(n) || (/^pull_request_template$/i.test(n) && ls(c.dir, `${d}/${n}`).length)));
  return found ? ok() : fail("no pull request template");
};
const issueTemplateCheck = (c) => (isDir(c.dir, ".github/ISSUE_TEMPLATE") || has(c, ".github/ISSUE_TEMPLATE.md") ? ok() : fail("no issue template"));
const changelogCheck = (c) => {
  const found = findName(ls(c.dir), /^changelog/i) ?? (ls(c.dir, "docs/releases").length ? "docs/releases" : null);
  return found ? ok(found) : fail("no CHANGELOG and no docs/releases/");
};
const licenseCheck = (c) => (findName(ls(c.dir), /^(licen[sc]e|copying)(\.\w+)?$/i) ? ok() : fail("no LICENSE file"));

const securityCheck = (c) => {
  if (findName(ls(c.dir), /^security(\.md)?$/i) || has(c, ".github/SECURITY.md") || has(c, "docs/SECURITY.md")) return ok();
  const v = c.visibility();
  if (v.value === null) return review(v.detail ?? "could not ask GitHub if the repo is public; add SECURITY.md if it is");
  return fail("public repo without SECURITY.md");
};
const publicOnly = (c) => (c.isPublic() === false ? "repo is not public" : true);

const docMatch = (re) => (c) => {
  const found = [...ls(c.dir), ...ls(c.dir, "docs").map((n) => `docs/${n}`), ...ls(c.dir, "docs/security").map((n) => `docs/security/${n}`)].find((n) => re.test(n));
  return found ? ok(found) : fail("no such file found");
};
const ifTrait = (name, test, why) => (c) => (trait(c, name) || test?.(c) ? true : why);

const I = (area, item, level, applies, check) => ({ area, item, level, applies, check });
const R = (detail) => () => review(detail);

export const ITEMS = [
  I("Start", "README: what, install, run, test", "required", ALWAYS, readmeCheck),
  I("Start", "One command to set up, one to check everything", "required", ALWAYS, R("CI must run both; a person confirms")),
  I("Start", "Fixed tool versions", "required", ALWAYS, versionCheck),
  I("Start", "Example settings file", "when", (c) => (c.kind === "app" && (trait(c, "settings") || scanCode(c, /process\.env|os\.environ|os\.getenv|import\.meta\.env|System\.getenv/).length) ? true : "the app does not read settings from the environment"), exampleCheck),
  I("Start", ".editorconfig", "required", ALWAYS, (c) => (has(c, ".editorconfig") ? ok() : fail("no .editorconfig"))),
  I("Start", ".gitattributes", "required", ALWAYS, (c) => (has(c, ".gitattributes") ? ok() : fail("no .gitattributes"))),
  I("Rules", "AGENTS.md under 200 lines", "required", ALWAYS, agentsCheck),
  I("Rules", "CLAUDE.md only imports AGENTS.md", "required", (c) => (has(c, "CLAUDE.md") ? true : "no CLAUDE.md"), claudeCheck),
  I("Rules", "Decisions with status and date", "required", ALWAYS, frontMatterCheck("docs/decisions", ["status", "date"])),
  I("Rules", "Specs with version, created, updated", "required", ALWAYS, frontMatterCheck("docs/specs", ["version", "created", "updated"])),
  I("Rules", "plans/ folder", "required", ALWAYS, (c) => (isDir(c.dir, "plans") ? ok() : fail("no plans/ folder"))),
  I("Rules", "Architecture page with the parts and the main flow", "required", onlyApp, archCheck),
  I("Rules", "Import rules between parts", "recommended", ALWAYS, R("needs an architecture test for the language")),
  I("Code", "Formatter, linter, type check where the language has one", "required", ALWAYS, R("CI jobs must run; a person confirms")),
  I("Code", "Comments say why; no dead code; no to-do marker without a link", "required", ALWAYS, (c) => {
    const bare = scanCode(c, BARE_TODO, { skipLinked: true });
    return bare.length ? fail(`${bare.length} marker(s) without a link, first at ${bare[0]}`) : review("no unlinked marker found; whether comments say why needs a reviewer");
  }),
  I("Code", "Error handling: retries, user messages, nothing swallowed", "required", (c) => (c.kind === "app" ? true : "only apps"), R("linter rules and review")),
  I("Tests", "Test map file", "required", unlessDocs(DOCS_TESTS), (c) => (has(c, mapPath(c)) ? ok(mapPath(c)) : fail(`no test map at ${mapPath(c)}`))),
  I("Tests", "Every command on the test map runs in CI", "required", unlessDocs(DOCS_TESTS), mapRunCheck),
  I("Tests", "End-to-end tests for the main journeys", "when", (c) => (c.kind !== "docs" && hasUi(c) ? true : "no user interface"), e2eCheck),
  I("Tests", "Smoke test of the built or deployed version", "when", (c) => (hasRelease(c) ? true : "nothing is released"), R("the release step must run it")),
  I("Tests", "A bug fix comes with a test that failed before it", "required", ALWAYS, R("review of each fix")),
  I("CI", "Workflow files exist", "required", ALWAYS, (c) => (c.workflows.length ? ok(`${c.workflows.length} file(s)`) : fail("no files in .github/workflows/"))),
  I("CI", 'One gate job: "if: always()" and "needs:"', "required", ALWAYS, gateCheck),
  I("CI", "No path filter on the pull_request trigger", "required", ALWAYS, pathsCheck),
  I("CI", "Time limits per stage", "recommended", ALWAYS, R("measured and reported")),
  I("CI", "Shards only for suites over 5 minutes", "when", () => "only when a suite is measured over 5 minutes", R("measured")),
  I("CI", "A flaky test fails the run and gets a ticket", "required", ALWAYS, R("runner setting")),
  I("CI", "Expected errors marked; any other logged error fails", "required", ALWAYS, R("log reader")),
  I("Safety", "Secret scan on commit and in CI", "required", ALWAYS, secretCheck),
  I("Safety", "Dependency updates config", "required", (c) => (hasDeps(c) ? true : "no dependencies and no workflows"), depsCheck),
  I("Safety", "Vulnerability scan job", "recommended", (c) => (hasDeps(c) ? true : "no dependencies and no workflows"), vulnCheck),
  I("Safety", "Code scan", "when", publicOnly, R("a code scan job is needed for a public repo; a person confirms")),
  I("Safety", "Actions pinned to a commit", "required", ALWAYS, pinCheck),
  I("Safety", "Read-only token by default (top-level permissions)", "required", ALWAYS, permCheck),
  I("Safety", "LICENSE", "required", ALWAYS, licenseCheck),
  I("Safety", "SECURITY.md", "when", publicOnly, securityCheck),
  I("Safety", "Short threat list", "when", ifTrait("threats", null, "declare traits: [\"threats\"] in .pdz/config.json when there is login, money or personal data"), docMatch(/threat/i)),
  I("Flow", "Git hooks path or a hook manager", "required", ALWAYS, hooksCheck),
  I("Flow", "Pull request template", "required", ALWAYS, prTemplateCheck),
  I("Flow", "Issue template", "recommended", ALWAYS, issueTemplateCheck),
  I("Flow", "A closed issue loses its status label", "when", (c) => (c.tracker === "github" ? true : "work is not tracked in issues"), clearStatusCheck),
  I("Flow", "The old tracking key is replaced by tracker", "recommended", (c) => (Object.hasOwn(c.config, "tracking") ? true : "no old key"), () => fail('replace "tracking" with "tracker": "github" or "files" in .pdz/config.json')),
  I("Flow", "Protected main branch", "required", ALWAYS, R("GitHub rules; read them in the repo settings")),
  I("Flow", "CHANGELOG or release notes", "when", (c) => (hasRelease(c) ? true : "nothing is released"), changelogCheck),
  I("Run", "Logs, health check, the way to undo a release", "when", (c) => (hasDeploy(c) ? true : "nothing is deployed"), R("the release step must use them")),
  I("Run", "Database changes that old and new code can both use", "when", ifTrait("database", (c) => has(c, "migrations") || has(c, "db/migrate"), "no database"), R("review")),
  I("Run", "API compatibility and how long old versions live", "when", ifTrait("api", null, "declare traits: [\"api\"] when others call the API"), R("contract check")),
  I("Quality", "Accessibility, speed limits, languages", "when", (c) => (hasUi(c) ? true : "no user interface"), R("tools where they exist")),
  I("Quality", "Personal data: kept, how long, how deleted", "when", ifTrait("personalData", null, "declare traits: [\"personalData\"] when there is personal data"), docMatch(/privacy|personal-data|retention/i)),
  I("Learn", "A note after a real failure, plus the check that stops it", "when", (c) => (isDir(c.dir, "docs/lessons") || isDir(c.dir, "docs/postmortems") ? true : "no failure recorded"), R("the note must link a test or rule")),
];

export function guessOrPick(dir, config, wanted) {
  const guess = guessKind(dir);
  const kind = wanted ?? config?.kind;
  if (kind && !KINDS.includes(kind)) throw new Error(`unknown kind "${kind}"; use docs, small or app`);
  if (kind) return { kind, how: wanted ? "from --kind" : "from .pdz/config.json" };
  return { kind: guess.kind, how: `guessed: ${guess.why}`, guessed: true };
}

export function evaluate(dir, { kind, config = null, runner = run, isPublic, reader } = {}) {
  const c = buildContext(dir, { kind, config, runner, isPublic, reader });
  const results = ITEMS.map((it) => {
    const base = { area: it.area, item: it.item, level: it.level };
    const applies = it.applies(c);
    if (applies !== true) return { ...base, status: "na", detail: applies };
    const r = it.check(c);
    if (r.review) return { ...base, status: "review", detail: r.detail };
    if (r.ok) return { ...base, status: "pass", detail: r.detail ?? "" };
    return { ...base, status: it.level === "recommended" ? "warn" : "fail", detail: r.detail };
  });
  return results;
}

const LABEL = { pass: "pass", fail: "FAIL", warn: "warn", review: "to review" };

export function table(results) {
  const rows = results.map((r) => [r.area, r.item, r.level, r.status === "na" ? `n/a: ${r.detail}` : LABEL[r.status]]);
  const head = ["Area", "Item", "Level", "Result"];
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const fmt = (r) => r.map((cell, i) => cell.padEnd(w[i])).join("  ").trimEnd();
  return [fmt(head), w.map((n) => "-".repeat(n)).join("  "), ...rows.map(fmt)];
}

export async function main(argv, deps = {}) {
  const { values } = parseArgs({ args: argv, options: { dir: { type: "string" }, kind: { type: "string" }, json: { type: "boolean" } } });
  const dir = resolve(values.dir ?? repoRoot());
  const config = repoConfig(dir);
  let picked;
  try {
    picked = guessOrPick(dir, config, values.kind);
  } catch (e) {
    process.stderr.write(`${e.message}\n`);
    return EXIT.USAGE;
  }
  let results;
  try {
    results = evaluate(dir, { kind: picked.kind, config, runner: deps.runner ?? run });
  } catch (e) {
    process.stderr.write(`${e.message}\n`);
    return EXIT.USAGE;
  }
  const count = (s) => results.filter((r) => r.status === s).length;
  const failed = results.filter((r) => r.status === "fail");
  const lines = [`Kind: ${picked.kind} (${picked.how})`, ...table(results)];
  const noted = results.filter((r) => ["fail", "warn"].includes(r.status));
  print(
    {
      status: failed.length ? "blocked" : "ok",
      title: failed.length ? `${failed.length} required item(s) missing` : "every required item is there",
      kind: picked.kind,
      kindGuessed: !!picked.guessed,
      counts: { pass: count("pass"), fail: count("fail"), warn: count("warn"), review: count("review"), na: count("na") },
      lines,
      reasons: noted.map((r) => `${r.status === "fail" ? "Fix" : "Consider"} ${r.area} / ${r.item}: ${r.detail}`),
      items: results,
    },
    values.json,
  );
  if (!values.json) process.stdout.write(`  ${count("pass")} pass, ${count("fail")} fail, ${count("warn")} warn, ${count("review")} to review, ${count("na")} not needed\n`);
  return failed.length ? EXIT.BLOCKED : EXIT.OK;
}

runMain(import.meta.url, main);
