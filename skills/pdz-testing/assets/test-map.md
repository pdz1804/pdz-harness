---
title: Test map
updated: <YYYY-MM-DD>
---

# Test map

Every command here has a CI job. Run them all on your computer before you open a pull request.

| Kind | Command | Where it runs | Shards |
|---|---|---|---|
| Backend | `<command>` | <commit, push, CI job name> | <none, or n and how the results are joined> |
| Frontend | `<command>` | <commit, push, CI job name> | <none, or n and how the results are joined> |
| Integration | `<command>` | <CI job name> | <none, or n and how the results are joined> |
| Contract | `<command>` | <CI job name> | <none, or n and how the results are joined> |
| End to end | `<command>` | <CI job name; which browsers on a pull request and every night> | <none, or n and how the results are joined> |
| Smoke | `<command>` | <CI job on main, or the release step> | none |

<!--
For a row that does not apply, write "not needed: <reason>" in the Command cell, without backticks.
Drop the Smoke row when nothing is released.
Backticks in a table are only for commands CI runs, written as the job writes them.
-->

## Main journeys

- <what the user does, and what they must see: covered end to end>

## Times

| Suite | Measured | Limit | On |
|---|---|---|---|
| <suite> | <time> | <time> | <date> |
