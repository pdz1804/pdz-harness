import "./git-env.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { main } from "../scripts/approvals.mjs";

const NOW = "2026-12-20T12:00:00Z";
const OWNER = "owner-login";
const REPO = "owner/name";
const EXPIRES = "2027-01-15";

const entry = (over = {}) => ({
  id: "sa-1",
  approvedBy: OWNER,
  scope: ["release"],
  repo: REPO,
  expires: EXPIRES,
  note: "release it without asking",
  ...over,
});
const settingsWith = (over = {}) => ({ ownerLogin: OWNER, standingApprovals: [entry()], ...over });

async function withHome(settings, fn) {
  const dir = mkdtempSync(join(tmpdir(), "pdz-approvals-"));
  const home = join(dir, "home");
  mkdirSync(home);
  if (settings !== undefined) writeFileSync(join(home, "settings.json"), `${JSON.stringify(settings, null, 2)}\n`);
  const prev = process.env.PDZ_HOME;
  process.env.PDZ_HOME = home;
  try {
    return await fn(home);
  } finally {
    if (prev === undefined) delete process.env.PDZ_HOME;
    else process.env.PDZ_HOME = prev;
    rmSync(dir, { recursive: true, force: true });
  }
}

async function quiet(fn) {
  const out = [];
  const err = [];
  const writeOut = process.stdout.write;
  const writeErr = process.stderr.write;
  process.stdout.write = (s) => {
    out.push(String(s));
    return true;
  };
  process.stderr.write = (s) => {
    err.push(String(s));
    return true;
  };
  try {
    const code = await fn();
    return { code, out: out.join(""), err: err.join("") };
  } finally {
    process.stdout.write = writeOut;
    process.stderr.write = writeErr;
  }
}

const run = (settings, argv, deps = {}) =>
  withHome(settings, () => quiet(() => main(argv, { now: NOW, stdin: { isTTY: false }, ...deps })));

const check = (settings, { scope = "release", repo = REPO } = {}, deps = {}) =>
  run(settings, ["check", "--scope", scope, "--repo", repo, "--json"], deps);

const blockedWith = (res, pattern) => {
  assert.equal(res.code, 1);
  assert.match(res.out, pattern);
};

test("approvals check passes a live entry and cites its id", async () => {
  const res = await check(settingsWith());
  assert.equal(res.code, 0);
  const data = JSON.parse(res.out);
  assert.equal(data.status, "ok");
  assert.equal(data.id, "sa-1");
});

test("approvals check accepts an entry expiring exactly 90 days from now", async () => {
  const res = await check(settingsWith({ standingApprovals: [entry({ expires: "2027-03-20" })] }));
  assert.equal(res.code, 0);
});

test("approvals check refuses approvedBy that is not the settings owner login", async () => {
  const res = await check(settingsWith({ standingApprovals: [entry({ approvedBy: "someone-else" })] }));
  blockedWith(res, /ownerLogin/i);
});

test("approvals check refuses settings without an owner login", async () => {
  const res = await check({ standingApprovals: [entry()] });
  blockedWith(res, /ownerLogin/i);
});

test("approvals check refuses an empty scope list", async () => {
  const res = await check(settingsWith({ standingApprovals: [entry({ scope: [] })] }));
  blockedWith(res, /scope must be a non-empty list/);
});

test("approvals check refuses a wildcard scope", async () => {
  const res = await check(settingsWith({ standingApprovals: [entry({ scope: ["*"] })] }));
  blockedWith(res, /scope must list only release or login/);
});

test("approvals check refuses a scope outside the enumerated ones", async () => {
  const res = await check(settingsWith({ standingApprovals: [entry({ scope: ["deploy"] })] }));
  blockedWith(res, /scope must list only release or login/);
});

test("approvals check refuses an entry listing the requested scope with an unknown or wildcard scope", async () => {
  for (const scope of [["release", "deploy"], ["release", "*"]]) {
    const res = await check(settingsWith({ standingApprovals: [entry({ scope })] }));
    blockedWith(res, /scope must list only release or login/);
  }
});

test("approvals check refuses a requested scope outside the enumerated ones", async () => {
  const res = await check(settingsWith(), { scope: "deploy" });
  blockedWith(res, /requested scope must be one of release, login/);
});

test("approvals check refuses an entry whose scope lacks the requested one", async () => {
  const res = await check(settingsWith(), { scope: "login" });
  blockedWith(res, /no standing approval covers/);
});

test("approvals check refuses an entry for another repository", async () => {
  const res = await check(settingsWith(), { repo: "owner/other" });
  blockedWith(res, /no standing approval covers/);
});

test("approvals check refuses a missing expiry", async () => {
  const { expires, ...withoutExpires } = entry();
  const res = await check(settingsWith({ standingApprovals: [withoutExpires] }));
  blockedWith(res, /expires/);
});

test("approvals check refuses an unparseable expiry", async () => {
  for (const bad of ["2027-02-30", "next week", "2027-1-5", 20270115]) {
    const res = await check(settingsWith({ standingApprovals: [entry({ expires: bad })] }));
    blockedWith(res, /expires/);
  }
});

test("approvals check refuses an expired approval", async () => {
  const res = await check(settingsWith({ standingApprovals: [entry({ expires: "2026-12-19" })] }));
  blockedWith(res, /expired/);
});

test("approvals check refuses an expiry more than 90 days away", async () => {
  const res = await check(settingsWith({ standingApprovals: [entry({ expires: "2027-03-21" })] }));
  blockedWith(res, /90 days/);
});

test("approvals check refuses an entry with extra keys", async () => {
  const res = await check(settingsWith({ standingApprovals: [{ ...entry(), extra: true }] }));
  blockedWith(res, /unexpected key/);
});

test("approvals check refuses approvedBy equal to the decider", async () => {
  const res = await check(settingsWith({ decider: "the-decider", standingApprovals: [entry({ approvedBy: "the-decider" })] }));
  blockedWith(res, /approvedBy is the decider/);
  const sameName = await check(settingsWith({ ownerLogin: "the-decider", decider: "the-decider", standingApprovals: [entry({ approvedBy: "the-decider" })] }));
  blockedWith(sameName, /approvedBy is the decider/);
});

test("approvals check refuses approvedBy that is an agent or worker login", async () => {
  for (const login of ["pdz-worker", "release-agent", "review[bot]"]) {
    const res = await check(settingsWith({ ownerLogin: login, standingApprovals: [entry({ approvedBy: login })] }));
    blockedWith(res, /agent or worker/);
  }
});

test("approvals add exits with usage when stdin is not a TTY", async () => {
  const res = await withHome({ ownerLogin: OWNER }, async (home) => {
    const out = await quiet(() => main(["add", "--scope", "release", "--repo", REPO, "--expires", EXPIRES, "--note", "x"], { now: NOW, stdin: { isTTY: false } }));
    assert.equal(JSON.parse(readFileSync(join(home, "settings.json"), "utf8")).standingApprovals, undefined);
    return out;
  });
  assert.equal(res.code, 64);
  assert.match(res.err, /TTY/);
});

test("approvals add writes a live entry from a terminal and check passes it", async () => {
  const added = await withHome({ ownerLogin: OWNER }, async (home) => {
    const res = await quiet(() =>
      main(["add", "--scope", "release", "--repo", REPO, "--expires", EXPIRES, "--note", "release without asking"], { now: NOW, stdin: { isTTY: true } }),
    );
    return { res, settings: JSON.parse(readFileSync(join(home, "settings.json"), "utf8")) };
  });
  assert.equal(added.res.code, 0);
  const list = added.settings.standingApprovals;
  assert.equal(list.length, 1);
  assert.match(list[0].id, /^sa-[0-9a-f]+$/);
  assert.deepEqual(
    { approvedBy: list[0].approvedBy, scope: list[0].scope, repo: list[0].repo, expires: list[0].expires, note: list[0].note },
    { approvedBy: OWNER, scope: ["release"], repo: REPO, expires: EXPIRES, note: "release without asking" },
  );
  assert.ok(added.res.out.includes(list[0].id));
  const res = await check(added.settings);
  assert.equal(res.code, 0);
  assert.equal(JSON.parse(res.out).id, list[0].id);
});

test("approvals add refuses an expiry more than 90 days away and writes nothing", async () => {
  await withHome({ ownerLogin: OWNER }, async (home) => {
    const res = await quiet(() =>
      main(["add", "--scope", "release", "--repo", REPO, "--expires", "2027-03-21"], { now: NOW, stdin: { isTTY: true } }),
    );
    assert.equal(res.code, 1);
    assert.match(res.out, /90 days/);
    assert.equal(JSON.parse(readFileSync(join(home, "settings.json"), "utf8")).standingApprovals, undefined);
  });
});

test("approvals list prints each entry and whether it is live or expired", async () => {
  const settings = settingsWith({
    standingApprovals: [entry(), entry({ id: "sa-old", expires: "2026-12-01" })],
  });
  const res = await run(settings, ["list"]);
  assert.equal(res.code, 0);
  assert.match(res.out, /sa-1.*live/);
  assert.match(res.out, /sa-old.*expired/);
});

test("approvals list marks an entry invalid when check would refuse it", async () => {
  const settings = settingsWith({
    standingApprovals: [
      entry({ id: "sa-wrong", approvedBy: "someone-else" }),
      entry({ id: "sa-extra", extra: true }),
      entry({ id: "sa-mixed", scope: ["release", "deploy"] }),
      entry({ id: "sa-far", expires: "2027-06-01" }),
    ],
  });
  const res = await run(settings, ["list"]);
  assert.equal(res.code, 0);
  for (const id of ["sa-wrong", "sa-extra", "sa-mixed", "sa-far"]) {
    assert.match(res.out, new RegExp(`${id}.*invalid`));
  }
  assert.doesNotMatch(res.out, /live/);
  blockedWith(await check(settings), /ownerLogin/);
});

test("approvals list marks entries invalid when settings have no owner login", async () => {
  const res = await run({ standingApprovals: [entry()] }, ["list"]);
  assert.equal(res.code, 0);
  assert.match(res.out, /sa-1.*invalid.*no ownerLogin/);
  assert.doesNotMatch(res.out, /live/);
});

test("approvals refuses stray positional arguments on every subcommand", async () => {
  const list = await run(settingsWith(), ["list", "extra"]);
  assert.equal(list.code, 64);
  assert.match(list.err, /Usage/);
  const add = await run({ ownerLogin: OWNER }, ["add", "--scope", "release", "--repo", REPO, "--expires", EXPIRES, "extra"], { stdin: { isTTY: true } });
  assert.equal(add.code, 64);
  assert.match(add.err, /Usage/);
  const checkRes = await run(settingsWith(), ["check", "--scope", "release", "--repo", REPO, "extra"]);
  assert.equal(checkRes.code, 64);
  assert.match(checkRes.err, /Usage/);
});
