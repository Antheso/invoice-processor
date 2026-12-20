## Risk map

[RISK-MAP.md](RISK-MAP.md) puts every file in the **red zone** (a bug there would be costly and quiet) or the **green zone** (everything else); a file it doesn't cover counts as red. The `risk-map` skill keeps it current. Say "red zone" and "green zone", never bare RED/GREEN: TDD's red → green is something else.

In the red zone, with or without a skill:

1. Before editing a red file, read its map entry. Its invariants are the spec.
2. Write tests first: every change in behaviour comes with a test that fails without it.
3. Changing an invariant itself means stopping to ask the maintainer. Working within the invariants doesn't need permission.
4. No unrelated changes in red files. Refactors and behaviour changes go in separate commits.
5. Never weaken or delete a red test without saying so in the PR.

The map is in the red zone itself. You may add red entries, move files into the red zone and remove globs that match no file. Moving a file to the green zone (an unmapped one included), or removing or narrowing a red glob that matches files, needs the maintainer's approval, recorded in the PR.

Before opening a PR, run the `risk-map` skill's update mode. A hook adds a red file's entry to your context when you edit it with Edit, Write or NotebookEdit (not through the shell), and CI fails while any file is unmapped.

Every PR description opens with a Risk section, from `node .claude/skills/risk-map/classify.mjs --base main` and the code review's Risk check:

```md
## Risk

🔴 **Red zone: review closely**

- `src/money/round.ts` (Money and dates): half a cent now rounds to even, not up.
  Invariant: integer cents. Verified: `round.test.ts` "rounds half a cent to even".
- Trigger, New DB query in `src/routes/reports.ts`: scoped by the tenant; the API test uses another tenant's id.

🟢 **Green zone: skim**: 9 files (web UI, docs)

<details><summary>Green files</summary>

- `web/src/ReportTable.tsx`
- …

</details>

🗺️ **Map changes**: added `src/payments/**` to the red zone (new payment client).

Risk review: 0 findings (Opus, max).
```

- Each red item says what changed, which invariant applies and how it was verified. Unmapped files, and red files the branch deleted, are listed as red.
- Map changes are always listed; one that loosens the map says it needs the maintainer's approval.
- The section ends with the Risk check's result. When nothing red changed, the whole section is one line: "No red-zone changes."
