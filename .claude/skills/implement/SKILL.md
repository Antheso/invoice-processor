---
name: implement
description: "Implement a piece of work based on a spec or set of tickets."
disable-model-invocation: true
---

Implement the work described by the user in the spec or tickets.

If the user passes a ticket reference, read the ticket from `.scratch/*/issues/` (and the relevant part of `docs/spec.md`) and state its title before starting. If the reference is ambiguous, ask.

When the ticket is done, set its **Status** to `done` and tick the acceptance criteria it meets.

Call the Skill tool with "tdd" where possible, at pre-agreed seams. In the red zone of `RISK-MAP.md` it is always possible: follow the red-zone rules in AGENTS.md.

Run typechecking regularly, single test files regularly, and the full test suite once at the end.

Once done, commit your work to the current branch.

If the repo has a `RISK-MAP.md`, call the Skill tool with "risk-map" in update mode, and commit its map changes on their own.

Then call the Skill tool with "code-review" to review the work. Commit any fixes on top.
