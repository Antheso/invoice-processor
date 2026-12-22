---
name: code-review
description: "Review the changes since a fixed point (commit, branch, tag, or merge-base) along two axes: Standards (does the code follow this repo's documented coding standards?) and Spec (does the code match what the originating issue/spec asked for?), plus a Risk check of the red-zone changes when the repo has a RISK-MAP.md. Runs the reviews in parallel sub-agents and reports them side by side. Use when the user wants to review a branch, a PR, work-in-progress changes, or asks to \"review since X\"."
---

Two-axis review of the changes since a fixed point the user supplies:

- **Standards**: does the code conform to this repo's documented coding standards?
- **Spec**: does the code faithfully implement the originating issue / spec?

Plus a third check when the repo has a `RISK-MAP.md` and the change touches its red zone:

- **Risk**: can the red-zone changes be broken? It tries to violate each invariant the map lists for them.

With red-zone changes, they run as **parallel sub-agents** so they don't pollute each other's context. Without any, one sub-agent does Standards and Spec together, to save tokens. This skill then aggregates the findings. Start every sub-agent with a fresh context window.

Issues are tracked locally, not on GitHub: one Markdown file per ticket under `.scratch/<feature-slug>/issues/<NN>-<slug>.md`. The project spec is `docs/spec.md`.

## Process

### 1. Pin the fixed point

Whatever the user said is the fixed point (a commit SHA, branch name, tag, `main`, `HEAD~5`, etc.). If they didn't specify one, ask for it.

The diff is `git diff --merge-base <fixed-point>` plus the untracked files (`git ls-files --others --exclude-standard`). List the commits with `git log <fixed-point>..HEAD --oneline`.

Before going further, confirm the fixed point resolves (`git rev-parse <fixed-point>`) and the diff is non-empty. A bad ref or empty diff should fail here, not inside the sub-agents.

### 2. Identify the spec source

Look for the originating spec, in this order:

1. A ticket or spec path the user passed as an argument.
2. Ticket references in the commit messages (e.g. `02-extraction`), read from the matching file under `.scratch/*/issues/`.
3. A ticket under `.scratch/*/issues/` matching the branch name or the feature in the diff.
4. A feature spec in `docs/specs/` matching the branch name or the feature, then `docs/spec.md`, the project spec. When a ticket is found, pass it **and** the spec sections it names to the Spec sub-agent.
5. If nothing is found, ask the user where the spec is. If they say there isn't one, the **Spec** sub-agent will skip and report "no spec available".

### 3. Identify the standards sources

Search the repo for every file that documents how code should be written. When `CODING_STANDARDS.md` or `CONTRIBUTING.md` exists, it must be on the list.

On top of whatever the repo documents, the Standards axis always carries the **smell baseline** below: a fixed set of Fowler code smells (_Refactoring_, ch.3) that applies even when a repo documents nothing. Two rules bind it:

- **The repo overrides.** A documented repo standard always wins; where it endorses something the baseline would flag, suppress the smell.
- **Always a judgement call.** Each smell is a labelled heuristic ("possible Feature Envy"), never a hard violation. Like any standard here, skip anything tooling already enforces.

Each smell reads *what it is* → *how to fix*; match it against the diff:

- **Mysterious Name**: a function, variable, or type whose name doesn't reveal what it does or holds. → rename it; if no honest name comes, the design's murky.
- **Duplicated Code**: the same logic shape appears in more than one hunk or file in the change. → extract the shared shape, call it from both.
- **Feature Envy**: a method that reaches into another object's data more than its own. → move the method onto the data it envies.
- **Data Clumps**: the same few fields or params keep travelling together (a type wanting to be born). → bundle them into one type, pass that.
- **Primitive Obsession**: a primitive or string standing in for a domain concept that deserves its own type. → give the concept its own small type.
- **Repeated Switches**: the same `switch`/`if`-cascade on the same type recurs across the change. → replace with polymorphism, or one map both sites share.
- **Shotgun Surgery**: one logical change forces scattered edits across many files in the diff. → gather what changes together into one module.
- **Divergent Change**: one file or module is edited for several unrelated reasons. → split so each module changes for one reason.
- **Speculative Generality**: abstraction, parameters, or hooks added for needs the spec doesn't have. → delete it; inline back until a real need shows.
- **Message Chains**: long `a.b().c().d()` navigation the caller shouldn't depend on. → hide the walk behind one method on the first object.
- **Middle Man**: a class or function that mostly just delegates onward. → cut it, call the real target direct.
- **Refused Bequest**: a subclass or implementer that ignores or overrides most of what it inherits. → drop the inheritance, use composition.

### 4. Find the red-zone changes

Skip this step, and the Risk check, when the repo has no `RISK-MAP.md`.

1. Run `node .claude/skills/risk-map/classify.mjs --base <fixed-point> --json`. Its `files` say each changed file's zone and status; red and unmapped files are the red files, deleted ones included. Its `map` holds every entry's Why and Invariants, the red triggers and the `riskReview` setting.
2. Read the diff of the green files against the map's red triggers. Each hunk that hits a trigger joins the red changes, quoted, with the trigger it hits.
3. With no red files and no trigger hunks, the Risk check is skipped: say "No red-zone changes" in the report.

### 5. Spawn the sub-agents

Pick by what step 4 found:

- **Red changes** (or no `RISK-MAP.md`): one sub-agent per check. Issue all the calls together, in the foreground. Run Standards with `model: sonnet`, since it matches code against written rules; Spec runs on the session's model.
- **Green only**: one sub-agent on the session's model, given both the Standards and the Spec prompt below. It reports under two headings and keeps the two apart.

**Standards sub-agent prompt** should include:

- Both diff commands and the commit list.
- The list of standards-source files you found in step 3, **plus the smell baseline from step 3** pasted in full (the sub-agent has no other access to it).
- The brief: "Report, per file/hunk where relevant, (a) every place the diff violates a documented standard: cite the standard (file + the rule); and (b) any baseline smell you spot: name it and quote the hunk. Distinguish hard violations from judgement calls: documented-standard breaches can be hard, but baseline smells are always judgement calls, and a documented repo standard overrides the baseline. Skip anything tooling enforces. Under 400 words."

**Spec sub-agent prompt** should include:

- Both diff commands and the commit list.
- The path or fetched contents of the spec.
- The brief: "Report: (a) requirements the spec asked for that are missing or partial; (b) behaviour in the diff that wasn't asked for (scope creep); (c) requirements that look implemented but where the implementation looks wrong. Quote the spec line for each finding. Under 400 words."

If the spec is missing, skip the Spec sub-agent and note this in the final report.

**Risk sub-agent** (only when step 4 found red changes): start it with the `model` and `effort` that the map's `riskReview` names (`opus, max` by default), passed as the Agent tool's parameters. Its prompt is `.claude/skills/risk-map/risk-review.md` in full, plus what that file asks for: the diff of the red files only, the trigger hunks, and the Why and Invariants of every entry those files belong to.

### 6. Aggregate

Present the reports under `## Standards`, `## Spec` and `## Risk` headings, verbatim or lightly cleaned. Do **not** merge or rerank findings, because the axes are deliberately separate (see _Why two axes_). Without red changes, `## Risk` is the line "No red-zone changes".

End with a one-line summary: total findings per axis, and the worst issue _within each axis_ (if any). Don't pick a single winner across axes: that's the reranking the separation exists to prevent. The Risk line also goes at the end of the PR's Risk section ("Risk review: N findings (model, effort)").

## Why two axes

A change can pass one axis and fail the other:

- Code that follows every standard but implements the wrong thing → **Standards pass, Spec fail.**
- Code that does exactly what the issue asked but breaks the project's conventions → **Spec pass, Standards fail.**

Reporting them separately, even from one sub-agent, stops one axis from masking the other.

The Risk check is separate for a different reason: it reads only the red-zone changes, where a bug would be costly and quiet, and its brief is to break them rather than to judge them. A change can pass Standards and Spec and still let a tenant read another's data.
