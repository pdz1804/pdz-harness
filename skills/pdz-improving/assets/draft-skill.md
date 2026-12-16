# Draft templates

Copy each block into `improve/drafts/<id>/` in the harness home, then fill in every field. Replace all angle-bracket text. Do not keep a placeholder.

## SKILL.md

```markdown
---
name: <lowercase-words-with-hyphens>
description: Use when <the situation, in one sentence, with the words the owner would say>. Not for <the nearest thing it could be mistaken for>.
license: MIT
metadata:
  version: 0.1.0
---

# <name>

<One or two sentences: what this does and for whom.>

## Steps

1. <First step, written as what to do, in general terms.>
2. <Second step.>
3. <A check that says the work is done.>

## Never

- <One thing this skill must not do.>
```

## evals.json

```json
{
  "shouldTrigger": [
    "<prompt 1 that should start this skill>",
    "<prompt 2>",
    "<prompt 3>",
    "<prompt 4>",
    "<prompt 5>"
  ],
  "shouldNotTrigger": [
    "<prompt 1 that looks similar but needs another skill>",
    "<prompt 2>",
    "<prompt 3>",
    "<prompt 4>",
    "<prompt 5>"
  ]
}
```

## meta.json

```json
{
  "source": "<candidate id>",
  "reason": "<why this flow is worth a skill, in one line>",
  "drafted": "<YYYY-MM-DD>"
}
```

Invent every example prompt. `lint` does not compare `evals.json` or `meta.json` with the owner's history, so a copied prompt would pass. The owner reads them in the review step.
