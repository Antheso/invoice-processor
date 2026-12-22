---
name: raise-pr
description: Push the branch and open its PR. Use when work is ready for a PR, or when writing or updating a PR description.
---

1. Confirm typecheck, lint and tests passed after the last code change; run what hasn't.
2. If the `risk-map` skill's update mode hasn't run since files were last added, moved or deleted, run it, and commit its map changes on their own.
3. Push the branch and open the PR with `gh`, against the branch it started from. The description contains, in order:
   - the Risk section, as [pr-section.md](../risk-map/pr-section.md) says
   - for a ticket: its full content, with the acceptance criteria as a checklist, since tickets aren't in the repo
   - what changed and why
   - how it was tested; for a bug, the test that failed before the fix
   - screenshots for UI changes
4. Give the user the PR's link. The maintainer merges.
