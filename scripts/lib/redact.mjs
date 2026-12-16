import { RULES, scanText } from "../private-check.mjs";

// Git Bash and WSL spell the same folders as /c/Users/... and /mnt/c/Users/...; a user folder name can hold a space.
export const HOME_PATHS = [
  /\b[A-Za-z]:[\\/]+Users[\\/]+[^\\/"'`<>\r\n]+(?:[\\/][^\s"'`<>]*)?/i,
  /(?<![\w.~-])(?:\/mnt)?\/(?:[a-z]\/)?(?:Users|home)\/[^/"'`<>\r\n]+(?:\/[^\s"'`<>]*)?/i,
];

// Credential shapes with few false positives, so lint can refuse them outright.
export const CREDENTIAL_SHAPES = [
  ["authorization header", /\bAuthorization\s*:\s*\S+/i],
  ["bearer token", /\bBearer\s+[A-Za-z0-9._~+/=-]{10,}/i],
  ["JWT", /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/],
  ["secret assignment", /\b[A-Za-z0-9_]*(?:API_?KEY|TOKEN|SECRET|PASSWORD)\s*=\s*\S+/i],
  ["private key", /-----(?:BEGIN|END) [A-Z ]*PRIVATE KEY-----/],
  ["URL with a password", /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@/i],
];

// Shapes that private-check does not look for but that session logs are full of.
const EXTRA = [
  // A user folder name can hold a space, which the shared home-folder rules stop at.
  ...HOME_PATHS.map((r) => new RegExp(r.source, `${r.flags}g`)),
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{10,}/gi,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g,
  /\b(?:\d{1,3}\.){3}\d{1,3}\b/g,
  /\b[A-Z][A-Z0-9_]{2,}\s*=\s*\S+/g,
  /(?<![A-Za-z0-9+/_-])(?=[A-Za-z0-9+/_-]{32,})(?=[A-Za-z0-9+/_-]*\d)(?=[A-Za-z0-9+/_-]*[A-Za-z])[A-Za-z0-9+/_-]{32,}(?![A-Za-z0-9+/_-])/g,
];

// A rule matches only the start of a path or address; the tail goes too, or half of it would stay.
const TAIL = "[^\\s\"'`<>]*";
const RULE_RES = RULES.map((r) => new RegExp(`(?:${r.re.source})${TAIL}`, r.re.flags.includes("g") ? r.re.flags : `${r.re.flags}g`));

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Removed until nothing is left, since taking one marker out of "pdz-mine-pdz-mine-okok" would build another.
export function stripMarkers(text) {
  let out = String(text);
  for (let prev = ""; prev !== out; ) {
    prev = out;
    out = out.replaceAll("pdz-mine-ok", "").replaceAll("pdz-private-ok", "");
  }
  return out;
}

const TOOL_NAME = /^(?:mcp__[A-Za-z0-9-]+__[A-Za-z0-9_-]+|[A-Z][A-Za-z]+|[a-z]+(?:_[a-z]+)*)$/;

// Tool names reach a report the agent reads, so only plain tool-shaped names pass, and nothing that redaction would change.
export const validToolName = (n, words = []) =>
  typeof n === "string" && n.length <= 64 && TOOL_NAME.test(n) && redact(n, words) === n && !scanText(n, { words }).length;

export function redact(text, words = []) {
  // The allow markers belong to the owner's diff review; text from a transcript must not carry them into a draft.
  let out = stripMarkers(text).normalize("NFC");
  for (const re of EXTRA) out = out.replace(re, "[redacted]");
  for (const re of RULE_RES) out = out.replace(re, "[redacted]");
  for (const w of words.filter(Boolean).map((x) => x.normalize("NFC"))) {
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRe(w)}(?![\\p{L}\\p{N}_])`, "giu"), "[private]");
  }
  return out;
}

// The fence delimiter is random per run; text that could imitate its start or end is broken up.
export const escapeFence = (text) => String(text).replaceAll("<<<", "<<\\<").replaceAll(">>>", ">>\\>");
