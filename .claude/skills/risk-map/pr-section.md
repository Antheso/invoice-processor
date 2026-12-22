# The Risk section of a PR

Every PR description opens with a Risk section, from `node .claude/skills/risk-map/classify.mjs --base main` and the code review's Risk check:

```md
## Risk

🔴 **Red zone: review closely**

- `src/money/round.ts` (Money and dates): half a cent now rounds to even, not up.
  Invariant: integer cents. Verified: `round.test.ts` "rounds half a cent to even".
- Trigger, New DB query in `src/routes/reports.ts`: scoped by the tenant; the API test uses another tenant's id.

🚪 **Door**: two-way.

🟢 **Green zone: skim**: 9 files (web UI, docs)

<details><summary>Green files</summary>

- `web/src/ReportTable.tsx`
- …

</details>

🗺️ **Map changes**: added `src/payments/**` to the red zone (new payment client).

Risk review: 0 findings (Opus, max).
```

- Each red item says what changed, which invariant applies and how it was verified. Unmapped files, and red files the branch deleted, are listed as red.
- **Door**: say whether merging can be undone. Two-way: a revert restores everything. One-way: it can't (a migration, a posting, a message sent); say what stays behind.
- Map changes are always listed; one that loosens the map says it needs the maintainer's approval.
- The section ends with the Risk check's result. When nothing red changed, the whole section is one line: "No red-zone changes."
