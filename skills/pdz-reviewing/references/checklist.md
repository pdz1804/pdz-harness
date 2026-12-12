# Code look checklist

Ask each question of the changed code. Skip a section only when it cannot apply, and say so under "Not checked".

## Correctness

- Does each changed function still do what its callers expect? Look at every caller of a changed signature or return value.
- Edge cases: empty input, one item, very many items, missing keys, `null` and `undefined`, zero, negative numbers, time zones, Unicode, very long strings.
- Off-by-one errors in loops, slices, pagination and ranges.
- Is a value cached, copied or computed once where it can change later?

## Security

- Is input from users, files, the network or a model used in a query, a shell command, a file path, HTML or a redirect without being checked or escaped?
- Can a user reach data or actions that belong to someone else? Check the authorisation on every new route or action.
- Are secrets read from settings and kept out of logs, errors, URLs and test files?
- New dependency: is it maintained and pinned, and is there something already in the repo that does the job?
- A file path from outside: can `..` or a symlink escape the intended folder?

## Data

- Migrations: can old and new code both run against the database during a deploy? Is there a way back?
- Is anything deleted or overwritten that cannot be recovered? Is there a confirmation or a soft delete?
- Writes that must happen together: are they in one transaction?

## Concurrency and resources

- Two requests, processes or tabs at once: can they overwrite or delete each other's work?
- Locks, files, sockets and handles: are they released on every path, including errors?
- Retries: are they bounded, and is the action safe to repeat?

## Errors

- Is any error swallowed? Every `catch` either handles the problem, adds context and re-raises, or reports it.
- What does the user see when it fails? A clear message, never a stack trace.
- Timeouts on every network call.

## Tests

- Would each new test fail if the change were reverted? A test that cannot fail is a must-fix finding.
- Is the risky path tested, or only the happy path?
- A bug fix needs a test that failed before the fix.
- No sleeps, network calls or order dependence that make the test flaky.

## Public contracts

- Changed API shapes, command flags, config keys, environment variables, file formats or database schemas: are they intended, documented, and either compatible or marked as breaking?

## Performance

- A loop that queries a database or the network once per item.
- Work repeated on every render or request that could be done once.
- Unbounded growth: lists, caches or logs that never shrink.

## Docs and repo rules

- Does the change make a doc, spec or plan untrue? The doc changes in the same pull request.
- Do the repo's `AGENTS.md` rules and its accepted decisions still hold?
- Comments explain why, not what. A comment that repeats the code is a nit; a wrong comment is should-fix.
- No plan, phase or finding numbers in code, tests or messages.
