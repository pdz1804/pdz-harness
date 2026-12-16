# Fit check

Used in stage 6 of `pdz-architecture`. It turns a need into candidate designs and says which fit. It is a light cousin of a quality-attribute trade-off review, sized for one sitting.

## Steps

1. Take one need from stage 1, with its number. A need without a number goes back to stage 1.
2. Look up the problem in [the pattern index](pattern-index.md), by problem and not by name. Read the source of any row you keep.
3. List at most 5 candidates. The first is always **no pattern**, the simplest thing that could work. Put the simplest candidate first, the heaviest last.
4. Fill one row per candidate:

| Candidate | Need it answers (number) | What it costs us | What it hurts | Undo cost | Team knows it | Flag |
|---|---|---|---|---|---|---|

5. Set a **Flag** where one applies:
   - `overkill`: the numbers in stage 1 are met without it. Say which number.
   - `anti-pattern`: it matches a row in the index's anti-pattern list. Name it.
   - `unproven`: the deciding fact is not checked. Check it in current docs or a small test (stage 6), or write it as assumed.
6. Drop any candidate that names no need. Do not keep it to look thorough.
7. Recommend one. Give the deciding fact and what would change the choice. A choice that is hard to undo becomes a proposed decision record.

## Questions that catch common mistakes

- Was the pattern picked before the problem was named?
- Would a plain function, a module or a table do the same job?
- Does it add a network hop, a queue or eventual consistency? Is that written under failure modes?
- Can a new person on the team find where it lives in one search?
- If it is wrong, how many files change to remove it?

## Output

A short section in the architecture page: the need, the candidates table, the recommendation and what would change it. Do not paste text from the sources.
