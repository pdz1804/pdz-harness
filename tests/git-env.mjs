// Imported first by tests that create git repos: a git hook running the tests exports GIT_DIR and
// similar variables pointing at the outer repo, and every git call in a temporary repo would obey them.
import { execFileSync } from "node:child_process";

for (const name of execFileSync("git", ["rev-parse", "--local-env-vars"], { encoding: "utf8" }).split(/\r?\n/)) {
  if (name) delete process.env[name];
}
