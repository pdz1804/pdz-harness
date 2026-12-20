const KEYWORDS = /\b(?:(?:closes|fixes|resolves|refs)\s+#(\d+)|part\s+of\s+#(\d+))\b/gi;

// GitHub does not read issue keywords inside code spans or fenced blocks, so neither may the tools.
function withoutCode(text) {
  let fence = null;
  const lines = [];
  for (const line of String(text ?? "").split(/\r?\n/)) {
    if (fence) {
      const close = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(line);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) fence = null;
      lines.push("");
      continue;
    }
    const open = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (open) {
      fence = open[1];
      lines.push("");
      continue;
    }
    lines.push(line.replace(/(`+)[\s\S]*?\1/g, " "));
  }
  return lines.join("\n");
}

export function issueLinks(body) {
  const found = new Set();
  for (const match of withoutCode(body).matchAll(KEYWORDS)) found.add(Number(match[1] ?? match[2]));
  return [...found];
}

export const hasIssueLink = (body) => issueLinks(body).length > 0;
