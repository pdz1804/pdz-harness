import { createHash, createHmac } from "node:crypto";

export const DAY_MS = 86_400_000;
const GENERIC_TOOLS = new Set(["Read", "Bash", "shell", "exec_command", "read_file"]);
const MAX_SHINGLES = 48;
const MAX_LINE_HASHES = 40;
const MIN_LINE = 25;

// The salt sits in the same ledger file, so it only defeats precomputed tables and matching across machines; someone holding the ledger can still guess a short prompt.
export const keyed = (salt, text, n = 10) => createHmac("sha256", salt).update(text).digest("hex").slice(0, n);

export const wordCount = (raw) => raw.trim().split(/\s+/).filter(Boolean).length;

export function promptWords(text) {
  const plain = text
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/"[^"]*"|'[^']*'|`[^`]*`/g, " ")
    .replace(/\S*[\\/]\S+/g, " ")
    .replace(/\d+/g, " ");
  return plain.match(/\p{L}+/gu) ?? [];
}

export function shingles(words, salt) {
  if (words.length < 3) return words.length ? [keyed(salt, words.join(" "), 8)] : [];
  const set = new Set();
  for (let i = 0; i + 3 <= words.length && set.size < MAX_SHINGLES; i++) set.add(keyed(salt, words.slice(i, i + 3).join(" "), 8));
  return [...set];
}

export const normalizeLine = (line) => line.toLowerCase().replace(/\s+/g, " ").trim();

export function lineHashes(text, salt) {
  const set = new Set();
  for (const line of text.split(/\r?\n/)) {
    const n = normalizeLine(line);
    if (n.length >= MIN_LINE && set.size < MAX_LINE_HASHES) set.add(keyed(salt, n, 10));
  }
  return [...set];
}

export function toolGrams(names, salt) {
  const out = new Map();
  for (let n = 3; n <= 5; n++) {
    for (let i = 0; i + n <= names.length && out.size < 60; i++) {
      const gram = names.slice(i, i + n);
      if (gram.every((g) => GENERIC_TOOLS.has(g))) continue;
      out.set(`${n}:${keyed(salt, gram.join(">"), 10)}`, gram);
    }
  }
  return out;
}

export const sessionKey = (sids) => `c-${createHash("sha256").update([...sids].sort().join("\n")).digest("hex").slice(0, 12)}`;

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

// Prompts group when their word-trigram sets overlap by half; an inverted index keeps this fast on thousands of prompts.
function promptGroups(digests) {
  const clusters = [];
  const index = new Map();
  const items = [];
  for (const d of digests) d.p.forEach((p, i) => p.s.length && items.push({ d, p, i }));
  items.sort((a, b) => a.d.ts - b.d.ts);
  for (const it of items) {
    const mine = new Set(it.p.s);
    const overlap = new Map();
    for (const s of mine) for (const c of index.get(s) ?? []) overlap.set(c, (overlap.get(c) ?? 0) + 1);
    let hit = -1;
    for (const [c, inter] of overlap) {
      if (inter / (mine.size + clusters[c].size - inter) >= 0.5) {
        hit = c;
        break;
      }
    }
    if (hit < 0) {
      hit = clusters.length;
      clusters.push({ size: mine.size, members: new Map() });
      for (const s of mine) index.set(s, [...(index.get(s) ?? []), hit]);
    }
    if (!clusters[hit].members.has(it.d.sid)) clusters[hit].members.set(it.d.sid, it);
  }
  return clusters.map((c) => [...c.members.values()]);
}

export function buildCandidates(digests, { now, minSessions = 3, minDays = 2, toolNames = new Map(), exemplars = new Map() }) {
  const groups = [];
  for (const members of promptGroups(digests)) groups.push({ signal: "prompt", members });
  const byGram = new Map();
  for (const d of digests) for (const g of d.tg) byGram.set(g, [...(byGram.get(g) ?? []), { d }]);
  for (const [gram, members] of byGram) groups.push({ signal: "tools", members, gram });

  const byId = new Map();
  for (const g of groups) {
    const sessions = [...new Map(g.members.map((m) => [m.d.sid, m.d])).values()];
    if (sessions.length < minSessions) continue;
    if (new Set(sessions.map((s) => s.day)).size < minDays) continue;
    if (Math.min(...sessions.map((s) => s.ts)) > now - DAY_MS) continue;
    const id = sessionKey(sessions.map((s) => s.sid));
    const c = byId.get(id) ?? {
      id,
      signals: [],
      sessions: sessions.length,
      days: new Set(sessions.map((s) => s.day)).size,
      projects: new Set(sessions.map((s) => s.cwd)).size,
      firstSeen: new Date(Math.min(...sessions.map((s) => s.ts))).toISOString(),
      lastSeen: new Date(Math.max(...sessions.map((s) => s.ts))).toISOString(),
      stale: Math.max(...sessions.map((s) => s.ts)) < now - 30 * DAY_MS,
      followedByUser: null,
      score: sessions.length * median(sessions.map((s) => s.tools)),
    };
    if (!c.signals.includes(g.signal)) c.signals.push(g.signal);
    if (g.signal === "prompt") {
      c.followedByUser = Math.max(c.followedByUser ?? 0, g.members.filter((m) => m.p.fu).length);
      const exAll = g.members.map((m) => exemplars.get(`${m.d.sid}:${m.i}`)).filter(Boolean);
      const ex = [...new Set(exAll)].slice(0, 2);
      if (ex.length) c.exemplars = ex;
    } else if (toolNames.has(g.gram)) {
      c.tools = toolNames.get(g.gram);
    }
    byId.set(id, c);
  }
  return [...byId.values()].sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).slice(0, 20);
}
