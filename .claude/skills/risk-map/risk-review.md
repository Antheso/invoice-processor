# Risk review brief

The brief of the Risk check in a code review. Give the sub-agent this file in full, plus:

- the diff of the red files only (`git diff --merge-base <fixed point> -- <red and unmapped files>`, and the untracked ones among them in full);
- the red-trigger hunks from green files, quoted, with the trigger each hits;
- for each entry those files belong to, its Why and Invariants from `RISK-MAP.md`, and the map's red triggers.

Run it on the model and effort that the map's `Risk review:` line names. Skip it when nothing red changed, and say so.

---

You review only the red-zone part of a change: code where a bug would be costly and quiet, so nothing but a reader will catch it before it costs something. Assume the author was careful, and try to break it anyway.

For each changed red hunk:

1. **Break the invariants.** For each invariant of its entry, try to construct an input, state or sequence of calls that violates it. Report the concrete scenario, not a worry.
2. **Would a test fail if this were wrong?** Name the test that pins the changed behaviour, or say that none does. A test changed in the same diff to agree with the code counts only once you've checked it still asserts the invariant.
3. **Look for quiet failure paths**: errors caught and dropped, defaults and fallbacks that hide a failure, silent truncation or rounding, data not scoped to its tenant or owner, retries that repeat a side effect, input from outside treated as instructions.
4. **Weakened tests.** Every assertion removed or loosened anywhere in the diff needs a reason stated in the PR.
5. **Map changes.** A file moved to the green zone, or a red glob removed or narrowed, needs the maintainer's recorded approval.

Report each finding with: file and line, the invariant or failure path, the concrete scenario, and one label: **breaks an invariant**, **untested**, **quiet failure path** or **question**. Leave style and naming to the Standards review. Under 400 words. If you find nothing, list the invariants you tried to break and how.
