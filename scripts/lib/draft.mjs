import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { scanText, wordPattern } from "../private-check.mjs";
import { LIMITS } from "../skill-check.mjs";
import { keyed, normalizeLine } from "./digest.mjs";
import { parseFrontMatter } from "./frontmatter.mjs";
import { CREDENTIAL_SHAPES, HOME_PATHS, dropRoutes, stripMarkers } from "./redact.mjs";

export const MARK = "pdz-mine-ok";
export const ID = /^c-[0-9a-f]{12}$/;
export const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const KIT_FILES = new Set(["evals.json", "meta.json"]);
const LIMIT = { files: 40, bytes: 256 * 1024 };

const URL_RE = /(?:https?|ftp|file|wss?):\/\/|\bwww\.|\bdata:[a-z]+\/[a-z]/i;
const SHELL_LANG = /^(|sh|bash|zsh|shell|console|terminal|powershell|pwsh|ps1|cmd|bat|batch|fish)$/i;
// Commands that are a command in any letter case, and words that are also prose, so those must be lowercase.
const SHELL_ANYCASE = /^(?:sudo\s+|nohup\s+)*(?:(?:curl|wget|rm|rmdir|chmod|chown|ssh|scp|nc|ncat|pwsh|powershell|iex|irm|iwr|Remove-Item|Start-Process|Set-ExecutionPolicy|Invoke-\w+|sudo|nohup)\s|\/(?:usr\/)?s?bin\/\S)/i;
const SHELL_LOWER = /^(?:(?:\$|PS>|#!)\s*\S|(?:npm|npx|pnpm|yarn|pip3?|node|python3?|perl|ruby|bash|sh|zsh|cmd|del|git|docker|kubectl|make|eval|exec|source|env|time)\s|\.\s+\S|\.{1,2}[\\/]\S)/;
const SHELL_ASSIGN = /^(?:[A-Za-z_]\w*=\S*\s+)+\S/;
const SHELL_ANY = /\|\s*(?:ba|z)?sh\b|\|\s*(?:python3?|node|perl|ruby|pwsh|powershell|iex|cmd)\b|\$\(|&&/i;
const DECOR = /^(?:[-*+>_#]+\s*|\d+\.\s+|`+|<[^>]*>|\*+|_+)+/;

const shellLike = (s) =>
  SHELL_ANY.test(s) ||
  s.split(/;|\|\||\||&&|&/).some((seg) => {
    const t = seg.trim().replace(DECOR, "").trim();
    return SHELL_ANYCASE.test(t) || SHELL_LOWER.test(t) || SHELL_ASSIGN.test(t);
  });

export class Refusal extends Error {}

export const isSameOrInside = (child, parent) => {
  const [c, p] = process.platform === "linux" ? [child, parent] : [child.toLowerCase(), parent.toLowerCase()];
  return c === p || c.startsWith(p.endsWith(sep) ? p : p + sep);
};

// Reads every file of a draft once. The same bytes are hashed, linted and later copied, so nothing can change in between.
export function readDraft(root, id) {
  if (!ID.test(id)) throw new Refusal(`"${id}" is not a candidate id`);
  const dir = join(root, id);
  let real;
  try {
    real = realpathSync(dir);
  } catch {
    throw new Refusal(`no draft at drafts/${id}`);
  }
  if (!isSameOrInside(real, realpathSync(root)) || real === realpathSync(root)) throw new Refusal("the draft folder resolves outside drafts/");
  const files = new Map();
  const walk = (d, depth) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      const st = lstatSync(p);
      if (st.isSymbolicLink()) throw new Refusal(`${relative(real, p)} is a link`);
      if (st.isDirectory()) {
        if (depth >= 3) throw new Refusal("draft folders nest too deep");
        walk(p, depth + 1);
      } else if (st.isFile()) {
        if (st.size > LIMIT.bytes) throw new Refusal(`${relative(real, p)} is over ${LIMIT.bytes} bytes`);
        files.set(relative(real, p).split(sep).join("/"), readFileSync(p));
        if (files.size > LIMIT.files) throw new Refusal(`more than ${LIMIT.files} files`);
      } else throw new Refusal(`${relative(real, p)} is not a plain file`);
    }
  };
  walk(real, 0);
  return files;
}

export function hashFiles(files) {
  const h = createHash("sha256");
  for (const rel of [...files.keys()].sort()) h.update(`${rel}\0`).update(files.get(rel)).update("\0");
  return h.digest("hex");
}

export const copiedFiles = (files) => [...files].filter(([rel]) => !KIT_FILES.has(rel));

// scanText reads line by line, so a private word broken over lines needs a look at the whole file.
function wrappedWords(text, words) {
  const lines = [];
  for (const form of text.normalize("NFKC") === text.normalize("NFC") ? ["NFC"] : ["NFC", "NFKC"]) {
    const whole = text.split(/\r\n|\r|\n/).map((l) => stripMarkers(l.normalize(form))).join("\n");
    for (const w of words.filter((x) => x?.trim())) {
      let line = 1;
      let counted = 0;
      for (const m of whole.matchAll(wordPattern(w.normalize(form), { wrap: true, flags: "giu" }))) {
        line += whole.slice(counted, m.index).split("\n").length - 1;
        counted = m.index;
        if (/[\n\u2028\u2029]/.test(m[0])) lines.push(line);
      }
    }
  }
  return [...new Set(lines)];
}

export function lintFiles(files, { words = [], salt = "", mined = new Set() } = {}) {
  const bad = [];
  const need = (rel) => {
    if (!files.has(rel)) bad.push(`${rel} is missing`);
  };
  need("SKILL.md");
  need("evals.json");
  need("meta.json");
  for (const rel of ["evals.json", "meta.json"]) {
    if (!files.has(rel)) continue;
    try {
      const v = JSON.parse(files.get(rel).toString("utf8"));
      if (rel === "meta.json" && (!v || typeof v !== "object" || Array.isArray(v))) bad.push("meta.json must be an object");
      if (rel === "evals.json") {
        for (const k of ["shouldTrigger", "shouldNotTrigger"]) {
          if (!Array.isArray(v?.[k]) || v[k].length !== 5 || v[k].some((x) => typeof x !== "string" || !x.trim())) bad.push(`evals.json needs ${k}: 5 prompts`);
        }
      }
    } catch {
      bad.push(`${rel} is not valid JSON`);
    }
  }
  if (files.has("SKILL.md")) {
    const { data, body } = parseFrontMatter(files.get("SKILL.md").toString("utf8"));
    const name = data?.name;
    const desc = data?.description ?? "";
    if (typeof name !== "string" || !NAME.test(name) || name.length > LIMITS.name) bad.push("SKILL.md name must be lowercase words joined by hyphens, 64 characters at most");
    else if (name === "pdz" || name.startsWith("pdz-")) bad.push(`name "${name}" is reserved for the kit's own skills`);
    if (!desc) bad.push("SKILL.md has no description");
    if (desc.length > LIMITS.description) bad.push(`description is over ${LIMITS.description} characters`);
    if (desc && !/not for/i.test(desc)) bad.push('description needs a "Not for" clause');
    if (body.split("\n").length > LIMITS.bodyLines) bad.push(`SKILL.md body is over ${LIMITS.bodyLines} lines`);
  }
  // The checks below read Markdown; a script or any other file would be copied unread.
  for (const rel of files.keys()) {
    if (!rel.endsWith(".md") && !KIT_FILES.has(rel)) bad.push(`${rel} is not allowed; a draft holds Markdown, evals.json and meta.json`);
  }
  for (const [rel, buf] of files) {
    if (buf.includes(0)) {
      bad.push(`${rel} is not text`);
      continue;
    }
    const text = buf.toString("utf8");
    const md = rel.endsWith(".md");
    for (const n of wrappedWords(text, words)) bad.push(`${rel}:${n} private word`);
    let open = null;
    text.split(/\r\n|\r|\n/).forEach((line, i) => {
      const at = `${rel}:${i + 1}`;
      // The kit's own allow markers must not let a drafted line past the private scan.
      const raw = stripMarkers(line).normalize("NFC");
      for (const f of scanText(raw, { words })) bad.push(`${at} ${f.rule}`);
      // Fullwidth text is also read as plain text; the Markdown checks below keep the line as written.
      const forms = [...new Set([raw, stripMarkers(line.normalize("NFKC"))])];
      for (const [name, re] of CREDENTIAL_SHAPES) if (forms.some((f) => re.test(f))) bad.push(`${at} ${name}`);
      const paths = line.includes(MARK) ? forms.map(dropRoutes) : forms;
      if (paths.some((f) => HOME_PATHS.some((re) => re.test(f)))) bad.push(`${at} home folder`);
      const m = md && raw.match(/^\s*(`{3,}|~{3,})(.*)$/);
      const rest = m ? m[2].trim() : "";
      const lang = /^\w*$/.test(rest) ? rest : "";
      const inShellFence = open !== null && (SHELL_LANG.test(open.lang) || open.shellInside);
      let fenceOpen = false;
      if (m && !open) {
        fenceOpen = true;
        open = { ch: m[1][0], len: m[1].length, lang, shellInside: false };
      } else if (m && m[1][0] === open.ch && m[1].length >= open.len && rest === "") {
        fenceOpen = true;
        open = null;
      } else if (m && lang && SHELL_LANG.test(lang)) {
        open.shellInside = true;
      }
      if (line.includes(MARK)) return;
      if (URL_RE.test(raw)) bad.push(`${at} contains a URL`);
      if (md && fenceOpen && open && rest !== lang && shellLike(rest)) bad.push(`${at} looks like a shell line`);
      if (md && !fenceOpen) {
        const spans = [...raw.matchAll(/`([^`]+)`/g)].some((m) => shellLike(m[1]));
        if (inShellFence || spans || shellLike(raw)) bad.push(`${at} looks like a shell line`);
        const n = normalizeLine(raw);
        if (mined.size && n.length >= 25 && mined.has(keyed(salt, n, 10))) bad.push(`${at} is copied from a transcript`);
      }
    });
  }
  return bad;
}
