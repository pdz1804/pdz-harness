# Refactor mode and the migration stage

Refactor mode is for existing code that must change shape without a rewrite and without a stop. It uses the stages of the main file on the code as it is, then adds stage 9, the migration. The order is stages 1 to 5, 7, 6 and 9, then 8 (ranked risks) and 10 (check and hand over); none is skipped.

## Before the migration

1. Judge the current structure with stages 1 to 5 and 7: needs with numbers, parts, flow, data, failures, each claim with `path:line`.
2. Name what hurts: the need that is not met, or the change that is too costly, with a place that shows it. A wish for a tidier shape is not a need.
3. Choose the target with [the fit check](fit-check.md). The target may be "same shape, fewer smells".

## Pick a route

| Situation | Route |
|---|---|
| A whole system or a large part is replaced behind a front door | Strangler fig: route one slice at a time to the new part, keep old and new running together |
| One internal part with many callers is swapped | Branch by abstraction: add an interface, move callers to it, build the new part, switch, delete the old part and the interface |
| Only the inside of one module changes | Small steps with tests, no route needed |

Sources: https://martinfowler.com/bliki/StranglerFigApplication.html and https://martinfowler.com/bliki/BranchByAbstraction.html.

## Pin the behaviour first

Before the first slice, record what the code does today in characterization tests: they assert present behaviour, right or wrong. `pdz-testing` owns the test map, so hand it the list of behaviours to pin and the slice they guard. No slice starts until those tests pass on the untouched code.

## Slices

A slice is the smallest piece that can ship and be undone alone. For each slice write:

| Field | Content |
|---|---|
| Moves | what changes place, with `path:line` of the start |
| Guard | the pinned tests that must still pass |
| Switch | how callers move over (flag, route, interface) |
| Undo | the exact step that restores the old path, and until when it works |
| Done when | a check anyone can run, and what the old path no longer does |

The first slice is the one with the fewest callers and the cheapest undo. If you cannot name an undo, the slice is too big: cut it.

## After each slice

- Run the guard tests and the checks of the repo.
- Keep old and new side by side until the new one has carried real use. Then delete the old path in its own slice.
- Draft a decision record (`proposed`) for the route and for any step that cannot be undone.

## Hand over

Proposed decisions and the ordered slices go to `pdz-planning`, which turns them into tasks. The behaviours to pin go to `pdz-testing`. This skill writes no code.
