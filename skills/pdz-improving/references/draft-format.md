# Draft format and what `lint` refuses

A draft is one folder: `improve/drafts/<id>/` in the harness home. `<id>` is the candidate id from `candidates.json`, for example `c-0123456789ab`.

## Files

| File | Holds |
|---|---|
| `SKILL.md` | the skill, with front matter |
| `evals.json` | `{ "shouldTrigger": [5 strings], "shouldNotTrigger": [5 strings] }`, each string non-empty |
| `meta.json` | a JSON object (not a list). Suggested keys: `source` (the candidate id), `reason`, `drafted` (a date) |
| other `.md` files | optional details a skill reads on demand |

Only `.md` files, `evals.json` and `meta.json` are allowed. No script, image or other file. At most 40 files, 256 KB each, folders at most 3 deep, no symbolic links.

`evals.json` and `meta.json` are never copied on install. They exist so the owner can read how the skill is meant to trigger. `lint` scans them for secrets, private words, URLs and home paths, but it does not compare them with the owner's history, so invent every prompt; the owner reads them before approving.

## SKILL.md rules

- `name`: lowercase words joined by hyphens, at most 64 characters, never `pdz` or starting with `pdz-`.
- `description`: present, at most 1024 characters, and it contains a "Not for" clause. Say when to use the skill first.
- Body: at most 300 lines.

## Lines that are refused

`lint` runs on every line of every file.

| Refused | Unless |
|---|---|
| a URL (`http`, `https`, `ftp`, `file`, `ws`, `www.`, a `data:` link) | the line carries `pdz-mine-ok` |
| a shell line: a command in a code block or in backticks, a `curl`, `rm`, `npm`, `git` and similar start, a pipe into a shell, `$(...)`, `&&` | the line carries `pdz-mine-ok` |
| a line of Markdown (25 or more characters) that repeats a line the owner typed in a mined session | the line carries `pdz-mine-ok` |
| a secret shape, a home folder path, or a word on the owner's private list | never; the marker does not help |

Because the owner reads the diff, a marked line is allowed but must be named when the draft is shown.

## What lint cannot catch

It cannot tell a good skill from a bad one, a harmful instruction from a harmless one, or a paraphrase of the owner's history from an original. That is why the owner reads the whole draft and approves its hash.

## The hash

`lint` prints `sha256` over every file in the draft, sorted by relative path. Any edit, even a space, changes it. `install` hashes the same bytes it copies and refuses a hash that does not match.
