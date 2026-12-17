// The hidden line a review leaves behind. The merge gate and the status page must read it the same way.
const MARKER = /<!--\s*pdz-verdict:\s*(ready|must-fix|cannot-verify)((?:\s+[\w-]+=[\w.-]+)+)\s*-->/gi;

export function lastVerdict(body) {
  const all = [...String(body ?? "").matchAll(MARKER)];
  if (!all.length) return null;
  const m = all[all.length - 1];
  const attrs = Object.fromEntries([...m[2].matchAll(/([\w-]+)=([\w.-]+)/g)].map((a) => [a[1].toLowerCase(), a[2].toLowerCase()]));
  if (!/^[0-9a-f]{40}$/.test(attrs.sha ?? "")) return null;
  return { verdict: m[1].toLowerCase(), sha: attrs.sha, reviewer: attrs.reviewer ?? null };
}
