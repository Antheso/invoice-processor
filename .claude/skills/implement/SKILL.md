---
name: implement
description: "Implement a piece of work based on a spec or set of tickets."
disable-model-invocation: true
---

Implement the work described by the user in the spec or tickets.

## 1. Build

If the user passes a ticket reference, read the ticket from `.scratch/*/issues/` and the spec sections it names, and state its title before starting. If the reference is ambiguous, ask.

Call the Skill tool with "tdd" where possible, at the ticket's test seams. In the red zone of `RISK-MAP.md` it is always possible: follow the red-zone rules in AGENTS.md.

Typecheck and run the test files you touch as you go. Leave the full suite for step 3.

Commit your work to the current branch.

## 2. Review

If the repo has a `RISK-MAP.md`, call the Skill tool with "risk-map" in update mode, and commit its map changes on their own.

Then call the Skill tool with "code-review", with the branch this one started from as the fixed point. Commit any fixes on top.

## 3. Check

Run typecheck, lint and the full test suite once, after the last fix. Keep passing output out of the context:

```bash
out=$(mktemp); <command> >"$out" 2>&1 && echo passed || { echo failed; tail -n 80 "$out"; }
```

When the tail doesn't show the failure, search the file for it. After fixing a failure, re-run what failed.

If any fix since the review changed red-zone behaviour, start one Risk sub-agent, on the map's `Risk review` model and effort. Give it only the fix's diff, the finding or failure it addresses, and the Why and Invariants of the entries it touches. Ask: "Is this resolved, and does the fix break an invariant?" The other reviews run once per ticket.

The ticket is done when every check passes and no Risk finding is open. Then tick the acceptance criteria it meets and set its **Status** to `done`; if one isn't met, leave the status and say which.
