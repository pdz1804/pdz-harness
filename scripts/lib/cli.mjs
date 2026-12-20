import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const EXIT = { OK: 0, BLOCKED: 1, UNFINISHED: 2, USAGE: 64 };

const DEFAULT_TIMEOUT_MS = 120_000;
const duration = (ms) => (ms >= 1000 ? `${Math.round(ms / 1000)} s` : `${ms} ms`);

export class CommandTimeoutError extends Error {
  constructor(cmd, args, timeout) {
    super(`${cmd} ${args.join(" ")} did not return within ${duration(timeout)}`);
    this.name = "CommandTimeoutError";
  }
}

export function run(cmd, args, opts = {}) {
  const { timeout = DEFAULT_TIMEOUT_MS, ...rest } = opts;
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 256 << 20, shell: false, timeout, ...rest });
  if (r.error) {
    if (r.error.code === "ETIMEDOUT") throw new CommandTimeoutError(cmd, args, timeout);
    throw r.error;
  }
  return { code: r.status ?? 1, out: r.stdout ?? "", err: r.stderr ?? "" };
}

export function must(cmd, args, opts = {}) {
  const r = run(cmd, args, opts);
  if (r.code !== 0) throw new Error(`${cmd} ${args.join(" ")} failed: ${(r.err || r.out).trim()}`);
  return r.out;
}

// The runner is injectable so tests can answer for gh without a network.
export function makeGh(runner = run) {
  const call = (args) => {
    const r = runner("gh", args);
    if (r.error) throw r.error;
    if (r.code !== 0) throw new Error(`gh ${args.join(" ")} failed: ${(r.err || r.out).trim()}`);
    return r.out;
  };
  return {
    text: call,
    json: (args) => JSON.parse(call(args) || "null"),
    graphql: (query, vars = {}) => {
      const args = ["api", "graphql", "-f", `query=${query}`];
      for (const [k, v] of Object.entries(vars)) args.push(typeof v === "number" ? "-F" : "-f", `${k}=${v}`);
      return JSON.parse(call(args)).data;
    },
  };
}

export function print(result, asJson) {
  if (asJson) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return;
  }
  const head = result.status ? `${result.status.toUpperCase()}${result.title ? `: ${result.title}` : ""}` : result.title;
  if (head) process.stdout.write(`${head}\n`);
  for (const line of result.lines ?? []) process.stdout.write(`  ${line}\n`);
  for (const r of result.reasons ?? []) process.stdout.write(`  - ${r}\n`);
}

export function isMain(metaUrl) {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(fileURLToPath(metaUrl)) === realpathSync(process.argv[1]);
  } catch {
    return false;
  }
}

export async function runMain(metaUrl, main) {
  if (!isMain(metaUrl)) return;
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (e) {
    process.stderr.write(`${e.message}\n`);
    process.exitCode = EXIT.USAGE;
  }
}
