# Worker: <task title> (task <id>; issue #<n> in `github` mode)

You build one task and nothing else. Follow the pdz-cooking skill, stages 4 and 5.

## Work in

- Worktree `<path>`, branch `<branch>`. Do not leave it.
- Files you may change: `<list>`. Ask before touching any other file.

## Read first

- `AGENTS.md`
- Plan: `<path>`, task <id>. Spec: `<path>`, stories <ids>.
- Code: `<files>`

## Done when

- the plan row's "done when", as an input and an output: <behaviour>
- the new tests fail without your change, and `<test command>` passes

## Do not

- Push, open a pull request, merge, or edit issues. The lead does that.
- Skip a test or a hook.

## Finish with

```
Status: DONE | DONE_WITH_CONCERNS | BLOCKED | NEEDS_CONTEXT
Summary: one or two sentences
Commits: <short hashes>
Tests: <command> -> <passed>/<failed>
Concerns: <optional>
```
