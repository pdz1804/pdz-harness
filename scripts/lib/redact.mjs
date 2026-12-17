import { RULES, scanText, wordPattern } from "../private-check.mjs";

// Git Bash, WSL and Cygwin spell the same folders as /c/Users/..., /mnt/c/Users/... and /cygdrive/c/Users/...; some
// systems keep homes under /usr or /var; Windows also accepts a path with no drive. A user folder name can hold a space.
export const HOME_PATHS = [
  /\b[A-Za-z]:[\\/]+Users[\\/]+[^\\/"'`<>\r\n]+(?:[\\/][^\s"'`<>]*)?/i,
  /(?<![\w.~-])(?:\/mnt|\/cygdrive|\/usr|\/var)?\/(?:[a-z]\/)?(?:Users|home)\/[^/"'`<>\r\n]+(?:\/[^\s"'`<>]*)?/i,
  /(?<![\w.~:-])\\{1,2}Users\\{1,2}[^\\/"'`<>\r\n]+(?:[\\/][^\s"'`<>]*)?/i,
];

// A web route such as GET /users/42 reads like a home folder. Only one written after an HTTP verb, with a lowercase root
// followed by a number or a placeholder, counts, so an owner who marks the line cannot let a real folder through with it.
const REST_ROUTE = /(?<=\b(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)[ \t]{1,8}["'`]?)\/users\/(?![^\s"'`]*\.\.)(?:\d+|:[A-Za-z_]\w*|\{\w+\})(?=$|[\/\s?#),.;:"'`])/g;
export const dropRoutes = (line) => line.replace(REST_ROUTE, "<route>");

// A variable or a reference into code names a secret without holding it, but only when it is the whole value.
const WHOLE = "(?=[.,;:!?)\\]}|\"'`]*(?:\\s|$))";
const VARIABLE = "\\$(?:[A-Za-z_]\\w*|\\{\\{[^}\\r\\n]{0,256}\\}\\}|\\{[\\w.:-]{0,256}\\}|\\([^)\\r\\n]{0,256}\\))";
const REFERENCE =
  "(?:process\\.env|import\\.meta\\.env|os\\.environ|os\\.getenv|env|config|cfg|settings|secrets|options|opts|self|this|ctx|vars)" +
  "(?:\\.[A-Za-z_]\\w*|\\[\\s*[\"']?\\w+[\"']?\\s*\\]|\\(\\s*[\"']?\\w+[\"']?\\s*\\))+";
// Words that follow a keyword in prose, type declarations and settings, and placeholders, are not values.
const NOT_A_VALUE = [
  "(?![\"']?(?:[<{\\[]|\\*{3}))",
  `(?!(?:\"(?:${VARIABLE}|${REFERENCE})\"|'(?:${VARIABLE}|${REFERENCE})'|\`(?:${VARIABLE}|${REFERENCE})\`|(?:${VARIABLE}|${REFERENCE}))${WHOLE})`,
  "(?!(?:the|an?|your|see|ask)\\s)",
  "(?!(?:string|number|boolean|true|false|null|none|undefined|inherit|required|optional|redacted)(?![^\\s,;|)\\]}]))",
].join("");
const KEYWORD_NAME = "(?<![A-Za-z0-9_-])[A-Za-z0-9_-]*(?:password|passwd|passphrase|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key)";
const KEYWORD = `${KEYWORD_NAME}[\"'*\`]*[ \\t]*:(?!:)=?[* \\t]*`;
const FIRST = "[^\\s\"'*=]";
const REST = "[^\\s\"']";
// Lint blocks a draft with no way to mark it through, so there a plain word counts only when nothing follows it; anything
// more reads as a sentence. Lint only tests, so each length is capped, or a long run of keywords is scanned once per keyword.
const KEYWORD_CREDENTIAL = new RegExp(
  `${KEYWORD}${NOT_A_VALUE}(?:${[
    `"[^"\\r\\n]+"|'[^'\\r\\n]+'`,
    `(?=${REST}{0,256}[0-9@#$%^&+=_~|\\\\/])${FIRST}${REST}{0,256}`,
    `${FIRST}${REST}{0,256}(?=[ \\t]*(?:$|\\|))`,
    `${FIRST}${REST}{256}`,
  ].join("|")})`,
  "i",
);
const ASSIGNMENT = new RegExp(`${KEYWORD_NAME}\\s*=\\s*\\S+`, "i");

// Credential shapes with few false positives, so lint can refuse them outright.
export const CREDENTIAL_SHAPES = [
  ["authorization header", /\bAuthorization\s*:\s*\S+/i],
  ["bearer token", /\bBearer\s+[A-Za-z0-9._~+/=-]{10,}/i],
  ["JWT", /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/],
  ["secret assignment", ASSIGNMENT],
  ["keyword credential", KEYWORD_CREDENTIAL],
  ["private key", /-----(?:BEGIN|END) [A-Z ]*PRIVATE KEY-----/],
  // One scheme character is enough to ask for; matching the whole scheme rescans a long joined word from every hyphen.
  ["URL with a password", /[a-z0-9+.-]:\/\/[^\s/:@]+:[^\s/@]+@/i],
];

// Shapes that private-check does not look for but that session logs are full of.
const EXTRA = [
  // A user folder name can hold a space, which the shared home-folder rules stop at.
  ...HOME_PATHS.map((r) => new RegExp(r.source, `${r.flags}g`)),
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{10,}/gi,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g,
  /\b(?:\d{1,3}\.){3}\d{1,3}\b/g,
  /(?<![A-Za-z0-9+/_-])(?=[A-Za-z0-9+/_-]{32,})(?=[A-Za-z0-9+/_-]*\d)(?=[A-Za-z0-9+/_-]*[A-Za-z])[A-Za-z0-9+/_-]{32,}(?![A-Za-z0-9+/_-])/g,
];

// An unquoted value can contain spaces, but an empty assignment must leave the next line alone.
const QUOTED_VALUE = /(?:"(?:[^"\\\r\n\u2028\u2029]|\\.)*"|'(?:[^'\\\r\n\u2028\u2029]|\\.)*')/.source;
const SET_TO = `[ \\t]*=[ \\t]*(?:${QUOTED_VALUE}\\S*|(?=\\S).+)`;
// An earlier rule may have replaced just the first word, so a bare marker is spared only at the end of the line.
const MARK_ONLY = /(?!(?:"\[redacted\]"|'\[redacted\]'|`\[redacted\]`)[.,;)\]}]*(?:\s|$)|\[redacted\][.,;)\]}]*[ \t]*$)/.source;
// Run after private words so the value is removed even if the variable name was replaced.
const VALUES = [
  new RegExp(`(?:\\b[A-Z][A-Z0-9_]{2,}|\\[(?:private|redacted)\\])${SET_TO}`, "g"),
  new RegExp(`${KEYWORD_NAME}${SET_TO}`, "gi"),
  new RegExp(`${KEYWORD}${MARK_ONLY}(?:${QUOTED_VALUE}\\S*|[^\\s*=].*)`, "gim"),
];

// A rule matches only the start of a path or address; the tail goes too, or half of it would stay.
const TAIL = "[^\\s\"'`<>]*";
const RULE_RES = RULES.map((r) => new RegExp(`(?:${r.re.source})${TAIL}`, r.re.flags.includes("g") ? r.re.flags : `${r.re.flags}g`));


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

function redactForm(text, words, form) {
  // The allow markers belong to the owner's diff review; text from a transcript must not carry them into a draft.
  let out = stripMarkers(text.normalize(form));
  for (const re of EXTRA) out = out.replace(re, "[redacted]");
  for (const re of RULE_RES) out = out.replace(re, "[redacted]");
  for (const w of words.filter((x) => x?.trim())) out = out.replace(wordPattern(w.normalize(form), { wrap: true, flags: "giu" }), "[private]");
  return out;
}

// The second pass reads fullwidth and other compatibility forms as plain ones. It runs second because folding can also
// glue a mark such as a trademark sign onto a word that the first pass still sees apart.
export function redact(text, words = []) {
  const once = redactForm(String(text), words, "NFC");
  // Most text folds to itself, and then a second pass over every rule would only cost time.
  const read = once.normalize("NFKC") === once ? once : redactForm(once, words, "NFKC");
  return VALUES.reduce((out, re) => out.replace(re, "[redacted]"), read);
}

// The fence delimiter is random per run; text that could imitate its start or end is broken up.
export const escapeFence = (text) => String(text).replaceAll("<<<", "<<\\<").replaceAll(">>>", ">>\\>");
