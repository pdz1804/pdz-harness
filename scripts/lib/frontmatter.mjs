// Reads the small YAML subset used in skill and doc front matter: scalars, one level of nesting, inline lists.
export function parseFrontMatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { data: null, body: text, bodyStart: 1 };
  const data = {};
  let parent = null;
  for (const raw of m[1].split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith("#")) continue;
    const nested = /^\s+/.test(raw);
    const kv = raw.trim().match(/^([\w-]+):\s*(.*)$/);
    if (!kv) continue;
    const [, key, value] = kv;
    if (nested && parent) {
      data[parent][key] = scalar(value);
    } else if (value === "") {
      data[key] = {};
      parent = key;
    } else {
      data[key] = scalar(value);
      parent = null;
    }
  }
  return { data, body: text.slice(m[0].length), bodyStart: m[0].split(/\n/).length };
}

function scalar(v) {
  const s = v.trim();
  if (/^\[.*\]$/.test(s)) return s.slice(1, -1).split(",").map((x) => unquote(x.trim())).filter(Boolean);
  return unquote(s);
}

const unquote = (s) => (/^(".*"|'.*')$/.test(s) ? s.slice(1, -1) : s);
