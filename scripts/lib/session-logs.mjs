import { createReadStream, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { scanText } from "../private-check.mjs";
import { lineHashes, promptWords, shingles, toolGrams, keyed, wordCount } from "./digest.mjs";
import { redact } from "./redact.mjs";

export const MAX_LINE = 1_000_000;
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
// A run of this script, in any shape it can be typed or called, must not teach itself to the ledger.
const SELF = /\bpdz(?:-harness)?(?:\.mjs)?["']?\s+mine\b|scripts[\\/]+mine\.mjs/;

// A command sits inside JSON strings, sometimes twice escaped, so the raw line hides its quotes; test the decoded strings.
function ranSelf(raw, o) {
  if (SELF.test(raw)) return true;
  const walk = (v, depth) => {
    if (depth > 8) return false;
    if (typeof v === "string") {
      if (SELF.test(v) || SELF.test(v.replace(/\\(["'])/g, "$1"))) return true;
      if (!/^\s*[[{]/.test(v)) return false;
      try {
        return walk(JSON.parse(v), depth + 1);
      } catch {
        return false;
      }
    }
    if (!v || typeof v !== "object") return false;
    // A command given as an argument array reads as one line only once joined.
    if (Array.isArray(v) && v.every((x) => typeof x === "string") && SELF.test(v.join(" "))) return true;
    return Object.values(v).some((x) => walk(x, depth + 1));
  };
  return walk(o, 0);
}

export function logRoots() {
  return {
    claude: join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "projects"),
    codex: join(process.env.CODEX_HOME || join(homedir(), ".codex"), "sessions"),
  };
}

const entries = (dir) => {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
};

// One session is one top-level file: subagent folders and spilled tool results sit below it and are never walked.
export function sessionFiles(agent, root) {
  const out = [];
  if (agent === "claude") {
    for (const proj of entries(root)) {
      if (!proj.isDirectory()) continue;
      for (const f of entries(join(root, proj.name))) if (f.isFile() && f.name.endsWith(".jsonl")) out.push(join(root, proj.name, f.name));
    }
    return out;
  }
  const walk = (dir) => {
    for (const e of entries(dir)) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && e.name.endsWith(".jsonl")) out.push(p);
    }
  };
  walk(root);
  return out;
}

// Streams by chunk so a line over the cap is dropped without ever being held whole.
export async function* readLines(file, max = MAX_LINE) {
  let parts = [];
  let len = 0;
  let over = false;
  for await (const chunk of createReadStream(file, { highWaterMark: 1 << 16 })) {
    let start = 0;
    for (;;) {
      const nl = chunk.indexOf(10, start);
      const seg = chunk.subarray(start, nl < 0 ? chunk.length : nl);
      if (!over) {
        if (len + seg.length > max) {
          over = true;
          parts = [];
        } else {
          parts.push(seg);
          len += seg.length;
        }
      }
      if (nl < 0) break;
      yield over ? { skipped: true } : { text: Buffer.concat(parts).toString("utf8").replace(/\r$/, "") };
      parts = [];
      len = 0;
      over = false;
      start = nl + 1;
    }
  }
  if (over) yield { skipped: true };
  else if (len) yield { text: Buffer.concat(parts).toString("utf8").replace(/\r$/, "") };
}

const injected = (t) => /^\s*(<|\[Request interrupted|Caveat:|# AGENTS\.md)/.test(t);

function claudeEvent(o) {
  if (o.isSidechain) return {};
  const content = o.message?.content;
  if (o.type === "user" && !o.isMeta) {
    if (typeof content === "string") return { user: content };
    if (Array.isArray(content) && !content.some((b) => b?.type === "tool_result")) {
      return { user: content.filter((b) => b?.type === "text").map((b) => b.text).join("\n") };
    }
  }
  if (o.type === "assistant" && Array.isArray(content)) {
    return { tools: content.filter((b) => b?.type === "tool_use").map((b) => ({ name: b.name, skill: b.name === "Skill" ? b.input?.skill : undefined })) };
  }
  return {};
}

function codexEvent(o) {
  const p = o.payload;
  if (o.type !== "response_item" || !p) return {};
  if (p.type === "message" && p.role === "user" && Array.isArray(p.content)) {
    return { user: p.content.filter((b) => b?.type === "input_text").map((b) => b.text).join("\n") };
  }
  if (["function_call", "custom_tool_call", "local_shell_call"].includes(p.type)) return { tools: [{ name: p.name || "shell" }] };
  return {};
}

// Returns the digest of one session, or says why there is none. Raw text never leaves this function
// except as a redacted exemplar the caller asked for.
export async function readSession(file, agent, { salt, words, exemplars }) {
  const prompts = [];
  const names = [];
  const skills = {};
  const ex = new Map();
  let sid = "";
  let cwd = "";
  let ts = 0;
  let firstTs = 0;
  let last = -1;
  let skipped = 0;
  for await (const line of readLines(file)) {
    if (line.skipped) {
      skipped++;
      continue;
    }
    let o;
    try {
      o = JSON.parse(line.text);
    } catch {
      o = null;
    }
    if (ranSelf(line.text, o)) return { excluded: true, skipped };
    if (!o || typeof o !== "object") continue;
    const t = Date.parse(o.timestamp);
    if (t) ts = Math.max(ts, t);
    if (agent === "claude") {
      sid ||= o.sessionId ?? "";
      cwd ||= o.cwd ?? "";
    } else if (o.type === "session_meta") {
      sid ||= o.payload?.id ?? "";
      cwd ||= o.payload?.cwd ?? "";
    }
    const ev = agent === "claude" ? claudeEvent(o) : codexEvent(o);
    for (const tool of ev.tools ?? []) {
      names.push(tool.name);
      if (typeof tool.skill === "string" && NAME.test(tool.skill) && tool.skill.length <= 64 && !scanText(tool.skill, { words }).length) {
        skills[tool.skill] = (skills[tool.skill] ?? 0) + 1;
      }
    }
    if (typeof ev.user !== "string" || !ev.user.trim() || injected(ev.user)) continue;
    if (last >= 0) prompts[last].fu = 1;
    last = -1;
    if (wordCount(ev.user) < 4 || prompts.length >= 3) continue;
    firstTs ||= t || 0;
    const ws = promptWords(ev.user);
    prompts.push({ s: shingles(ws, salt), lh: lineHashes(ev.user, salt), fu: 0 });
    last = prompts.length - 1;
    if (exemplars) ex.set(last, redact(ev.user, words).replace(/\s+/g, " ").trim().slice(0, 200));
  }
  if (!prompts.length && !names.length) return { skipped };
  ts ||= statSync(file).mtimeMs;
  const id = sid || file.replace(/^.*[\\/]/, "").replace(/\.jsonl$/, "");
  const grams = toolGrams(names, salt);
  const sidKey = keyed(salt, `${agent}:${id}`, 16);
  return {
    skipped,
    ex: new Map([...ex].map(([i, text]) => [`${sidKey}:${i}`, text])),
    digest: {
      sid: sidKey,
      a: agent,
      day: new Date(firstTs || ts).toISOString().slice(0, 10),
      ts,
      cwd: keyed(salt, cwd, 8),
      tools: names.length,
      p: prompts,
      tg: [...grams.keys()],
      sk: skills,
    },
    grams,
  };
}
