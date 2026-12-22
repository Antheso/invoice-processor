---
name: risk-map
description: "Keep the repo's RISK-MAP.md current: the map that puts every file in the red zone (a bug there would be costly and quiet) or the green zone. Use `init` to create the map and connect it to a repo; use `update` before opening a PR, after adding, moving or deleting files, or when a change moves code from one zone to the other."
---

# Risk map

`RISK-MAP.md`, at the repo root, puts every file in the **red zone** or the **green zone**. Agents take more care in the red zone, the review runs a separate Risk check on red changes, and every PR description opens with a Risk section, so the reviewer can read red changes closely and skim the rest.

Always write "red zone" and "green zone", never bare RED/GREEN: TDD's red → green loop is something else.

Everything generic lives in this folder; the repo's specifics live only in `RISK-MAP.md` and three connections that `init` adds:

| File | What it is |
|---|---|
| `classify.mjs` | Puts files in zones; every other part calls it. Its usage is in its header comment. |
| `hook.mjs` | PostToolUse hook: after an edit to a red or unmapped file, adds the file's entry and the red-zone rules to the agent's context. |
| `risk-review.md` | The brief of the Risk check in a code review. |
| `agents-section.md` | The section `init` adds to the repo's AGENTS.md (or CLAUDE.md): the red-zone rules. |
| `pr-section.md` | The format of the Risk section that opens every PR description. |
| `*.test.mjs` | Tests: `node --test '.claude/skills/risk-map/*.test.mjs'` |

## The rule

A file is in the **red zone** when a likely bug there is both:

- **Costly**: it loses money, loses or leaks data (between tenants too), breaks security or compliance, or can't be undone (posted to an outside system, a migration, a message sent).
- **Quiet**: nothing catches it before the cost lands: no type error, crash or failed build, and nobody would see it on screen.

Everything else is in the **green zone**.

- **Guards** are the most common red code: code whose job is to enforce a rule fails quietly by nature, and costs whatever it protects.
- **Agent config, CI and the map itself** are red: loosening them quietly loosens everything else.
- **Complexity and change frequency don't count.** Complex code that fails loudly is green.
- **Tests don't count as noticing.** Classify as if there were no tests: they are written by the same agent whose work is reviewed, and a well-tested file that turned green could then have its tests weakened unnoticed.
- **Test files take the zone of the code they test.** Test answer keys (expected values, fixtures that define the truth) are guards.
- **The maintainer's call overrides**: "maintainer's call" is a valid Why.

## The map

```md
# Risk map

Risk review: opus, max
Red share limit: 25%

## Red zone

### Money and dates
- Paths: `src/money/**`, `src/dates.ts`
- Why: quiet: a wrong amount still looks like an amount
- Invariants:
  - Integer cents only; decimals converted once, after validation (AGENTS.md)

## Green zone

### Web UI
- Paths: `web/**`
- Why: loud: a bug shows on screen

## Red triggers

- **New DB query**, anywhere: check it's scoped by the tenant
```

- **Entries.** Each has a name (`###`), one or more `- Paths:` lines of backticked globs, and a `- Why:` naming the part of the rule that applies. Red entries also have `- Invariants:`: short sentences a reviewer can check against a diff. They cite the repo's docs (AGENTS.md, the spec) instead of restating them.
- **Globs** follow Node's `path.matchesGlob`: `*`, `**`, `?`, `{a,b}`, `[…]`. Like the shell, `*` and `**` don't match a name that starts with a dot: spell the dot (`.github/**`). Name tests next to their code with the same glob (`src/money*.ts` covers `money.test.ts`). A green glob also covers every file added later, so in a folder that holds red files too, name the green files exactly (`src/{api,api.test}.ts`); keep broad green globs for folders that are green as a whole.
- **Red wins** when a file matches both zones, so a broad green glob (`**/*.md`) can't hide a red file, and order doesn't matter. The cost: no green carve-outs inside a red folder; write narrower red globs instead.
- **No catch-all.** A file that matches neither zone is **unmapped**. Every step treats it as red until a PR maps it, and CI fails while any file is unmapped.
- **Red triggers**: at most five. Each says what makes it fire and what to check. A hunk that hits one is red wherever its file is; agents apply them by reading the diff (the classifier only lists them). Start from these three, plus up to two for the repo:
  - **Agent or CI config**: a change to what agents or CI run (agent instructions, skills, hooks, CI workflows, the map, the test, lint or build scripts)
  - **Weakened test**: an assertion removed or loosened, anywhere
  - **Dependency**: a dependency added, removed or changed
- **Settings.** `Risk review: <model>, <effort>` picks the model and effort of the Risk check (default `opus, max`). `Red share limit: <n>%` is where the red share warning starts (default 25%).
- **The map guards itself.** It is in the red zone. An agent may add red entries, move files into the red zone and remove globs that match no file (no file changes zone) on its own. Moving a file to the green zone, an unmapped one included (it counted as red), or removing or narrowing a red glob that matches files, needs the maintainer's approval, recorded in the PR.

## `init`: create the map and connect it

1. **Survey.** Read the repo's agent instructions, spec and README, then list the files (`git ls-files`) and read each source file's header. Note the repo's hard rules: they become invariants.
2. **Draft.** Apply the rule file by file, grouping files into entries by the invariant they share. Write red globs that cover each file's tests, and broad green globs only for folders that are green as a whole (see Globs). Map every tracked file, data and docs included.
3. **Measure.** Write the draft outside the repo and run `node .claude/skills/risk-map/classify.mjs --all --map <draft>`: no unmapped files, no unused globs, and the red share. It becomes `RISK-MAP.md` once the maintainer has been through it (step 4).
4. **Grill the maintainer** on the borderline calls before keeping the map: files where costly or quiet is arguable, stand-ins for outside systems, generated data. Show the red share; if it's above 25%, say what the red zone holds and propose a `Red share limit` a little above today's share, so the warning catches drift instead of firing every run. Ask about the repo's two red triggers.
5. **Connect.** Add, adapting paths to the repo:
   - the hook, in `.claude/settings.json`: a `PostToolUse` entry with matcher `Edit|Write|NotebookEdit` running `node "$CLAUDE_PROJECT_DIR/.claude/skills/risk-map/hook.mjs"` (timeout 10);
   - a CI job with Node 24 that runs `node --test '.claude/skills/risk-map/*.test.mjs'` and `node .claude/skills/risk-map/classify.mjs --all --check`;
   - the section in `agents-section.md` to the repo's AGENTS.md (or CLAUDE.md), and a "Risk section, first" item wherever it lists what a PR description contains;
   - the Risk check to the repo's code-review skill, briefed with `risk-review.md`.
6. **Check** with `classify.mjs --all --check`, and open the PR with a Risk section like any other.

## `update`: keep it current

Run it before opening a PR, after adding, moving or deleting files, and when a change moves code from one zone to the other.

1. `node .claude/skills/risk-map/classify.mjs --base <base branch>`: the zone and status of every file the branch changed, deleted files and both sides of a move included. A deleted red file is a red change.
2. **Map every unmapped file** that still exists. Prefer extending an existing entry's globs; add an entry when no invariant fits. New files that do what a red entry guards go red; mapping one to the green zone moves it out of red, so it needs approval (step 6).
3. **Read the added green files.** A green glob covers new files too, so it can't tell whether a new file does what a red entry guards. Move one that does into the red zone.
4. **Read the green hunks against the red triggers.** For a green file that hits one, propose either moving that logic into a red module (often the better design: it keeps red code in a few deep modules) or moving the file to the red zone.
5. `classify.mjs --all`: remove globs that match no file (code that was deleted or moved), and check the red share. Above the map's limit, the report says so: say it in the PR's Risk section, with what the red zone gained.
6. **Apply what tightens the map; propose what loosens it.** Adding red entries, moving files into the red zone and removing globs that match no file need nobody's approval. Mapping files to the green zone, unmapped ones included, or removing or narrowing a red glob that matches files, goes to the maintainer with the reason; write it in the PR's Risk section as needing approval.
7. Commit the map change on its own (`Update the risk map: …`), so the reviewer sees it apart from the code.
