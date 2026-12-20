export const CARRY_KEY = "carryVerdictOverBaseMerge";

// Invalid setting values block instead of silently turning the carry off.
export function carryEnabled(config) {
  if (!config || !Object.hasOwn(config, CARRY_KEY)) return false;
  const value = config[CARRY_KEY];
  if (typeof value !== "boolean") throw new Error(`.pdz/config.json: "${CARRY_KEY}" must be true or false, not ${JSON.stringify(value)}`);
  return value;
}

const short = (sha) => String(sha ?? "").slice(0, 7);
const shaOf = (x) => String(typeof x === "string" ? x : x?.sha ?? "").toLowerCase();
const HUNK_NUMBERS = /^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/;
// GitHub returns at most this many commits and files in one compare; that many may hide the rest.
const MAX_COMPARE_COMMITS = 250;
const MAX_COMPARE_FILES = 300;

export function normalizePatch(patch) {
  return String(patch)
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.replace(HUNK_NUMBERS, "@@"))
    .join("\n");
}

function commitsOf(compare, label) {
  if (!compare || typeof compare !== "object" || compare.error) return { reason: `cannot read the ${label} commit list (${compare?.error ?? "no compare answer"}): a new verdict is needed` };
  if (compare.truncated) return { reason: `the ${label} commit list is truncated: a new verdict is needed` };
  if (!Array.isArray(compare.commits)) return { reason: `the ${label} commit list is missing: a new verdict is needed` };
  if (typeof compare.total_commits !== "number" || !Number.isFinite(compare.total_commits)) return { reason: `the ${label} commit list has no usable total: a new verdict is needed` };
  if (compare.commits.length >= MAX_COMPARE_COMMITS) return { reason: `the ${label} commit list may be truncated (${compare.commits.length} commits): a new verdict is needed` };
  if (compare.commits.length !== compare.total_commits) {
    return { reason: `the ${label} commit list is truncated (${compare.commits.length} of ${compare.total_commits}): a new verdict is needed` };
  }
  return { commits: compare.commits };
}

function filesOf(compare, label, baseRefName) {
  if (!Array.isArray(compare.files)) return { reason: `the ${label} patch against ${baseRefName} is missing: a new verdict is needed` };
  if (compare.files.length >= MAX_COMPARE_FILES) return { reason: `the ${label} patch against ${baseRefName} may be truncated (${compare.files.length} files): a new verdict is needed` };
  const files = new Map();
  for (const file of compare.files) {
    const name = file?.filename;
    if (typeof name !== "string" || !name) return { reason: `a file in the ${label} patch against ${baseRefName} has no name: a new verdict is needed` };
    if (typeof file.status !== "string" || !file.status) return { reason: `the ${label} entry for "${name}" against ${baseRefName} has no status: a new verdict is needed` };
    if (typeof file.patch !== "string" || !file.patch) return { reason: `the ${label} patch for "${name}" against ${baseRefName} is missing or truncated: a new verdict is needed` };
    const previous = file.previous_filename ?? null;
    if (previous !== null && typeof previous !== "string") return { reason: `the ${label} entry for "${name}" against ${baseRefName} has an invalid previous filename: a new verdict is needed` };
    files.set(name, { status: file.status, previous_filename: previous, patch: normalizePatch(file.patch) });
  }
  return { files };
}

// Pure: the merge gate fetched every compare answer already, so a carry can be judged without network.
export function judgeCarry({ headSha, baseRefName = "base", verdict, checksRefuse = false, compareJtoH, compareBaseToH, compareBaseToJ, parentCompares = {} }) {
  const head = String(headSha ?? "").toLowerCase();
  const judged = String(verdict?.sha ?? "").toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(head) || !/^[0-9a-f]{40}$/.test(judged)) return { ok: false, reason: "the verdict does not name a full commit sha: a new verdict is needed" };
  if (verdict?.reviewer !== "agent") return { ok: false, reason: `the verdict says reviewer=${verdict?.reviewer ?? "none"}, not agent: a new verdict is needed` };
  if (verdict?.verdict !== "ready") return { ok: false, reason: `the verdict on ${short(judged)} is ${verdict?.verdict}, not ready: a new verdict is needed` };
  if (checksRefuse) return { ok: false, reason: `the required checks are not green on head ${short(head)}: a new verdict is needed` };
  if (judged === head) return { ok: false, reason: "the verdict is for the head commit itself, not an older commit" };

  if (!compareJtoH || typeof compareJtoH !== "object" || compareJtoH.error) {
    return { ok: false, reason: `cannot compare ${short(judged)} with head ${short(head)} (${compareJtoH?.error ?? "no compare answer"}): a new verdict is needed` };
  }
  if (compareJtoH.status !== "ahead" || Number(compareJtoH.behind_by ?? 0) !== 0) {
    return { ok: false, reason: `verdict commit ${short(judged)} is not an ancestor of head ${short(head)}: a rebase, force-push or amended commit needs a new verdict` };
  }

  const headSide = commitsOf(compareBaseToH, "head");
  if (headSide.reason) return { ok: false, reason: headSide.reason };
  const verdictSide = commitsOf(compareBaseToJ, "judged");
  if (verdictSide.reason) return { ok: false, reason: verdictSide.reason };

  const judgedSet = new Set(verdictSide.commits.map(shaOf));
  const added = headSide.commits.filter((commit) => !judgedSet.has(shaOf(commit)));
  if (!added.length) return { ok: false, reason: `no commits were added between ${short(judged)} and head ${short(head)}: a new verdict is needed` };

  const nodes = added.map((commit) => {
    const sha = shaOf(commit);
    const parents = Array.isArray(commit?.parents) ? commit.parents.map(shaOf).filter(Boolean) : [];
    return { sha, parents };
  });
  for (const node of nodes) {
    if (node.parents.length !== 2) {
      return { ok: false, reason: `commit ${short(node.sha)} after the verdict has ${node.parents.length} parent${node.parents.length === 1 ? "" : "s"}, not a 2-parent merge: a new verdict is needed` };
    }
  }
  const byFirst = new Map();
  for (const node of nodes) {
    const list = byFirst.get(node.parents[0]) ?? [];
    list.push(node);
    byFirst.set(node.parents[0], list);
  }
  const seen = new Set();
  const chain = [];
  let previous = judged;
  while (previous !== head) {
    const next = byFirst.get(previous) ?? [];
    if (next.length !== 1) {
      const offending = nodes.find((node) => !seen.has(node.sha));
      if (!offending) return { ok: false, reason: `head ${short(head)} is not the end of the merge chain from ${short(judged)}: a new verdict is needed` };
      return { ok: false, reason: `commit ${short(offending.sha)}: first parent is ${short(offending.parents[0])}, not ${short(previous)}: the history was rewritten, get a new verdict` };
    }
    const node = next[0];
    if (seen.has(node.sha)) return { ok: false, reason: `commit ${short(node.sha)} repeats on the merge chain from ${short(judged)}: a new verdict is needed` };
    seen.add(node.sha);
    chain.push(node);
    previous = node.sha;
  }
  const offChain = nodes.find((node) => !seen.has(node.sha));
  if (offChain) {
    return { ok: false, reason: `commit ${short(offChain.sha)} is not on the first-parent chain from ${short(judged)} to head ${short(head)}: a new verdict is needed` };
  }
  const parentsBySha = new Map(Object.entries(parentCompares ?? {}).map(([key, value]) => [key.toLowerCase(), value]));
  for (const node of chain) {
    const second = node.parents[1];
    const parentCompare = parentsBySha.get(second);
    if (!parentCompare || typeof parentCompare !== "object" || parentCompare.error) {
      return { ok: false, reason: `cannot tell whether ${short(second)} is in ${baseRefName} (${parentCompare?.error ?? "no compare answer"}): a new verdict is needed` };
    }
    if (parentCompare.status !== "behind" && parentCompare.status !== "identical") {
      return { ok: false, reason: `commit ${short(node.sha)}: second parent ${short(second)} is not in ${baseRefName}: a new verdict is needed` };
    }
  }

  const headFiles = filesOf(compareBaseToH, "head", baseRefName);
  if (headFiles.reason) return { ok: false, reason: headFiles.reason };
  const verdictFiles = filesOf(compareBaseToJ, "judged commit", baseRefName);
  if (verdictFiles.reason) return { ok: false, reason: verdictFiles.reason };
  const addedFiles = [...headFiles.files.keys()].filter((name) => !verdictFiles.files.has(name));
  const droppedFiles = [...verdictFiles.files.keys()].filter((name) => !headFiles.files.has(name));
  if (addedFiles.length || droppedFiles.length) {
    const parts = [];
    if (addedFiles.length) parts.push(`added ${addedFiles.join(", ")}`);
    if (droppedFiles.length) parts.push(`dropped ${droppedFiles.join(", ")}`);
    return { ok: false, reason: `the file list against ${baseRefName} differs from the judged commit (${parts.join("; ")}): a new verdict is needed` };
  }
  const fileKind = (file) => `${file.status}${file.previous_filename ? ` from "${file.previous_filename}"` : ""}`;
  for (const [name, headFile] of headFiles.files) {
    const verdictFile = verdictFiles.files.get(name);
    if (headFile.status !== verdictFile.status || headFile.previous_filename !== verdictFile.previous_filename) {
      return { ok: false, reason: `the status of "${name}" against ${baseRefName} differs from the judged commit (${fileKind(verdictFile)} to ${fileKind(headFile)}): a new verdict is needed` };
    }
    if (verdictFile.patch !== headFile.patch) {
      return { ok: false, reason: `the patch for "${name}" against ${baseRefName} differs from the judged commit: a conflict resolution or edit needs a new verdict` };
    }
  }
  return { ok: true, sha: judged, merges: added.length };
}
