# Decision log

Choices that shaped the work, oldest first: the owner's own and those made for them. Add rows at the end; never rewrite one. A choice that is hard to undo also gets a numbered decision record here.

| Date | Release, issue or PR | Question | Decision | Reason | Decided by | How to undo |
|---|---|---|---|---|---|---|
| 2026-12-15 | v0.2.0 | Move the six unbuilt skills to a later release, or keep them? | Keep them and add them as plan tasks | They were promised for this release | owner | Move the rows to a v0.3.0 plan |
| 2026-12-15 | v0.2.0 | Only add the tasks, or build the skills too? | Build them now; do not tag | They are this release's unfinished work | decider | Revert their pull requests |
| 2026-12-15 | v0.2.0 | How to split the work | A shared contract first, then one pull request per skill, three workers at most, a fresh reviewer each | No two tasks share a file after the contract | decider | Merge the remaining tasks into one |
| 2026-12-15 | v0.2.0 | Where are delegated decisions recorded? | This file, written by pdz-planning | The lead owns no action, and readers already look in this folder | decider | Move the rows elsewhere |
| 2026-12-15 | v0.2.0 | Overlaps between the six skills and the existing ones | The owner table in spec 0001 names one writer for each | One action has one owner | decider | Change the table and the skills together |
| 2026-12-15 | v0.2.0 | Where do guides from pdz-understanding live? | In docs/guides/ when they explain this repo or its dependencies, otherwise outside every repo | Guides about the owner's code are versioned with it; others do not belong in the repo | decider | Revert the skill line and the spec row |
| 2026-12-15 | v0.2.0 | What removes a task's status label once its pull request merges? | A workflow that runs when an issue closes; repo-check asks for it where tracking is on | It missed all 7 merges, and only this runs without anyone remembering a step | decider | Delete the workflow; `track check` still reports stale labels |
| 2026-12-15 | #5 | Fix the half-removed worktree on Windows now? | No; leave it ready and move it to v0.2.1 | It fails without losing data, and the fix adds a delete that the owner should review | decider | Move it back into v0.2.0 |
| 2026-12-15 | #5 | Build the Windows worktree removal fix now? | Yes, as v0.2.1; it never follows a link out of the worktree | Codex overruled the earlier choice to wait: a fix that removes links themselves and is tested with an outside sentinel is safe enough | decider (Codex) | Revert the fix; the manual workaround is in the issue |
| 2026-12-15 | board | The project board needs the `project` token scope, which only the owner can grant | Do not block on it; issues, milestones and `track` stay the record, and the board command skips safely | The board only mirrors the issues | decider (Codex) | Run `gh auth refresh -s project`, then `pdz track board` |
| 2026-12-15 | #30 | How to prove the lead flow on a real repo | One docs-only task through the full chain: issue, worktree, check, fresh review, merge gate, merge, cleanup, closed issue without a status label | Cheap, safe, and it exercises every step | decider (Codex) | Nothing to undo |
