# Milestone status workflow

Set the Actions repository variable `PDZ_HARNESS_SHA` to the full 40-character commit SHA of a reviewed `pdz1804/pdz-harness` revision containing the publisher shipped with these workflow assets. Set it in **Settings → Secrets and variables → Actions → Variables**. Update it when adopting a publisher fix. The harness repository uses its own default-branch publisher.

The publisher accepts `reviewer=agent` verdicts on the current PR head from the PR author with `OWNER`, `MEMBER` or `COLLABORATOR` association, or from an account listed in `trustedReviewers` in the default branch's `.pdz/config.json`. To trigger an immediate refresh for a listed account with a different association, also put its login in the Actions repository variable `PDZ_STATUS_REVIEWERS` as a JSON array. The Actions variable only controls which events start work.

Fork review runs can require approval or use an altered copy of the signal workflow. Reviews whose merge ref is unavailable may also miss the signal. The writer skips fork review signals, and the table excludes open fork PRs. A merged fork PR can still appear when it closes a tracked issue. GitHub can still create workflow records for skipped jobs, and a full refresh still pages through discussion on the same-repo PRs it counts.

Scheduled refreshes run twice an hour to catch relevant changes to open milestones missed by review signals, event filters, or updates made with a workflow's `GITHUB_TOKEN`. GitHub can delay scheduled runs and disables them after 60 days of inactivity in a public repository. Run `status` manually from the default branch for an immediate refresh of open milestones. If a close event is missed, run `pdz track publish vX.Y.Z` explicitly to refresh that closed milestone.

A task's issue number comes from the committed plan or from a matching task marker on an issue assigned to the release milestone. The maintainer who assigns the milestone vouches for the issue's use as a task. Its author can still edit its body, so use a committed issue number to settle which issue owns a row.
