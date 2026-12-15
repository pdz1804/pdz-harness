---
title: <how the system fits together>
updated: YYYY-MM-DD
---

# <how the system fits together>

<Two sentences: what the system does and for whom.>

## What forces the design

| Need | Number | Source (or "assumed") |
|---|---|---|
| <need> | <value and unit> | <spec, owner, measurement> |

Constraints: <what cannot change>.

## Parts

<A diagram, when it shows more than the table.>

| Part | Folder | Job | Owns | Depends on |
|---|---|---|---|---|
| <part> | <path, or "planned"> | <one job> | <data or contract> | <parts, services> |

Boundaries: <what crosses each process, network or trust line, and in which format>.

## Main flow

1. <part> <does what>. <Caller waits or not.>

## Data

| Data | Written by | Read by | Lives in | Kept for | Backup and restore | Sensitive |
|---|---|---|---|---|---|---|
| <data> | <part> | <parts> | <store> | <time> | <how, and last tried> | <what, or no> |

## Failure modes

| What fails | User sees | Lost | Recovery | Signal |
|---|---|---|---|---|
| <part is slow or down> | <effect> | <what, or nothing> | <how> | <alert or check> |

## Decisions

| Record | Choice | Status |
|---|---|---|
| <NNNN-title> | <what was chosen> | proposed |

## Risks

Worst first.

| # | Risk and trigger | Evidence (`path:line`, measurement) or assumption | How we notice | Smallest fix |
|---|---|---|---|---|
| 1 | <what goes wrong, and when> | <evidence> | <metric and threshold> | <action> |

## Not checked

<What was not read, measured or tried.>
