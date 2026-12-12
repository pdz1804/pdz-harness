import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { EXIT, print, run, runMain } from "./lib/cli.mjs";
import { parseFrontMatter } from "./lib/frontmatter.mjs";
import { repoRoot, userSettings } from "./lib/settings.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const TEMPLATE = join(HERE, "page", "template.html");
const CHECK_JS = join(HERE, "page", "check.js");

export class PageError extends Error {}

// ---------- Markdown to HTML ----------

const ENT = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ENT[c]);
const plain = (html) =>
  html.replace(/<[^>]*>/g, "").replace(/&(lt|gt|quot|#39|amp);/g, (_, e) => ({ lt: "<", gt: ">", quot: '"', "#39": "'", amp: "&" })[e]);

export function slug(text, used = new Set()) {
  let base = text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!base) base = "section";
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
  used.add(id);
  return id;
}

// Only http, https and relative links survive; anything else keeps its text and loses the link.
export function safeUrl(u) {
  const url = u.trim();
  if (!url || /[\u0000-\u001f\u007f\s]/.test(url)) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return /^https?:/i.test(url) ? url : null;
  if (/^[\\/]{2}/.test(url)) return null;
  return url;
}

function emphasis(s) {
  return s
    .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, "<strong>$1</strong>")
    .replace(/(?<![\w])__(?=\S)([\s\S]*?\S)__(?![\w])/g, "<strong>$1</strong>")
    .replace(/(?<![\w*])\*(?=[^\s*])([\s\S]*?[^\s*])\*(?![\w*])/g, "<em>$1</em>")
    .replace(/(?<![\w])_(?=[^\s_])([\s\S]*?[^\s_])_(?![\w])/g, "<em>$1</em>");
}

export function inline(src) {
  const stash = [];
  const hold = (html) => {
    stash.push(html);
    return `\u0000${stash.length - 1}\u0000`;
  };
  let s = src.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, __, code) => {
    const c = /^ .* $/s.test(code) && code.trim() ? code.slice(1, -1) : code;
    return hold(`<code>${esc(c)}</code>`);
  });
  s = s.replace(/\[((?:[^\[\]\\]|\\.)*)\]\(\s*((?:[^\s()]|\([^\s()]*\))+)(?:\s+"[^"]*")?\s*\)/g, (_, label, url) => {
    const inner = emphasis(esc(label.replace(/\\([\[\]])/g, "$1")));
    const ok = safeUrl(url);
    if (!ok) return hold(inner);
    const ext = /^https?:/i.test(ok) ? ' rel="noopener noreferrer"' : "";
    return hold(`<a href="${esc(ok)}"${ext}>${inner}</a>`);
  });
  s = emphasis(esc(s)).replace(/\\([\\`*_{}\[\]()#+\-.!|])/g, "$1").replace(/\u0001/g, "<br>");
  for (let n = 0; n < 4 && s.includes("\u0000"); n++) s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => stash[i]);
  return s;
}

const FENCE = /^\s{0,3}(`{3,}|~{3,})\s*([^`\s]*)[^`]*$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.+?)(?:\s+#+)?\s*$/;
const HR = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^\s{0,3}>/;
const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

function splitRow(line) {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
}
const isDelim = (line) => line.includes("-") && splitRow(line).every((c) => /^:?-+:?$/.test(c));
const isTable = (lines, i) => i + 1 < lines.length && lines[i].includes("|") && isDelim(lines[i + 1]) && splitRow(lines[i]).length === splitRow(lines[i + 1]).length;
const isList = (line) => LIST.test(line) && !HR.test(line);

function startsBlock(lines, i) {
  const l = lines[i];
  return !l.trim() || FENCE.test(l) || HEADING.test(l) || HR.test(l) || QUOTE.test(l) || isList(l) || isTable(lines, i);
}

function svgFigure(src, line) {
  const text = src.trim();
  if (!/^<svg[\s>]/i.test(text) || !/<\/svg>\s*$/i.test(text)) {
    throw new PageError(`line ${line}: an svg block must be one <svg> element. Put the drawing in a single <svg>...</svg>.`);
  }
  const bad = [];
  if (/<script/i.test(text)) bad.push("<script>");
  if (/<foreignObject/i.test(text)) bad.push("foreignObject");
  if (/javascript:/i.test(text)) bad.push("a javascript: link");
  if (/<(iframe|object|embed)\b/i.test(text)) bad.push("an embedded document");
  for (const tag of text.match(/<[^>]*>/g) ?? []) {
    const m = tag.match(/[\s"'/](on[a-z]+)\s*=/i);
    if (m) bad.push(`the ${m[1]}= attribute`);
  }
  if (bad.length) throw new PageError(`line ${line}: the svg block uses ${[...new Set(bad)].join(", ")}. Remove it; figures must be plain drawings.`);
  let root = text.replace(/^<svg\b([^>]*)>/i, (_, attrs) => {
    let a = attrs;
    if (/\sclass\s*=\s*"[^"]*"/i.test(a)) a = a.replace(/(\sclass\s*=\s*")([^"]*)"/i, (_m, p, v) => (/\bdg\b/.test(v) ? `${p}${v}"` : `${p}${v} dg"`));
    else if (/\sclass\s*=\s*'[^']*'/i.test(a)) a = a.replace(/(\sclass\s*=\s*')([^']*)'/i, (_m, p, v) => (/\bdg\b/.test(v) ? `${p}${v}'` : `${p}${v} dg'`));
    else a += ' class="dg"';
    if (!/\srole\s*=/i.test(a)) a += ' role="img"';
    return `<svg${a}>`;
  });
  return `<figure class="fig"><div class="dg-wrap">${root}</div></figure>`;
}

function readList(lines, start, ctx) {
  const first = lines[start].match(LIST);
  const base = first[1].replace(/\t/g, "    ").length;
  const ordered = /\d/.test(first[2]);
  const items = [];
  let i = start;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      let j = i + 1;
      while (j < lines.length && !lines[j].trim()) j++;
      if (j < lines.length && isList(lines[j]) && lines[j].match(LIST)[1].replace(/\t/g, "    ").length >= base) {
        i = j;
        continue;
      }
      break;
    }
    if (isList(line)) {
      const m = line.match(LIST);
      const indent = m[1].replace(/\t/g, "    ").length;
      const isOrdered = /\d/.test(m[2]);
      if (indent < base) break;
      if (indent - base >= 2 && items.length) {
        items.at(-1).kids.push({ ordered: isOrdered, text: m[3] });
      } else {
        if (isOrdered !== ordered) break;
        items.push({ text: m[3], kids: [] });
      }
      i++;
      continue;
    }
    if (FENCE.test(line) || HEADING.test(line) || HR.test(line) || QUOTE.test(line)) break;
    const target = items.at(-1);
    const kid = target.kids.at(-1);
    if (kid) kid.text += `\n${line.trim()}`;
    else target.text += `\n${line.trim()}`;
    i++;
  }
  const open = (isOrd, from) => (isOrd ? `<ol${from && from !== 1 ? ` start="${from}"` : ""}>` : "<ul>");
  const startNum = ordered ? Number(first[2].match(/\d+/)[0]) : 0;
  const li = (it) => {
    let sub = "";
    for (let k = 0; k < it.kids.length; ) {
      let e = k;
      while (e < it.kids.length && it.kids[e].ordered === it.kids[k].ordered) e++;
      sub += `${open(it.kids[k].ordered)}${it.kids.slice(k, e).map((x) => `<li>${inline(x.text)}</li>`).join("")}</${it.kids[k].ordered ? "ol" : "ul"}>`;
      k = e;
    }
    return `<li>${inline(it.text)}${sub}</li>`;
  };
  return { html: `${open(ordered, startNum)}${items.map(li).join("")}</${ordered ? "ol" : "ul"}>`, next: i };
}

function blocks(lines, ctx, base) {
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = line.match(FENCE);
    if (fence) {
      const [, marks, lang] = fence;
      const close = new RegExp(`^\\s{0,3}${marks[0] === "`" ? "`" : "~"}{${marks.length},}\\s*$`);
      const startLine = base + i;
      const body = [];
      i++;
      while (i < lines.length && !close.test(lines[i])) body.push(lines[i++]);
      i++;
      if (lang.toLowerCase() === "svg") {
        out.push(svgFigure(body.join("\n"), startLine));
      } else {
        const cls = lang ? ` class="language-${esc(lang.replace(/[^\w+#.-]/g, ""))}"` : "";
        out.push(`<div class="code"><button class="copy" type="button">Copy</button><pre><code${cls}>${esc(body.join("\n"))}</code></pre></div>`);
      }
      continue;
    }
    const h = line.match(HEADING);
    if (h) {
      const level = Math.min(h[1].length, 4);
      const html = inline(h[2]);
      const text = plain(html);
      const id = slug(text, ctx.ids);
      ctx.headings.push({ level, id, text });
      out.push(`<h${level} id="${id}">${html}</h${level}>`);
      i++;
      continue;
    }
    if (HR.test(line)) {
      out.push("<hr>");
      i++;
      continue;
    }
    if (QUOTE.test(line)) {
      const start = i;
      const inner = [];
      while (i < lines.length && QUOTE.test(lines[i])) inner.push(lines[i++].replace(/^\s{0,3}>\s?/, ""));
      out.push(`<blockquote>${blocks(inner, ctx, base + start).join("\n")}</blockquote>`);
      continue;
    }
    if (isTable(lines, i)) {
      const head = splitRow(line);
      const align = splitRow(lines[i + 1]).map((c) => (c.startsWith(":") && c.endsWith(":") ? "c" : c.endsWith(":") ? "r" : ""));
      const cls = (k) => (align[k] ? ` class="${align[k]}"` : "");
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes("|") && !FENCE.test(lines[i])) rows.push(splitRow(lines[i++]));
      const th = head.map((c, k) => `<th scope="col"${cls(k)}>${inline(c)}</th>`).join("");
      const tr = rows.map((r) => `<tr>${head.map((_, k) => `<td${cls(k)}>${inline(r[k] ?? "")}</td>`).join("")}</tr>`).join("");
      out.push(`<div class="scroll"><table${head.length > 4 ? ' class="stack"' : ""}><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></div>`);
      continue;
    }
    if (isList(line)) {
      const r = readList(lines, i, ctx);
      out.push(r.html);
      i = r.next;
      continue;
    }
    const para = [];
    while (i < lines.length && (para.length === 0 || !startsBlock(lines, i))) para.push(lines[i++]);
    const text = para.map((l, k) => (k < para.length - 1 && /( {2,}|\\)$/.test(l) ? `${l.replace(/( {2,}|\\)$/, "").trim()}\u0001` : l.trim())).join("\n");
    const html = inline(text);
    if (!ctx.firstPara) ctx.firstPara = plain(html).replace(/\s+/g, " ").trim();
    out.push(`<p>${html}</p>`);
  }
  return out;
}

function metaLine(data, title) {
  if (!data) return "";
  const str = (v) => (Array.isArray(v) ? v.join(", ") : typeof v === "string" ? v : "");
  const parts = [];
  if (str(data.status)) parts.push(`<span>Status: ${esc(str(data.status))}</span>`);
  if (str(data.version)) parts.push(`<span>Version ${esc(str(data.version))}</span>`);
  if (str(data.date)) parts.push(`<span>${esc(str(data.date))}</span>`);
  if (str(data.created)) parts.push(`<span>Created ${esc(str(data.created))}</span>`);
  if (str(data.updated)) parts.push(`<span>Updated ${esc(str(data.updated))}</span>`);
  return parts.length ? `<p class="meta">${parts.join("")}</p>` : "";
}

export function convert(markdown, { title: titleOpt } = {}) {
  const text = markdown.replace(/^﻿/, "").replace(/[\u0000\u0001]/g, "");
  const { data, body, bodyStart } = parseFrontMatter(text);
  const ctx = { ids: new Set(), headings: [], firstPara: "" };
  const items = blocks(body.split(/\r?\n/), ctx, bodyStart);
  const hasH1 = ctx.headings.some((h) => h.level === 1);
  const title = titleOpt || (data && typeof data.title === "string" && data.title) || ctx.headings.find((h) => h.level === 1)?.text || "";
  let h1 = "";
  if (items.length && items[0].startsWith("<h1 ")) h1 = items.shift();
  else if (!hasH1 && title) h1 = `<h1>${esc(title)}</h1>`;
  const h2 = ctx.headings.filter((h) => h.level === 2);
  const nav = h2.length >= 2 ? `<nav class="sections" aria-label="Sections">${h2.map((h) => `<a href="#${h.id}">${esc(h.text)}</a>`).join("")}</nav>` : "";
  const header = `<header>${h1}${metaLine(data, title)}${nav}</header>`;
  return { title, header, body: items.join("\n"), html: `${header}\n${items.join("\n")}`, headings: ctx.headings, firstPara: ctx.firstPara, front: data };
}

export function buildPage(markdown, { title, source = "", commit = "", footer = "", template } = {}) {
  const c = convert(markdown, { title });
  const name = c.title || basename(source, extname(source)) || "Page";
  const search = `${name}. ${c.firstPara}`.replace(/\s+/g, " ").trim();
  const short = search.length > 580 ? `${search.slice(0, 577).trimEnd()}...` : search;
  const foot = [
    footer ? `<p>${esc(footer)}</p>` : "",
    source ? `<p class="src">Source: <code>${esc(source)}</code>${commit ? ` at <code>${esc(commit)}</code>` : ""}</p>` : "",
  ].join("\n");
  const map = { title: esc(name), search: esc(short), header: c.header, body: c.body, footer: foot };
  const tpl = template ?? readFileSync(TEMPLATE, "utf8");
  return tpl.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in map ? map[k] : m));
}

// ---------- build ----------

const gitHead = (dir) => {
  try {
    const r = run("git", ["rev-parse", "--short", "HEAD"], { cwd: dir });
    return r.code === 0 ? r.out.trim() : "";
  } catch {
    return "";
  }
};

function repoOf(dir) {
  try {
    return repoRoot(dir);
  } catch {
    return null;
  }
}

// Inside a repo the page goes to the ignored .pdz/out folder; outside it sits next to its source.
export function defaultOut(file, suffix) {
  const root = repoOf(dirname(file));
  const name = basename(file, extname(file));
  return root ? join(root, ".pdz", "out", `${name}${suffix}`) : join(dirname(file), `${name}${suffix}`);
}

function safeSettings() {
  try {
    return userSettings();
  } catch {
    return {};
  }
}

function buildCmd(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { out: { type: "string" }, title: { type: "string" }, json: { type: "boolean" } },
  });
  if (positionals.length !== 1) {
    process.stderr.write("Usage: node scripts/pdz.mjs page build <file.md> [--out <file.html>] [--title <t>] [--json]\n");
    return EXIT.USAGE;
  }
  const src = resolve(positionals[0]);
  const asJson = values.json;
  if (!existsSync(src)) {
    print({ status: "blocked", title: "file not found", reasons: [`${src} does not exist. Check the path.`] }, asJson);
    return EXIT.BLOCKED;
  }
  let html;
  try {
    html = buildPage(readFileSync(src, "utf8"), {
      title: values.title,
      source: basename(src),
      commit: gitHead(dirname(src)),
      footer: safeSettings().footer || "",
    });
  } catch (e) {
    if (!(e instanceof PageError)) throw e;
    print({ status: "blocked", title: "page not built", reasons: [e.message] }, asJson);
    return EXIT.BLOCKED;
  }
  const out = resolve(values.out || defaultOut(src, ".html"));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  print({ status: "ok", title: "page built", lines: [out], out, bytes: Buffer.byteLength(html) }, asJson);
  return EXIT.OK;
}

// ---------- check ----------

export function chromeCandidates(env = process.env, platform = process.platform) {
  if (platform === "win32") {
    return [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA]
      .filter(Boolean)
      .flatMap((b) => [join(b, "Google", "Chrome", "Application", "chrome.exe"), join(b, "Microsoft", "Edge", "Application", "msedge.exe")]);
  }
  if (platform === "darwin") {
    return [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
    ];
  }
  return ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge", "/snap/bin/chromium"];
}

function onPath(name, env, platform, exists) {
  const dirs = (env.PATH || env.Path || "").split(delimiter).filter(Boolean);
  const exts = platform === "win32" ? (env.PATHEXT || ".EXE").split(";").filter(Boolean) : [""];
  for (const d of dirs) for (const x of exts) if (exists(join(d, name + x))) return join(d, name + x);
  return null;
}

// `exists` is injectable so tests do not depend on which browsers the machine has installed.
export function findChrome(env = process.env, platform = process.platform, exists = existsSync) {
  if (env.PDZ_CHROME && exists(env.PDZ_CHROME)) return env.PDZ_CHROME;
  for (const p of chromeCandidates(env, platform)) if (exists(p)) return p;
  for (const n of ["google-chrome", "chromium", "chromium-browser", "msedge"]) {
    const p = onPath(n, env, platform, exists);
    if (p) return p;
  }
  return null;
}

// Puts the theme on <html> and the checker at the end of <body>, so one file serves the screenshot and the dump.
export function withTheme(html, theme, script) {
  const themed = html.replace(/<html\b([^>]*)>/i, (_, a) => `<html${a.replace(/\sdata-theme=("[^"]*"|'[^']*'|\S+)/i, "")} data-theme="${theme}">`);
  const tag = `<script>${script.replace(/<\/script/gi, "<\\/script")}</script>`;
  const at = themed.toLowerCase().lastIndexOf("</body>");
  return at < 0 ? themed + tag : themed.slice(0, at) + tag + themed.slice(at);
}

const unescapeText = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

export function readCheckJson(dom) {
  // The checker's own source can mention the tag, so the real result is the last one.
  const m = [...dom.matchAll(/<pre id="pdz-check"[^>]*>([\s\S]*?)<\/pre>/g)].at(-1);
  if (!m) return null;
  try {
    return JSON.parse(unescapeText(m[1]));
  } catch {
    return null;
  }
}

// Two tries: a headless browser sometimes stalls once on a cold profile.
function chromeRun(exe, flags, ok) {
  let last = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const profile = mkdtempSync(join(tmpdir(), "pdz-chrome-"));
    const sandbox = typeof process.getuid === "function" && process.getuid() === 0 ? ["--no-sandbox"] : [];
    const args = ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--hide-scrollbars", "--force-device-scale-factor=1", `--user-data-dir=${profile}`, ...sandbox, ...flags];
    try {
      last = run(exe, args, { timeout: 90_000 });
      if (ok(last)) return last;
    } catch (e) {
      last = { code: 1, out: "", err: e.message };
    } finally {
      try {
        rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
      } catch {
        /* a locked profile folder is only temp clutter */
      }
    }
  }
  return null;
}

const MIN_WINDOW = 500;

// The frame hands the checker's result to the outer page, where the browser dump can read it.
export function frameFor(src, width, height) {
  return `<!DOCTYPE html><html><body style="margin:0;background:#8a8a8a"><iframe src="${esc(src)}" style="display:block;margin:0 auto;border:0;width:${width}px;height:${height}px"></iframe><script>addEventListener("message",function(e){if(e.data&&e.data.pdzCheck){var p=document.createElement("pre");p.id="pdz-check";p.hidden=true;p.textContent=JSON.stringify(e.data.pdzCheck);document.body.appendChild(p);}});</script></body></html>`;
}

export function checkPage(file, { out, widths = [1280, 720, 390], themes = ["light", "dark"], chrome = findChrome() } = {}) {
  const html = readFileSync(file, "utf8");
  const script = readFileSync(CHECK_JS, "utf8");
  const height = html.length > 20_000 ? 2400 : 1200;
  mkdirSync(out, { recursive: true });
  const work = mkdtempSync(join(tmpdir(), "pdz-page-"));
  const results = [];
  try {
    for (const width of widths) {
      for (const theme of themes) {
        const copy = join(work, `${width}-${theme}.html`);
        writeFileSync(copy, withTheme(html, theme, script));
        // Every width is shown in a frame of exactly that width: headless Chrome will not open a window
        // under 500px and its window size is not the page size, so the frame is the only exact measure.
        const frame = join(work, `${width}-${theme}-frame.html`);
        writeFileSync(frame, frameFor(pathToFileURL(copy).href, width, height));
        const url = pathToFileURL(frame).href;
        const size = `--window-size=${Math.max(width, MIN_WINDOW) + 40},${height + 40}`;
        const shot = join(out, `${width}-${theme}.png`);
        const dump = chromeRun(chrome, [size, "--dump-dom", "--virtual-time-budget=5000", url], (r) => r.out.includes('id="pdz-check"'));
        const data = dump ? readCheckJson(dump.out) : null;
        const problems = data ? data.problems.map((p) => p.msg) : ["the browser did not return a result. Run the check again."];
        if (data && data.innerWidth !== width) problems.unshift(`the browser window is ${data.innerWidth}px wide, not ${width}px, so layout at ${width}px was not measured`);
        chromeRun(chrome, [size, `--screenshot=${shot}`, url], () => existsSync(shot));
        results.push({ width, theme, problems, screenshot: shot });
      }
    }
  } finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 3 });
  }
  return results;
}

function checkCmd(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { out: { type: "string" }, json: { type: "boolean" } },
  });
  if (positionals.length !== 1) {
    process.stderr.write("Usage: node scripts/pdz.mjs page check <file.html> [--out <dir>] [--json]\n");
    return EXIT.USAGE;
  }
  const file = resolve(positionals[0]);
  const asJson = values.json;
  if (!existsSync(file)) {
    print({ status: "blocked", title: "file not found", reasons: [`${file} does not exist. Run "page build" first.`] }, asJson);
    return EXIT.BLOCKED;
  }
  const chrome = findChrome();
  if (!chrome) {
    print({ status: "unfinished", title: "no Chrome or Edge found", reasons: ["Install Chrome or Edge, or set PDZ_CHROME to the browser program."] }, asJson);
    return EXIT.UNFINISHED;
  }
  const out = resolve(values.out || defaultOut(file, "-check"));
  const results = checkPage(file, { out, chrome });
  const reasons = results.flatMap((r) => r.problems.map((p) => `${r.width}px ${r.theme}: ${p}`));
  const ok = reasons.length === 0;
  print(
    {
      status: ok ? "ok" : "blocked",
      title: ok ? "page passes every check" : `${reasons.length} problem(s)`,
      lines: [ok ? `Look at the screenshots in ${out} before you call it done.` : `Screenshots are in ${out}. Fix the problems, build again, and check again.`],
      reasons,
      out,
      results,
    },
    asJson,
  );
  return ok ? EXIT.OK : EXIT.BLOCKED;
}

export async function main(argv) {
  const [sub, ...rest] = argv;
  if (sub === "build") return buildCmd(rest);
  if (sub === "check") return checkCmd(rest);
  process.stderr.write("Usage: node scripts/pdz.mjs page <build|check> <file> [options]\n");
  return EXIT.USAGE;
}

runMain(import.meta.url, main);
