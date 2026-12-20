# Hook recipes

The repo standard sets the time limits: pre-commit stays under 10 seconds, pre-push under 60 seconds. A repo whose unit suite fits in a minute can run the full suite on pre-push. A larger repo offers the fast tier: pre-push runs only the tests of changed files, and CI runs the full suite. A push then stays short even when the suite takes 20 minutes on CI.

## Fast pre-push tier

Copy [the fast pre-push hook](../assets/pre-push) to `.githooks/pre-push` (or the hook manager's pre-push hook) and make it executable.

1. Replace `<changed-file test command>` with the repo's command that accepts the changed files in `$changed`:
   - Node with Vitest: `pnpm exec vitest related $changed --run`
   - Node with the built-in runner: filter `$changed` to the test files it runs and exit 0 when none matched, for example `tests=$(echo "$changed" | grep -E '\.test\.mjs$'); [ -n "$tests" ] || exit 0; node --test $tests`
   - Python with pytest: `uv run pytest $changed`
2. Keep the types or lint steps that already ran on pre-push when they fit within the limit.
3. The hook compares the branch head with the merge base of the remote's default branch (`<remote>/HEAD`), so it runs tests only for files changed on this branch. Deletions are skipped and renames are tested under their new path (`--diff-filter=ACMR`). When no base branch is found, the hook refuses the push and prints the `git remote set-head` command that sets it.
4. Leave the full suite in CI on every pull request and on main. The fast tier moves when the full suite runs, not whether it runs.

## Full tier

When the whole suite finishes within the limit, pre-push may still run it. It must start with `unset $(git rev-parse --local-env-vars)`, because git points `GIT_DIR` at the repo while a hook runs and tests that create their own repos would use it.

## What the fast tier does not do

- It does not run the whole suite locally; CI does that on every pull request.
- It does not retry a failing test: the push completes only when the changed-file tests pass.
- It exits 0 when the branch changed no files.
