# Invoice Processor

A prototype of AI-assisted accounts-payable automation. Supplier invoices (PDF) are read by an LLM, checked by deterministic business rules, and posted to an accounting system. People only review the exceptions.

> **Status:** in development. The design is in [docs/spec.md](docs/spec.md); features land one pull request at a time.

## The problem

Accounts-payable teams key supplier invoices into their ERP by hand: supplier, VAT number, invoice number, dates, line items, totals. It's slow and error-prone, and most invoices are routine. The interesting work is the exceptions: totals that don't add up, unknown suppliers, duplicates, invoices sent to the wrong company.

This prototype automates the routine part and routes the exceptions to a person, with the reasons spelled out.

## How it works

```mermaid
flowchart LR
    A[PDF invoices<br/>data/inbox] --> B[Extract<br/>Claude]
    B --> C[Zod schema<br/>+ normalize]
    C --> D[Deterministic<br/>rules]
    D -- no flags --> E[Mock ERP<br/>ledger]
    D -- flags --> F[Review UI]
    F -- approve --> E
    F -- reject --> G[Rejected]
    H[MCP server] -- HTTP API only --> F
```

1. **Extract:** each PDF is sent to Claude, which returns structured JSON (supplier, buyer, invoice number, dates, line items, totals). Lithuanian and English invoices are supported.
2. **Validate:** the output must match a Zod schema (one retry, then flagged). Amounts are converted to integer cents.
3. **Check:** deterministic rules flag problems: totals that don't add up, missing or malformed VAT numbers (LT, LV, PL formats), duplicates, unknown suppliers, invoices addressed to a different buyer.
4. **Post or flag:** clean invoices are posted to a mock ERP over HTTP; flagged ones wait in the review UI.
5. **Review:** a person sees the flags next to the original PDF, fixes fields, and approves or rejects. Hard flags block approval; soft flags need a recorded override reason.
6. **Measure:** an eval scores extraction accuracy per field against ground truth, on a dev set and a held-out set.

## Design decisions

- **The LLM extracts, code decides.** Validity is decided by unit-tested rules, not by the model. The model reports no confidence scores: an LLM can be confidently wrong, so confidence isn't a signal we trust.
- **Agents go through the API, never the database.** The MCP server calls the same HTTP API as the UI, so the same rules, limits and company scoping apply to every caller. Approve and reject require human confirmation in the client.
- **Every query is scoped by company.** The system is built for processing invoices on behalf of several client companies. Each client's invoices, suppliers and ledger are isolated, and a test proves one company can't see another's data. That also contains prompt injection: an agent can't be talked into reading data its company can't access.
- **Honest evals.** The model only ever receives the PDF; ground truth is loaded after extraction; PDFs carry no metadata and have neutral names; the prompt is tuned on a dev set and checked against a holdout set nobody tunes on.
- **Audit trail.** The original LLM output is stored separately from human corrections and override reasons, so every decision can be traced and every correction can become a new eval case.
- **Money in integer cents, dates as `YYYY-MM-DD`.** No floating-point surprises in "net + VAT = gross".
- **Replaceable boundaries.** The model sits behind an `Extractor` interface and the ERP behind an `AccountingClient` interface, so a local model or a real Odoo integration could be swapped in.

## Tech stack

TypeScript (strict) · Node.js 24 · pnpm workspace · Fastify · React + Vite + MUI · Zod · Claude API (or a local model via Ollama) · pdf.js · SQLite (`node:sqlite`) · MCP TypeScript SDK · pdfkit · Vitest · React Testing Library · Playwright

```
packages/core   schemas, rules, extraction, store, pipeline
apps/server     Fastify API, mock ERP, MCP server
apps/web        React review UI
data/           sample invoices (generated, fake) and suppliers
evals/          expected values, scoring, results
```

## Getting started

Requires Node.js 24 (see `.nvmrc`) and pnpm.

```bash
pnpm install
cp .env.example .env        # add your ANTHROPIC_API_KEY, or use a local model (see below)
pnpm dev                    # API on http://127.0.0.1:3000, review UI on http://localhost:5173
```

Check that everything is green:

```bash
pnpm typecheck
pnpm lint                   # ESLint + Prettier check (`pnpm format` fixes formatting)
pnpm test
```

| Command | What it does |
|---|---|
| `pnpm dev` | Run the server and the review UI in watch mode |
| `pnpm test` | Unit, API and component tests |
| `pnpm test:e2e` | The Playwright end-to-end test of the main demo path (local only, see below) |
| `pnpm lint` / `pnpm typecheck` | ESLint and Prettier / TypeScript |
| `pnpm format` | Format the code with Prettier |
| `pnpm run pipeline` | Process new PDFs in `data/inbox/`, post the clean ones to the mock ERP and print a summary (already-processed files are skipped; needs `ANTHROPIC_API_KEY` or a local model, and the server running to post) |
| `pnpm eval` | Score extraction against the expected values (dev and holdout) |
| `pnpm --silent mcp` | The MCP server over stdio, for Claude Code or Claude Desktop (see below; needs `COMPANY_ID`) |
| `pnpm run extract <pdf>` | Extract one invoice PDF and print the result (needs `ANTHROPIC_API_KEY` or a local model) |
| `pnpm run reset` | Clear the database, re-seed the company and suppliers, and refill the inbox from all samples |
| `pnpm generate-samples` | Regenerate the sample invoices |

Use `pnpm run pipeline`, because `pnpm pipeline` is a built-in pnpm command.

`pnpm eval` runs the configured extractor (`EXTRACTOR`, as for `extract`) on every sample invoice, then prints per-field and overall accuracy for the dev and holdout sets and lists the dev mismatches. It saves everything to `evals/results/<timestamp>-<model>.json`: the scores, every mismatch (holdout included) and each invoice's raw model output, so a wrong value can be traced to the model or to normalization, and runs can be compared. Holdout mismatches are printed only with `pnpm eval --show-holdout`; don't look at them, or at the holdout part of a results file, while tuning the prompt.

A demo run: `pnpm run reset`, then `pnpm run pipeline`. The database is `data/invoice-processor.db` and the inbox `data/inbox/` (both git-ignored); set `DATABASE_PATH` or `INBOX_DIR` in `.env` to use others. Invoices without flags are posted to the mock ERP over HTTP (`ERP_BASE_URL`, by default the local server's `/mock-erp`) and end up `posted`; the Ledger tab shows what it received. The mock ERP runs inside the server, so start `pnpm dev` before `pnpm run pipeline`: without it, the clean invoices are flagged `posting_failed` ("the ERP could not be reached") instead. The "Run pipeline" button in the UI always has the server running.

All sample data is generated and fake. `pnpm generate-samples` (seeded, reproducible) writes:

- `data/samples/dev/` and `data/samples/holdout/`: the invoice PDFs (`inv-001.pdf` …)
- `data/seed/`: the seeded company and its supplier list
- `evals/expected/dev.json` and `evals/expected/holdout.json`: the expected fields and flags per invoice

The output is committed; a test fails if it is out of date with the generator.

### Extracting with a local model (Ollama)

Without an Anthropic API key, extraction can run on a local vision model served by [Ollama](https://ollama.com), on this machine or another one on your network. Set in `.env`:

```bash
EXTRACTOR=ollama
OLLAMA_BASE_URL=http://127.0.0.1:11434   # or the other machine, e.g. http://192.168.0.10:11434
OLLAMA_MODEL=qwen3-vl:8b                 # the model must read images
```

Each PDF page is rendered to an image and sent with the same prompt and output schema as Claude gets; the output goes through the same validation, retry and flags. `pnpm run extract`, `pnpm run pipeline` and the UI's "Run pipeline" all use it. Restart `pnpm dev` after changing `.env`.

On the machine running Ollama, pull the model (`ollama pull qwen3-vl:8b`). To reach it from another machine, start Ollama with `OLLAMA_HOST=0.0.0.0` and allow port 11434 through its firewall for your local network only. Ollama has no authentication, so never expose that port to the internet.

Expect it to be slower and less accurate than Claude. With `qwen3-vl:8b` on a consumer GPU, 8 of the 10 dev invoices came out fully right, in 10 to 60 seconds each; one had a wrong diacritic in the supplier name, and on one the model got stuck reasoning in circles until it hit the output cap and was flagged `extraction_invalid` after about 3 minutes. (Thinking is turned off in the request, but this model build still thinks somewhat; a model without a thinking mode may avoid that.) The validation rules still catch wrong totals, because the model never decides whether an invoice is valid.

### End-to-end test

`pnpm test:e2e` runs one Playwright test of the demo's main path in a real browser: reset, run the pipeline from the UI, fix the flagged invoice whose totals don't add up, approve it, find it in the ledger, and check that an invoice with a hard flag can't be approved. It's a local check, not part of CI.

It starts its own API server and review UI, with a database and inbox in the system's temp folder, so your demo data isn't touched. The server runs with `EXTRACTOR=expected-values`: instead of calling Claude, the pipeline answers each sample PDF with its expected values, so no API key is needed and every run is the same. Nothing else sets that variable; don't put it in `.env`.

Before the first run, install the browser with `pnpm --filter @invoice-processor/web exec playwright install chromium`. Stop `pnpm dev` first: both need port 3000. A failed run keeps a trace in `apps/web/test-results/` (`pnpm --filter @invoice-processor/web exec playwright show-trace <trace.zip>`).

## MCP server: the review queue for agents

An agent such as Claude Code or Claude Desktop can work through the flagged invoices with four tools:

| Tool | What it does | Annotation |
|---|---|---|
| `list_flagged_invoices()` | The invoices waiting for review: id, supplier, invoice number, gross total, flag codes | read-only |
| `get_invoice(id)` | One invoice: status, extracted fields (amounts in euros), flags with reasons | read-only |
| `approve_invoice(id, overrideReason?)` | Approve and post to the mock ERP; soft flags need an override reason | destructive |
| `reject_invoice(id, reason)` | Reject with a reason | destructive |

The MCP server calls the same HTTP API as the review UI, for the one company in `COMPANY_ID`, and never opens the database. The API's rules apply: approval is refused while hard flags remain or when an override reason is missing, and those refusals come back as tool errors with the API's message. Approve and reject are annotated destructive, so the client asks you before each call. Invoice content comes back as data inside an `<untrusted-invoice-data>` tag, with a note telling the agent not to follow instructions in it.

It needs the server running (`pnpm dev`). Connect it to Claude Code from the repository root:

```bash
claude mcp add invoices -e COMPANY_ID=company-001 -- pnpm --silent --dir "$PWD" mcp
```

`company-001` is the seeded company (`data/seed/company.json`). Set `API_BASE_URL` too if the server isn't at `http://127.0.0.1:3000`. Use `--silent`: stdout carries the MCP protocol, and pnpm's own output would break it. For Claude Desktop, add the same command, arguments and `env` to `claude_desktop_config.json` under `mcpServers`, with the repository's absolute path in place of `$PWD` (the config file doesn't expand shell variables).

To try it without an agent, use MCP Inspector:

```bash
npx @modelcontextprotocol/inspector -e COMPANY_ID=company-001 pnpm --silent --dir "$PWD" mcp
```

## Agent workflow

The project is built with coding agents, one reviewed ticket at a time ([AGENTS.md](AGENTS.md)). Most of the skills in `.claude/skills/` are adapted from [Matt Pocock's skills](https://github.com/mattpocock/skills) (MIT, see [THIRD-PARTY.md](.claude/skills/THIRD-PARTY.md)). The [risk map](RISK-MAP.md) is this project's own: it marks the files where a bug would be costly and quiet, so agents, the review and the maintainer spend their attention there.

## Known limitations

- No OCR: scanned or image-only invoices aren't supported.
- The ERP is a mock; there is no real Odoo integration.
- No authentication. The company comes from configuration, standing in for a tenant derived from real auth.
- VAT numbers are checked for format only, with no VIES lookup.
- Invoices in Lithuanian and English only.
- Single currency (EUR).
- The eval set is small (10-15 invoices), so accuracy figures are indicative, not statistically strong.

## License

[MIT](LICENSE)
