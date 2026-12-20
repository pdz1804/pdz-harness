import "./git-env.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { carryEnabled, judgeCarry, normalizePatch } from "../scripts/lib/carry.mjs";

const B0 = "1".repeat(40);
const B1 = "2".repeat(40);
const J = "a".repeat(40);
const M1 = "b".repeat(40);
const H2 = "d".repeat(40);
const OTHER = "e".repeat(40);

const commit = (sha, parents) => ({ sha, parents: parents.map((p) => ({ sha: p })) });
const PATCH = "@@ -1,3 +1,3 @@ function a()\n same\n-old\n+new";
const SHIFTED = "@@ -20,5 +22,5 @@ function a()\n same\n-old\n+new";
const FILES = [{ filename: "src/a.js", status: "modified", patch: PATCH }];
const READY = { sha: J, verdict: "ready", reviewer: "agent" };
const refused = (r, re) => {
  assert.equal(r.ok, false);
  assert.match(r.reason, re);
};

function oneMerge(over = {}) {
  return {
    headSha: M1,
    baseRefName: "main",
    verdict: READY,
    compareJtoH: { status: "ahead", behind_by: 0, ahead_by: 1, total_commits: 1, commits: [commit(M1, [J, B0])] },
    compareBaseToH: { status: "ahead", behind_by: 0, ahead_by: 2, total_commits: 2, commits: [commit(J, [B0]), commit(M1, [J, B0])], files: FILES },
    compareBaseToJ: { status: "ahead", behind_by: 0, ahead_by: 1, total_commits: 1, commits: [commit(J, [B0])], files: FILES },
    parentCompares: { [B0]: { status: "identical" } },
    ...over,
  };
}

function twoChained(over = {}) {
  return {
    headSha: H2,
    baseRefName: "main",
    verdict: READY,
    compareJtoH: { status: "ahead", behind_by: 0, ahead_by: 2, total_commits: 2, commits: [commit(M1, [J, B0]), commit(H2, [M1, B1])] },
    compareBaseToH: { status: "ahead", behind_by: 0, ahead_by: 3, total_commits: 3, commits: [commit(J, [B0]), commit(M1, [J, B0]), commit(H2, [M1, B1])], files: FILES },
    compareBaseToJ: { status: "diverged", behind_by: 1, ahead_by: 1, total_commits: 1, commits: [commit(J, [B0])], files: [{ filename: "src/a.js", status: "modified", patch: SHIFTED }] },
    parentCompares: { [B0]: { status: "behind" }, [B1]: { status: "identical" } },
    ...over,
  };
}

test("the carry setting defaults off, reads true, and refuses a non-boolean", () => {
  assert.equal(carryEnabled({}), false);
  assert.equal(carryEnabled(null), false);
  assert.equal(carryEnabled({ carryVerdictOverBaseMerge: false }), false);
  assert.equal(carryEnabled({ carryVerdictOverBaseMerge: true }), true);
  for (const value of ["true", 1, null, {}]) {
    assert.throws(() => carryEnabled({ carryVerdictOverBaseMerge: value }), /carryVerdictOverBaseMerge.*must be true or false/);
  }
});

test("hunk-header line numbers are stripped before comparing patches", () => {
  assert.equal(normalizePatch(PATCH), normalizePatch(SHIFTED));
  assert.notEqual(normalizePatch("-a\n+b"), normalizePatch("-a\n+c"));
  assert.notEqual(normalizePatch(PATCH), normalizePatch(PATCH.replace(/\n/g, "\r\n")));
});

test("a patch whose line endings change from CRLF to LF refuses the carry", () => {
  const f = oneMerge();
  const crlf = PATCH.replace(/\n/g, "\r\n");
  refused(
    judgeCarry({
      ...f,
      compareBaseToJ: { ...f.compareBaseToJ, files: [{ filename: "src/a.js", status: "modified", patch: crlf }] },
    }),
    /patch for "src\/a\.js" against main differs.*conflict resolution/,
  );
});

test("one clean base merge carries the verdict", () => {
  assert.deepEqual(judgeCarry(oneMerge()), { ok: true, sha: J, merges: 1 });
});

test("two chained clean base merges carry the verdict", () => {
  assert.deepEqual(judgeCarry(twoChained()), { ok: true, sha: J, merges: 2 });
});

test("a rebase refuses because the judged commit is not an ancestor of head", () => {
  const f = oneMerge();
  refused(judgeCarry({ ...f, compareJtoH: { ...f.compareJtoH, status: "diverged", behind_by: 1 } }), /not an ancestor.*rebase/);
});

test("an amended judged commit refuses because it is not an ancestor of head", () => {
  const f = oneMerge();
  refused(judgeCarry({ ...f, compareJtoH: { ...f.compareJtoH, status: "behind", behind_by: 1 } }), /not an ancestor.*amended/);
});

test("a merge commit with 3 or more parents refuses", () => {
  const f = oneMerge();
  const three = commit(M1, [J, B0, OTHER]);
  refused(
    judgeCarry({
      ...f,
      compareJtoH: { ...f.compareJtoH, commits: [three] },
      compareBaseToH: { ...f.compareBaseToH, commits: [commit(J, [B0]), three] },
    }),
    /3 parents, not a 2-parent merge/,
  );
});

test("a commit added after the verdict that is not a merge refuses", () => {
  const f = oneMerge();
  const single = commit(M1, [J]);
  refused(
    judgeCarry({
      ...f,
      compareJtoH: { ...f.compareJtoH, commits: [single] },
      compareBaseToH: { ...f.compareBaseToH, commits: [commit(J, [B0]), single] },
    }),
    /1 parent, not a 2-parent merge/,
  );
});

test("a first parent outside the chain refuses", () => {
  const f = oneMerge();
  const rewritten = commit(M1, [OTHER, B0]);
  refused(
    judgeCarry({
      ...f,
      compareJtoH: { ...f.compareJtoH, commits: [rewritten] },
      compareBaseToH: { ...f.compareBaseToH, commits: [commit(J, [B0]), rewritten] },
    }),
    /first parent is eeeeeee, not aaaaaaa/,
  );
});

test("a second parent outside base history refuses", () => {
  refused(judgeCarry(oneMerge({ parentCompares: { [B0]: { status: "ahead" } } })), /second parent 1111111 is not in main/);
});

test("a conflict resolution that changes a file patch refuses", () => {
  const f = oneMerge();
  refused(
    judgeCarry({
      ...f,
      compareBaseToH: { ...f.compareBaseToH, files: [{ filename: "src/a.js", status: "modified", patch: "@@ -1,3 +1,3 @@ function a()\n same\n-old\n+other" }] },
    }),
    /patch for "src\/a\.js" against main differs.*conflict resolution/,
  );
});

test("a file whose status or previous filename differs from the judged commit refuses", () => {
  const f = oneMerge();
  const deletion = "@@ -1 +0,0 @@\n-x";
  refused(
    judgeCarry({
      ...f,
      compareBaseToJ: { ...f.compareBaseToJ, files: [{ filename: "a.txt", status: "removed", patch: deletion }] },
      compareBaseToH: { ...f.compareBaseToH, files: [{ filename: "a.txt", status: "modified", patch: deletion }] },
    }),
    /status of "a\.txt" against main differs from the judged commit \(removed to modified\)/,
  );
  refused(
    judgeCarry({
      ...f,
      compareBaseToJ: { ...f.compareBaseToJ, files: [{ filename: "src/a.js", status: "renamed", previous_filename: "src/old.js", patch: PATCH }] },
      compareBaseToH: { ...f.compareBaseToH, files: [{ filename: "src/a.js", status: "renamed", previous_filename: "src/other.js", patch: PATCH }] },
    }),
    /status of "src\/a\.js" against main differs from the judged commit \(renamed from "src\/old\.js" to renamed from "src\/other\.js"\)/,
  );
  refused(
    judgeCarry({ ...f, compareBaseToH: { ...f.compareBaseToH, files: [{ filename: "src/a.js", patch: PATCH }] } }),
    /entry for "src\/a\.js" against main has no status/,
  );
  refused(
    judgeCarry({ ...f, compareBaseToH: { ...f.compareBaseToH, files: [{ filename: "src/a.js", status: "modified", previous_filename: 7, patch: PATCH }] } }),
    /entry for "src\/a\.js" against main has an invalid previous filename/,
  );
});

test("a file added to the pull request refuses", () => {
  const f = oneMerge();
  refused(
    judgeCarry({
      ...f,
      compareBaseToH: { ...f.compareBaseToH, files: [...FILES, { filename: "src/b.js", status: "added", patch: "@@ -0,0 +1 @@\n+x" }] },
    }),
    /file list against main differs.*added src\/b\.js/,
  );
});

test("a file dropped from the pull request refuses", () => {
  const f = oneMerge();
  refused(judgeCarry({ ...f, compareBaseToH: { ...f.compareBaseToH, files: [] } }), /file list against main differs.*dropped src\/a\.js/);
});

test("a missing, absent or truncated patch refuses", () => {
  const f = oneMerge();
  refused(judgeCarry({ ...f, compareBaseToH: { ...f.compareBaseToH, files: [{ filename: "src/a.js", status: "modified" }] } }), /missing or truncated/);
  refused(judgeCarry({ ...f, compareBaseToH: { ...f.compareBaseToH, files: [{ filename: "src/a.js", status: "modified", patch: null }] } }), /missing or truncated/);
  refused(judgeCarry({ ...f, compareBaseToH: { ...f.compareBaseToH, files: [{ filename: "src/a.js", status: "modified", patch: "" }] } }), /missing or truncated/);
  refused(judgeCarry({ ...f, compareBaseToJ: { ...f.compareBaseToJ, files: undefined } }), /judged commit patch against main is missing/);
});

test("a truncated or unreadable commit list refuses before the files are read", () => {
  const f = oneMerge();
  refused(judgeCarry({ ...f, compareBaseToH: { ...f.compareBaseToH, truncated: true, files: undefined } }), /head commit list is truncated/);
  for (const total of [undefined, null, "2", Number.NaN, Number.POSITIVE_INFINITY]) {
    const withoutTotal = { ...f.compareBaseToH };
    if (total === undefined) delete withoutTotal.total_commits;
    else withoutTotal.total_commits = total;
    refused(judgeCarry({ ...f, compareBaseToH: withoutTotal }), /head commit list has no usable total/);
  }
  refused(judgeCarry({ ...f, compareBaseToH: { ...f.compareBaseToH, total_commits: 5 } }), /head commit list is truncated \(2 of 5\)/);
  const full = Array.from({ length: 250 }, (_, i) => commit(i.toString(16).padStart(40, "0"), [J, B0]));
  refused(judgeCarry({ ...f, compareBaseToH: { ...f.compareBaseToH, commits: full, total_commits: 250 } }), /head commit list may be truncated \(250 commits\)/);
  refused(judgeCarry({ ...f, compareBaseToJ: { ...f.compareBaseToJ, commits: undefined } }), /judged commit list is missing/);
});

test("a files list cut at the compare limit refuses separately from the commit list", () => {
  const f = oneMerge();
  const many = Array.from({ length: 300 }, (_, i) => ({ filename: `f${i}.js`, status: "modified", patch: "@@ -1 +1 @@\n+x" }));
  refused(judgeCarry({ ...f, compareBaseToH: { ...f.compareBaseToH, files: many } }), /head patch against main may be truncated \(300 files\)/);
  const justUnder = many.slice(0, 299);
  assert.deepEqual(
    judgeCarry({ ...f, compareBaseToH: { ...f.compareBaseToH, files: justUnder }, compareBaseToJ: { ...f.compareBaseToJ, files: justUnder } }),
    { ok: true, sha: J, merges: 1 },
  );
});

test("a verdict that is not ready refuses", () => {
  refused(judgeCarry(oneMerge({ verdict: { ...READY, verdict: "must-fix" } })), /must-fix, not ready/);
  refused(judgeCarry(oneMerge({ verdict: { ...READY, verdict: "cannot-verify" } })), /cannot-verify, not ready/);
});

test("a verdict that does not say reviewer=agent refuses", () => {
  refused(judgeCarry(oneMerge({ verdict: { ...READY, reviewer: "bot" } })), /reviewer=bot, not agent/);
});

test("required checks that are not green on the head refuse the carry", () => {
  refused(judgeCarry(oneMerge({ checksRefuse: true })), /required checks are not green/);
});

test("a missing or failed compare with the head refuses the carry", () => {
  const f = oneMerge();
  refused(judgeCarry({ ...f, compareJtoH: undefined }), /cannot compare aaaaaaa with head bbbbbbb \(no compare answer\)/);
  refused(judgeCarry({ ...f, compareJtoH: null }), /cannot compare aaaaaaa with head bbbbbbb \(no compare answer\)/);
  refused(judgeCarry({ ...f, compareJtoH: { error: "HTTP 500" } }), /cannot compare aaaaaaa with head bbbbbbb \(HTTP 500\)/);
});

test("a missing or failed compare for either commit list refuses the carry", () => {
  const f = oneMerge();
  refused(judgeCarry({ ...f, compareBaseToH: undefined }), /cannot read the head commit list \(no compare answer\)/);
  refused(judgeCarry({ ...f, compareBaseToH: { ...f.compareBaseToH, error: "HTTP 502" } }), /cannot read the head commit list \(HTTP 502\)/);
  refused(judgeCarry({ ...f, compareBaseToJ: undefined }), /cannot read the judged commit list \(no compare answer\)/);
  refused(judgeCarry({ ...f, compareBaseToJ: { ...f.compareBaseToJ, error: "HTTP 503" } }), /cannot read the judged commit list \(HTTP 503\)/);
});

test("a missing or failed compare for a second parent refuses the carry", () => {
  const f = oneMerge();
  refused(judgeCarry({ ...f, parentCompares: {} }), /cannot tell whether 1111111 is in main \(no compare answer\)/);
  refused(judgeCarry({ ...f, parentCompares: { [B0]: { error: "HTTP 504" } } }), /cannot tell whether 1111111 is in main \(HTTP 504\)/);
});

test("a judged commit reported ahead but behind the head refuses the carry", () => {
  const f = oneMerge();
  refused(judgeCarry({ ...f, compareJtoH: { ...f.compareJtoH, status: "ahead", behind_by: 2 } }), /is not an ancestor of head/);
});

test("a head or verdict commit that is not a full sha refuses the carry", () => {
  const f = oneMerge();
  for (const sha of [undefined, "abc123", "a".repeat(39), "g".repeat(40)]) {
    refused(judgeCarry({ ...f, verdict: { ...READY, sha } }), /does not name a full commit sha/);
    refused(judgeCarry({ ...f, headSha: sha }), /does not name a full commit sha/);
  }
});

test("a verdict naming the head itself is not an older commit and refuses the carry", () => {
  refused(judgeCarry(oneMerge({ headSha: J })), /head commit itself, not an older commit/);
});

test("a file entry with no name refuses the carry", () => {
  const f = oneMerge();
  refused(judgeCarry({ ...f, compareBaseToH: { ...f.compareBaseToH, files: [{ status: "modified", patch: PATCH }] } }), /has no name/);
  refused(judgeCarry({ ...f, compareBaseToH: { ...f.compareBaseToH, files: [{ filename: "", status: "modified", patch: PATCH }] } }), /has no name/);
});

test("a merge chain that does not end at the head or holds an extra commit refuses", () => {
  const f = oneMerge();
  const M2 = "c".repeat(40);
  refused(
    judgeCarry({ ...f, headSha: H2, compareBaseToH: { ...f.compareBaseToH, total_commits: 2, commits: [commit(J, [B0]), commit(M1, [J, B0])] } }),
    /head ddddddd is not the end of the merge chain from aaaaaaa/,
  );
  const side = commit(M2, [OTHER, B0]);
  refused(
    judgeCarry({
      ...f,
      compareBaseToH: { ...f.compareBaseToH, total_commits: 3, commits: [commit(J, [B0]), commit(M1, [J, B0]), side] },
    }),
    /commit ccccccc is not on the first-parent chain from aaaaaaa to head bbbbbbb/,
  );
  refused(
    judgeCarry({
      ...f,
      headSha: H2,
      compareBaseToH: {
        ...f.compareBaseToH,
        total_commits: 4,
        commits: [commit(J, [B0]), commit(M1, [J, B0]), commit(M2, [M1, B0]), commit(M1, [M2, B0])],
      },
    }),
    /commit bbbbbbb repeats on the merge chain from aaaaaaa/,
  );
});
