# Invoice Processing Automation: Prototype Spec

## Context

Accounts-payable teams spend much of their time keying supplier invoices into accounting systems. This project is a small, working prototype of automating that flow with an LLM: invoices are read, turned into structured data, checked by deterministic business rules, and posted to an accounting system. People only review the exceptions.

The point is to show AI integrated into a business process with the right guardrails, not a polished product: the LLM extracts, deterministic code decides, and humans stay in control of anything that cannot be decided automatically. It is built over a weekend with an agent-driven workflow in small, reviewed steps.

## Principles

- **The LLM extracts, code decides.** Every business rule is deterministic, unit-tested code. The LLM is never asked whether an invoice is valid, and it reports no confidence scores: a model can be confidently wrong, so only the rules decide what gets flagged.
- **The LLM never touches data directly.** Agents (the MCP server) work only through the HTTP API, which enforces company scoping and the same rules as the UI.
- **Humans handle exceptions, with an audit trail.** The original extraction, every human edit and every override reason are stored.
- **Evals measure extraction honestly.** The model never sees the expected values, and part of the sample set is held out from prompt tuning.

## What it does

1. Read invoice PDFs from an input folder.
2. Extract structured data with Claude (the PDF is sent directly to the model).
3. Validate the data with deterministic rules.
4. Post invoices without flags to a mock accounting (ERP) API.
5. Flag the rest with clear reasons for human review in a web UI.
6. Measure extraction accuracy with an eval set.

## Priorities

### Must-have

- **Sample data generator:** a script that creates 10-15 fake invoice PDFs. See [Sample data](#sample-data).
- **Extraction:** send each invoice PDF to Claude and get structured JSON, validated with a Zod schema. See [Extraction](#extraction).
- **Validation rules:** deterministic, no LLM. See [Validation rules](#validation-rules).
- **Mock accounting system:** HTTP routes that "post" invoices and reject duplicates. See [Mock ERP](#mock-erp).
- **Review UI:** list of processed invoices with status, and for flagged ones: the flags and reasons, extracted fields shown next to the original PDF, and actions to edit fields, approve (posts it) or reject (with a reason). A read-only ledger of what the mock ERP received. See [Review UI](#review-ui).
- **Eval script:** runs extraction on the sample invoices, compares to the expected values, prints per-field accuracy for the dev and holdout sets and lists every mismatch. See [Evals](#evals).

### Should-have

- **MCP server** exposing the review queue to agents. See [MCP server](#mcp-server).

### Nice-to-have (only if time allows)

- **Embedding-based supplier matching (RAG-style):** suppliers stored as embeddings; extracted supplier names like "Medis UAB" or "UAB „Medis“" are matched to "UAB Medis".
  - exact VAT match: accept
  - high name similarity without VAT match: suggest, but flag for review
  - no good match: `unknown_supplier`, flagged

  Anthropic has no embeddings API, so this needs another provider (e.g. Voyage) or a local model. Decide only if we get here.

### Cut order if time runs out

1. Field editing in the review UI (keep approve / reject).
2. Embedded PDF preview (fall back to a link that opens the PDF).

The rules, the tests and the evals are never cut.

## Architecture

A pnpm workspace with three packages:

| Package | Contents |
|---|---|
| `packages/core` | Zod schemas, money/date helpers, validation rules, extraction (prompt, schema, `Extractor` interface, Claude implementation), SQLite store, pipeline, `AccountingClient` interface. No HTTP, no React. |
| `apps/server` | Fastify server: the main API (`/api`), the mock ERP (`/mock-erp`), and the MCP server entry point (stdio). |
| `apps/web` | React + Vite + MUI review UI. |

Flow: `data/inbox/*.pdf` → extract (Claude) → Zod → normalize (cents, dates) → rules → no flags: post via `AccountingClient` → mock ERP; flags: `flagged`, wait for review.

## Data model

Conventions:

- Money is integer cents. The LLM returns decimals; they are converted once, after Zod validation.
- Dates are `YYYY-MM-DD` strings.
- VAT rates are whole percentages (e.g. `21`).
- Currency is EUR.
- Every table has a `companyId`, and every query is scoped by it.

Entities:

- **Company:** id, name, VAT number. One company is seeded.
- **Supplier:** id, companyId, name, VAT number, country, address. Seeded per company.
- **Invoice:**
  - identity: id, companyId, file name, file SHA-256 hash
  - extracted fields: supplier name, supplier VAT number, buyer name, buyer VAT number, invoice number, issue date, due date, currency, line items (description, quantity, unit price, net, VAT rate, VAT amount), net total, VAT total, gross total
  - status: `posted` / `flagged` / `rejected`
  - flags: list of code + severity (`hard` / `soft`) + human-readable reason
  - original extraction: the raw LLM output and extraction metadata (model, prompt version, timestamp), stored separately and never overwritten
  - corrections: each human edit (field, old value, new value, timestamp)
  - review: override reason, rejection reason, timestamps
- **Ledger entry** (mock ERP): id, companyId, invoice id, supplier id, amounts, posted at.

## Extraction

- The `Extractor` interface takes only the PDF bytes and returns the extraction result. The Claude implementation sends the prompt and the PDF as a document; nothing else.
- Model: Claude Sonnet 5.5 by default, configurable via an environment variable.
- Local alternative: with `EXTRACTOR=ollama`, a vision model served by Ollama (local or on the LAN, `OLLAMA_BASE_URL`, `OLLAMA_MODEL`) does the extraction instead, so the project runs without an API key. It is a second `Extractor`: each PDF page is rendered to an image (pdf.js) and sent with the same prompt and output schema; validation, retry and flags are shared with the Claude implementation. Slower and less accurate than Claude; Claude stays the default.
- Prompt and schema live in their own files (`packages/core/src/extraction/prompt.md`, `schema.ts`) so they are easy to review. The prompt has a version that is stored with each extraction.
- Output is validated with the Zod schema. Invalid output is retried once, then flagged `extraction_invalid`.
- Network or API errors (after the SDK's own retries for rate limits) are flagged `extraction_failed`.
- Up to 3 invoices are extracted concurrently.
- Invoices may be in Lithuanian or English.
- Invoice text is untrusted input: the prompt treats it as data, never as instructions.

## Validation rules

All deterministic, all unit-tested. Rules re-run whenever a reviewer edits fields.

| Flag code | Severity | Rule |
|---|---|---|
| `extraction_failed` | hard | Network / API error during extraction. |
| `extraction_invalid` | hard | Output failed the Zod schema twice. |
| `missing_required_field` | hard | Invoice number, issue date, supplier name, buyer VAT number or gross total missing. |
| `totals_mismatch` | hard | Any of: a line's VAT amount differs from net × rate by more than 1 cent; a header total differs from the sum of the lines by more than 2 cents; net total + VAT total ≠ gross total (exact). |
| `duplicate` | hard | Same normalized supplier VAT number + normalized invoice number (trimmed, uppercased, spaces and dashes removed) as another invoice of the same company that is not `rejected`. |
| `wrong_buyer` | hard | The buyer VAT number doesn't match the current company's VAT number (the invoice was misrouted). |
| `posting_failed` | hard | The mock ERP rejected the posting or was unreachable. Retried by approving again, not overridable. |
| `missing_vat_number` | soft | Supplier VAT number missing. |
| `invalid_vat_format` | soft | Supplier VAT number doesn't match the format for its country prefix: LT (9 or 12 digits), LV (11 digits), PL (10 digits). Format only; no VIES lookup. |
| `unknown_supplier` | soft | No supplier of this company with exactly this VAT number. |

Statuses:

- The pipeline posts an invoice only if it has no flags; otherwise it is `flagged`.
- A reviewer can approve a flagged invoice only when no hard flags remain; any remaining soft flags need an override reason, which is recorded. Approving posts it.
- A reviewer can reject a flagged invoice with a reason.

## Pipeline

- `pnpm run pipeline` processes every PDF in the input folder (`data/inbox/` by default) whose SHA-256 hash hasn't been processed yet. Running it twice creates no duplicates. (`pnpm run`, because `pnpm pipeline` is a pnpm built-in.)
- The UI has a "Run pipeline" button that calls the same code via `POST /api/pipeline/run`.
- `pnpm run reset` clears the database, re-seeds the company and suppliers, and refills the inbox from the full sample set (dev and holdout), for a clean demo run.

## Mock ERP

Separate HTTP routes in the same server, called by the pipeline over HTTP through the `AccountingClient` interface (so a real Odoo client could replace it later):

- `POST /mock-erp/entries`: creates a ledger entry; `409` for a duplicate (unique constraint on company + supplier VAT + invoice number).
- `GET /mock-erp/entries`: lists the company's ledger entries.

## API

All routes are scoped by company ID. Without authentication, the company comes from configuration / an `X-Company-Id` header: a stand-in for a tenant derived from real auth.

- `GET /api/invoices?status=`
- `GET /api/invoices/:id`: fields, flags, reasons, original extraction, corrections
- `GET /api/invoices/:id/pdf`: the original PDF, served by id (never by a path)
- `PATCH /api/invoices/:id`: edit fields; re-runs the rules
- `POST /api/invoices/:id/approve`: body: optional override reason
- `POST /api/invoices/:id/reject`: body: reason
- `POST /api/pipeline/run`

## Review UI

React + Vite + MUI (MUI only, no Tailwind).

- **Invoices:** list (MUI DataGrid) with status and flag count, filterable by status, plus the "Run pipeline" button.
- **Invoice detail:** flags with reasons; extracted fields next to the original PDF (in an `<iframe>`); edit fields; approve (disabled while hard flags remain; asks for an override reason when soft flags remain); reject with a reason.
- **Ledger:** read-only list of what the mock ERP received.

## MCP server

- Official TypeScript MCP SDK, stdio transport, configured with a company ID.
- Calls the HTTP API only; it never opens the database.
- Tools:
  - `list_flagged_invoices()`
  - `get_invoice(id)`: extracted fields, flags, reasons
  - `approve_invoice(id, overrideReason?)`
  - `reject_invoice(id, reason)`
- Read tools are safe to automate. `approve_invoice` and `reject_invoice` are annotated as destructive so the client (Claude Code / Claude Desktop) asks the human to confirm; the API enforces the same hard-flag and override rules as the UI.
- Tested with MCP Inspector, then connected to Claude Code / Claude Desktop.

## Sample data

- Generated by a script with `pdfkit` and a fixed seed; an embedded Noto font for Lithuanian characters. Two or three layout templates, including an odd one.
- 10-15 invoices, all fake: mostly Lithuanian suppliers (UAB …), one or two Latvian or Polish suppliers, all in EUR. Each invoice is in Lithuanian ("PVM sąskaita faktūra") or English.
- Deliberate problems: missing VAT number, invalid VAT format, totals that don't add up, a duplicate invoice, an unknown supplier, an invoice addressed to a different buyer (`wrong_buyer`), an odd layout or two.
- Split into a **dev** set (~10) and a **holdout** set (~5).
- The PDFs, the seeded suppliers and the expected values are committed, so evals are reproducible.
- Never use real data.

## Evals

- `pnpm eval` runs extraction on every sample invoice, then compares with the expected values.
- Scoring: header fields exact after normalization (case, whitespace); line items by count and per-line amounts.
- Reports per-field accuracy separately for **dev** and **holdout**, and lists every mismatch.
- Results are saved to `evals/results/<timestamp>-<model>.json`, so models can be compared (e.g. Sonnet vs Haiku).

### Keeping the evals honest

These are hard rules:

- The `Extractor` receives only the PDF bytes. The eval loads the expected values only after extraction has finished, in a separate scoring module. A test asserts the API request contains only the prompt and the PDF.
- Generated PDFs carry no metadata (title, subject, keywords, custom fields). A test checks this.
- File names are neutral (`inv-001.pdf`) and are never sent to the model.
- The prompt contains no examples taken from the sample set.
- The prompt is tuned against the dev set only. Nobody (human or agent) looks at holdout PDFs, holdout expected values or holdout mismatches while tuning.

## Tech stack

- TypeScript (strict) everywhere, Node.js 24 (pinned in `.nvmrc` and `engines`), pnpm workspace
- Fastify for the server
- React + Vite + MUI for the review UI
- Zod for schemas and validation
- LLM: Claude API (official TypeScript SDK) with structured output, behind the `Extractor` interface
- Storage: SQLite via `node:sqlite`
- MCP: official TypeScript MCP SDK
- PDF generation: `pdfkit`
- Tests: Vitest (core rules, schemas, money conversion; API tests via Fastify's in-memory `inject`), React Testing Library (component tests), one Playwright end-to-end test of the main path
- ESLint + Prettier
- Root scripts: `dev`, `pipeline`, `eval`, `test`, `lint`, `typecheck`, `reset`, `generate-samples`

## Quality and workflow

- Work in small, reviewable steps: one ticket at a time, one branch per ticket (`NN-slug`, from `main`), one PR per ticket.
- PR descriptions contain the full ticket (what to build, acceptance criteria as a checklist), what changed and why, how it was tested, and screenshots for UI changes.
- The maintainer reviews and merges every PR; agents never merge. When the next ticket depends on an unmerged one, branch from it and retarget the PR to `main` after the merge.
- CI (GitHub Actions) on every PR: typecheck, lint, unit and component tests. Evals and the Playwright test need an API key / a running app and are run locally.
- Business rules are deterministic code with unit tests, never left to the LLM.
- Prompts and schemas live in their own files.
- No features outside this spec without asking.

## Security checklist

- **Prompt injection:** invoice text is untrusted input. The prompt treats it as data, never as instructions, and the LLM output is trusted only after Zod and the deterministic rules pass.
- **Secrets:** the Claude API key comes from an environment variable (`.env`, git-ignored). Never in code, logs, commits or CI.
- **Tenant isolation:** every query is scoped by company ID. A test shows that one company's API calls cannot see another company's data.
- **Human-in-the-loop:** the MCP approve / reject tools need explicit human confirmation, and the API enforces hard flags and override reasons for every caller.
- **File handling:** only read PDFs from the configured input folder (no path traversal via file names or ids), and serve PDFs by invoice id, never by a raw path.
- **Data:** sample data only; no real invoices, suppliers or personal data in the repo.

## Out of scope

- OCR for scanned / image-only invoices
- Real ERP / Odoo integration, authentication, real multi-tenancy, deployment
- VIES lookups for VAT numbers
- Email ingestion
- Latvian and Polish-language invoices (the VAT formats are supported; the languages would come next)

## Demo walkthrough

1. Reset, then run the pipeline on the sample folder: some invoices posted, some flagged with clear reasons.
2. Open the review UI, fix a flagged invoice and approve it; show it in the ledger.
3. Run the eval and discuss accuracy on dev vs holdout and the mismatches.
4. (If done) Use the MCP server from Claude to go through the review queue, with approval needing confirmation.
5. What production would need: OCR, per-client rules, VIES checks, real auth and tenancy, monitoring, a feedback loop from human corrections into evals, security of documents.
