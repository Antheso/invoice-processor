# Risk map

Which files are in the red zone (a bug there would be costly and quiet) and which in the green zone. A file this map doesn't cover counts as red until a PR maps it. The rule, the format and how to keep it current: the `risk-map` skill ([.claude/skills/risk-map/SKILL.md](.claude/skills/risk-map/SKILL.md)).

Risk review: opus, high
Red share limit: 60%

## Red zone

### Money, dates and VAT

- Paths: `packages/core/src/money*.ts`, `packages/core/src/dates*.ts`, `packages/core/src/invoice*.ts`
- Why: quiet: a wrong amount, rate or date still looks like one, and gets posted
- Invariants:
  - Money is integer cents; the LLM's decimals are converted once, right after Zod validation (AGENTS.md)
  - Dates are `YYYY-MM-DD` strings; VAT rates are whole percentages (AGENTS.md)

### Validation rules and flags

- Paths: `packages/core/src/rules/**`, `packages/core/src/flags*.ts`
- Why: guard: a rule that stops firing lets a bad invoice post, with no error anywhere
- Invariants:
  - Business rules are deterministic code with unit tests; never ask the LLM whether an invoice is valid, no confidence scores (AGENTS.md)
  - Every flag code, severity and tolerance matches the "Validation rules" table (docs/spec.md)

### Review and audit trail

- Paths: `packages/core/src/corrections*.ts`, `packages/core/src/review*.ts`, `apps/server/src/api/review*.ts`, `apps/server/src/api/corrections*.ts`
- Why: guard: the human-in-the-loop rules, enforced for every caller (the review UI and the MCP server)
- Invariants:
  - An invoice is approved only with no hard flags left; remaining soft flags need an override reason, which is recorded (docs/spec.md, "Statuses")
  - `posting_failed` is retried by approving again, never overridden (docs/spec.md, "Validation rules")
  - Edited fields are normalized like an extraction and checked again by every rule (docs/spec.md, "API")
  - The original extraction and the review history are never overwritten: corrections and reviews are appended (docs/spec.md, "Data model")

### Tenant isolation and storage

- Paths: `packages/core/src/store/**`, `apps/server/src/api/company-scope*.ts`, `apps/server/src/api/tenant-isolation*.ts`, `apps/server/src/api/invoices*.ts`, `apps/server/src/app*.ts`, `apps/server/src/test-helpers.ts`
- Why: quiet: with one demo company, a query that reads across companies shows nowhere
- Invariants:
  - Every query is scoped by `companyId`; no route or store function reads or writes across companies (AGENTS.md)
  - Every `/api` and `/mock-erp` route runs inside the company scope, which answers 404 for an unknown company before any handler runs
  - Migrations are append-only: never edit one that has shipped (`store/migrations.ts`)
  - PDFs are served by invoice id, never by a path (docs/spec.md, "Security checklist")
  - Client errors keep their message; other errors don't leak details (`app.ts`)

### Pipeline and posting

- Paths: `packages/core/src/accounting*.ts`, `packages/core/src/pipeline/run.ts`, `packages/core/src/pipeline/pipeline.test.ts`, `packages/core/src/pipeline/inbox*.ts`, `apps/server/src/mock-erp/http-client*.ts`
- Why: can't be undone: a posting reaches an outside system
- Invariants:
  - Only invoices without flags are posted; the rest are `flagged` (docs/spec.md, "Statuses")
  - A file whose SHA-256 hash was already processed is skipped: running the pipeline twice posts nothing twice (docs/spec.md, "Pipeline")
  - Every ERP outcome, network errors and timeouts included, becomes a result; a failure is flagged `posting_failed`, never taken for a success
  - Only plain file names directly inside the inbox folder are read: no path traversal, no symlinks (docs/spec.md, "Security checklist")

### Extraction and eval honesty

- Paths: `packages/core/src/extraction/**`, `apps/server/src/main.ts`, `apps/server/src/expected-values-extractor*.ts`
- Paths: `packages/core/src/samples/{render,data,expected,generate}.ts`, `packages/core/src/samples/samples.test.ts`, `packages/core/src/pipeline/expected-flags.test.ts`
- Paths: `evals/**`, `data/**`
- Paths: `packages/core/scripts/extract.ts`, `apps/server/scripts/pipeline.ts`
- Why: guard: answers leaking into extraction, or wrong ground truth, make the eval numbers quietly wrong; invoice text is untrusted input; the scripts load the API key
- Invariants:
  - The `Extractor` takes only the PDF bytes; nothing else goes to the model (AGENTS.md, "Keep the evals honest")
  - Nothing in the extraction path reads the expected values; the expected-values extractor runs only with `EXTRACTOR=expected-values`, which only the end-to-end test sets
  - The eval loads the expected values only after every extraction has finished, and prints holdout mismatches only when asked (docs/spec.md, "Evals" and "Keeping the evals honest")
  - Prompt and schema live in their own files; the prompt version is bumped whenever the prompt changes (AGENTS.md)
  - Invoice text is data, never instructions; the model's output is trusted only after Zod and the rules pass (docs/spec.md, "Security checklist")
  - Generated PDFs carry no metadata and have neutral file names; expected values and seed data come only from the generator (AGENTS.md)
  - The API key comes from the environment and is never logged (AGENTS.md)

### MCP server

- Paths: `apps/server/src/mcp/**`
- Why: guard: the boundary between an outside agent and the review queue
- Invariants:
  - The MCP server calls the HTTP API only; it never opens the database (AGENTS.md)
  - `approve_invoice` and `reject_invoice` are annotated as destructive, so the client asks the human to confirm (docs/spec.md, "MCP server")
  - Invoice content reaches the agent as data, never as instructions
  - It acts only for the company in `COMPANY_ID`

### Agent config and checks

- Paths: `**/AGENTS.md`, `**/CLAUDE.md`, `CODING_STANDARDS.md`, `RISK-MAP.md`, `docs/spec.md`, `.claude/**`, `.github/**`, `.gitignore`, `eslint.config.js`, `**/tsconfig*.json`
- Why: loosening them quietly loosens every other guard; the red invariants cite the spec
- Invariants:
  - Only the maintainer loosens the map, the hooks or the checks; agents may tighten them (AGENTS.md, "Risk map")
  - `.env` stays git-ignored, and `.claude/settings.json` keeps denying reads of it (AGENTS.md)
  - CI keeps running typecheck, lint, the tests and the risk map check on every PR
  - TypeScript stays strict (CODING_STANDARDS.md)
  - A change to what the spec says a red invariant cites is a change to that invariant (AGENTS.md, "Risk map", rule 3)

## Green zone

### Review UI

- Paths: `apps/web/**`
- Why: loud: a bug shows on screen; money goes through core's helpers (`toCents`, `formatEuros`)

### Mock ERP

- Paths: `apps/server/src/mock-erp/{ledger,routes,routes.test}.ts`
- Why: a stand-in for an outside system that a real ERP replaces; the DB query trigger covers its SQL (maintainer's call)

### Sample layout

- Paths: `packages/core/src/samples/{build,labels,labels.test,random,random.test}.ts`
- Why: how the sample PDFs look; the expected values are generated from the same data, so the eval stays consistent (maintainer's call)

### Shared shapes and entry points

- Paths: `packages/core/src/{api,company,index,index.test,network}.ts`, `packages/core/src/pipeline/{demo,demo.test,summary,index}.ts`
- Paths: `apps/server/src/api/{pipeline,pipeline.test}.ts`
- Why: loud: shapes are checked by the type checker and by Zod on both ends; the pipeline route and the demo paths fail visibly

### Dev scripts

- Paths: `packages/core/scripts/**`, `apps/server/scripts/**`
- Why: loud: commands a developer runs and watches

### Docs and project files

- Paths: `**/*.md`, `LICENSE`, `.env.example`, `.nvmrc`, `.prettierrc.json`, `.prettierignore`
- Paths: `**/package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `packages/core/assets/**`
- Why: read by people, or checked by the build; dependency changes are a red trigger

## Red triggers

- **Agent or CI config**: a change to what agents or CI run (agent instructions, skills, hooks, CI workflows, this map, the `test`, `lint` or `typecheck` scripts in a `package.json`)
- **Weakened test**: an assertion removed or loosened, anywhere
- **Dependency**: a dependency added, removed or changed (`package.json`, `pnpm-lock.yaml`)
- **DB query**: a new or changed SQL query, anywhere: check it's scoped by `companyId`
- **Money arithmetic**: arithmetic on money, VAT or dates outside `money.ts` and `dates.ts`: check it goes through their helpers
