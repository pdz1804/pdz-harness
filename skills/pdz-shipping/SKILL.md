---
name: pdz-shipping
description: Use when a pull request is ready to merge, a version should be released, a deploy should go out, or a bad release must be undone. Merges only through the merge gate, then tests what was merged, released or deployed and hands back a pass/fail table. Not for writing or fixing code (pdz-cooking) or judging a change (pdz-reviewing).
license: MIT
metadata:
  owns: merge
  version: 0.1.0
---

# pdz-shipping

Merges, releases and deploys. Then it proves the merged or shipped thing works, the way a user would get it. It is the only skill that merges, tags or publishes a release.

Below, `pdz <command>` means running the harness script. Its folder is `$PDZ_HOME` when set, otherwise `.pdz` in the home folder:
- bash: `node "${PDZ_HOME:-$HOME/.pdz}/harness/scripts/pdz.mjs" <command>`
- PowerShell: `node "$(if ($env:PDZ_HOME) { $env:PDZ_HOME } else { "$HOME/.pdz" })/harness/scripts/pdz.mjs" <command>`
- Installed as a plugin, with no such folder: `node "<two folders above this SKILL.md>/scripts/pdz.mjs" <command>`.
- Inside the harness repo itself: `node scripts/pdz.mjs <command>`.
- Git Bash on Windows: leave path conversion on (no `MSYS_NO_PATHCONV`), or Node gets `$HOME` as `/c/...` and cannot find the script.
- Found nowhere: ask the user to run `npx -y github:pdz1804/pdz-harness install`. Never skip a check because the script is missing.

## Input

- A pull request number, from pdz-cooking or the user.
- For a release: the version, and the plan that says what the release contains.

## Output

- The merged pull request, the release and the deploy, as the plan asks.
- A **pass/fail table** of what was tested after the merge or release, with evidence.
- Test data cleaned up.

## Stages

While waiting for CI, a review, a release workflow or a deploy, follow pdz-leading's status cadence in the owner's session.

### 1. Gate

- Update the branch first if it is behind `main` (`gh pr update-branch <n>`, or ask pdz-cooking to bring it up to date), then review the final head: a verdict is tied to a commit, so an update after the review makes it stale.
- Run `pdz merge-gate --pr <n>`:
  - **Exit 0:** go on.
  - **Exit 2** (unfinished): run `pdz merge-gate --pr <n> --wait 30`.
  - **Exit 1:** stop, and hand the reasons back to pdz-cooking. Never merge around the gate: no admin merge, no bypass, no turning a rule off.
- Read its reasons even on exit 0. They name the commit that was tested.
- On a slow run add `--no-logs` to skip the CI-log read; a failing check still blocks and says its logs were not read. Set `"botReview": "off"` in `.pdz/config.json` or the user settings to drop the bot-review reason and print `bot review off by config`; the default is on.
- When `.pdz/config.json` sets `carryVerdictOverBaseMerge` true, a `ready` agent verdict carries across a clean merge of the base branch with an unchanged patch and the gate prints `verdict carried from <J> over N base merge(s)`. A rebase, conflict resolution, new commit, added or dropped file or red CI on the new head still needs a fresh review; the bot rule is unchanged.

### 2. Merge

- Run `gh pr merge <n> --squash --match-head-commit <sha from the gate>`. Use the repo's merge method if its config or `AGENTS.md` names another one.
- If GitHub refuses because the head moved, go back to stage 1.
- Do not delete the branch here. pdz-cooking removes the worktree and the branch after stage 4.

### 3. Main after the merge

- Find the runs for the merge commit with `gh run list --commit <merge sha> --json databaseId,status,conclusion,name`. Poll them every 30 seconds; do not block on a watch command.
- When they finish, read every job log of the runs, as the merge gate does. A failure on main is fixed at once: it blocks every other task.

### 4. Release (when the plan asks for one)

A release needs the owner's word or a live standing approval: `pdz approvals check --scope release --repo <owner/name>`, and cite its id in the pass/fail table.
Run `pdz track release vX.Y.Z` first, in both modes. In `files` mode it refuses while a plan mark disagrees with git, so wait for pdz-planning's plan-update pull request to merge. In `github` mode it refuses while a task is open. Either way: finish the task, or move it to a later release with the owner's agreement.

In `github` mode, run `pdz track labels` so the `no-issue` label exists before the release preparation pull request.

1. The version follows Semantic Versioning:
   - **patch:** fixes only;
   - **minor:** new features;
   - **major:** a breaking change to a public contract.
2. Release notes in `docs/releases/vX.Y.Z.md`, from [the release notes template](assets/release-notes.md): written for users, not a commit list. The changelog lists the release.

   The notes, the version bump and the changelog entry reach main through a release preparation pull request from pdz-cooking, before the tag. In `github` mode it carries the `no-issue` label or is itself a plan task that closes its task issue; it never closes the release issue, because `pdz track release --close` closes the release issue after the tag.
3. Before the first public release, run `pdz private-check --published` locally. It reads the history and the issue, comment, review and release text with the owner's private words, and it must report clean before anything is tagged or published.
4. Tag the merge commit: `git tag -a vX.Y.Z -m "vX.Y.Z" <sha>`, then `git push origin vX.Y.Z`.
5. Publish with the release notes command, which removes the front matter and makes repo-relative links absolute at the tag: `pdz release-notes vX.Y.Z | gh release create vX.Y.Z --notes-file - --verify-tag`. Add the build files when the project ships them. When a release workflow builds them, wait for it and read its logs.
6. Update the repository page from the release notes: `gh repo edit --description "<one line>" --add-topic <topic>` (once per topic). Take the text from `docs/releases/vX.Y.Z.md`, not from memory, and change only what the notes say changed. Nothing private goes in it.
7. In `github` mode, after the release is published and tested: `pdz track release vX.Y.Z --close` closes the release issue and the milestone. Comment the pass/fail table on the release issue first. In `files` mode there is nothing to close.

### 5. Deploy (when the project deploys)

- Use the project's own deploy command or workflow. Record what was deployed: version, commit and environment.
- Never deploy a commit that the gate did not pass.

### 6. Test what shipped

Test the thing users get, not the source tree:

- **App installed from a release:** install that release in a clean place, and use the updater if there is one.
- **Website or service:** the deployed address. Check that it serves the new version, not a cached or fallback page.
- **Library:** install the published package in an empty project.

Then:
1. Run the smoke test and the main user journeys from the spec, as a user would. Read the app's logs while you do it.
2. Write the table:

   | # | Check | How | Result | Evidence |
   |---|---|---|---|---|
   | 1 | <journey or check> | <what you did> | pass / fail | <output, screenshot or link> |

3. Remove the test data you created. Move it to the trash when the app has one. Never delete the owner's real data.

### 7. Undo (when a check fails)

- **The merge broke main:** ask pdz-cooking for a revert pull request. It goes through the gate like any other change.
- **A bad release:**
  - publish a fixed patch version;
  - or mark the release as broken in its notes and point users to the last good version.
  - Never move or delete a published tag.
- **A bad deploy:** deploy the last good version with the project's own rollback. Then test it with stage 6.

Report what was undone and why.

## Rules that do not bend

- Write any text that goes to GitHub or git into a file with a literal (single-quoted) here-string or a file tool, and pass it with `--body-file`, `-F body=@file` or `git commit -F`. Never inline Markdown with backticks in a double-quoted string; post comments with `pdz post-comment`.

## Hand back

Give pdz-cooking the pass/fail table and the merge commit, so it can remove the worktree. Give the owner the same table, plus the release and deploy links.
