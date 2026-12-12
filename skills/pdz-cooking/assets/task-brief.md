# Task: <one line>

## Work in

- Worktree: `<path>` on branch `<branch>`. Do not leave it.
- Files you may change: `<list or globs>`. Ask before touching any other file.

## Read first

- `<repo>/AGENTS.md`
- Spec: `<path>` (stories <n>)
- Plan: `<path>` (task "<name>")
- Code: `<files>`

## Do

<What to build, in the order to build it. Name the contract other tasks rely on, if any.>

## Done when

- <behaviour that must work, as an input and an output>
- Tests added: <which>, and they fail without the change
- `<test command>` passes in the worktree
- Every commit follows Conventional Commits and ends with the co-author line from `~/.pdz/settings.json`

## Do not

- Push, open a pull request, or merge. The controller does that.
- Use `--no-verify`, skip a test, or change files outside your list.
- Put secrets, personal names, home folders or plan numbers in code, tests or messages.

## Finish with

```
Status: DONE | DONE_WITH_CONCERNS | BLOCKED | NEEDS_CONTEXT
Summary: one or two sentences
Commits: <short hashes>
Tests: <command> -> <passed>/<failed>
Concerns: <optional>
```
