const KEYWORDS = /\b(?:(?:closes|fixes|resolves|refs)\s+#(\d+)|part\s+of\s+#(\d+))\b/gi;
const CODE_SPAN = /(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g;

// GitHub does not read issue keywords inside code spans or fenced blocks, so neither may the tools.
// A code span may run over several lines, but a fenced block ends any paragraph around it.
function withoutCode(text) {
  let fence = null;
  const blocks = [];
  let current = [];
  const flush = () => {
    if (current.length) blocks.push(current.join("\n"));
    current = [];
  };
  for (const line of String(text ?? "").split(/\r?\n/)) {
    if (fence) {
      const close = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(line);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) fence = null;
      continue;
    }
    const open = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (open) {
      fence = open[1];
      flush();
      continue;
    }
    current.push(line);
  }
  flush();
  return blocks.map((block) => block.replace(CODE_SPAN, " ")).join("\n");
}

export function issueLinks(body) {
  const found = new Set();
  for (const match of withoutCode(body).matchAll(KEYWORDS)) found.add(Number(match[1] ?? match[2]));
  return [...found];
}

export const hasIssueLink = (body) => issueLinks(body).length > 0;
