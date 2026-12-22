---
name: to-spec
description: "Turn the current conversation into a feature spec in docs/specs/: no interview, just synthesis of what you've already discussed."
disable-model-invocation: true
---

Synthesise the conversation into a spec, from what is already settled. If a decision the spec needs is still open, list it and suggest `grilling` instead of filling the gap yourself.

## Process

1. Explore the code the feature touches, if you haven't already. Read the related sections of `docs/spec.md` and any ADRs in `docs/adr/`.

2. Sketch the **seams** you'll test the feature at. Prefer existing seams to new ones, at the highest point you can; the fewer, the better. Give each a one-line note on what it catches and what it misses, and confirm them with the user. Tickets and `tdd` treat these as agreed.

3. Write the spec to `docs/specs/<feature-slug>.md` with the template below. Keep it to what the implementer can't infer; leave out a section that would be empty.

4. If the feature changes a rule in `docs/spec.md`, say so under "Changes to the project spec". The ticket that changes the behaviour updates `docs/spec.md` with it: that file is in the red zone, and its invariants need the maintainer's approval.

5. Offer an ADR (`docs/adr/NNNN-slug.md`: a title and one to three sentences on the context, the decision and why) for a decision that is **all** of: hard to reverse, surprising without context, and a real trade-off between alternatives. Most specs have none.

<spec-template>

# <Feature>

## Problem

What the user faces, from their perspective.

## Solution

What they'll be able to do. Three to eight behaviours, each one checkable, edge cases included.

## Implementation decisions

Modules and interfaces built or changed, schema changes, API contracts, and why where it isn't obvious.

No file paths or code snippets: they go stale. Exception: a snippet that states a decision more precisely than prose can (a state machine, a schema, a type), trimmed to that decision.

## Testing decisions

The agreed seams, what is tested at each, and similar tests already in the codebase.

## Changes to the project spec

Rules in `docs/spec.md` this changes, if any.

## Out of scope

</spec-template>
