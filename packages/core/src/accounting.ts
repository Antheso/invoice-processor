/**
 * Posting invoices to an accounting system (ERP). Core holds the interface
 * and the posting step; the HTTP client for the mock ERP lives in the server
 * app, so a real ERP client (e.g. Odoo) could replace it. Plain Zod, no Node
 * APIs, so the web app can share the ledger entry shape.
 */
import { z } from "zod";
import type { Supplier } from "./company.ts";
import type { Flag } from "./flags.ts";
import { CentsSchema, type InvoiceFields } from "./invoice.ts";
import { normalizeVatNumber } from "./rules/vat-number.ts";

/** What is sent to the ERP for one invoice. */
export const NewLedgerEntrySchema = z.object({
  invoiceId: z.string().min(1),
  /** Our supplier with this VAT number; `null` for an unknown supplier. */
  supplierId: z.string().nullable(),
  supplierName: z.string().nullable(),
  supplierVatNumber: z.string().nullable(),
  invoiceNumber: z.string().trim().min(1),
  netTotal: CentsSchema,
  vatTotal: CentsSchema,
  grossTotal: CentsSchema,
});
export type NewLedgerEntry = z.infer<typeof NewLedgerEntrySchema>;

/** An entry in the ERP's ledger. */
export const LedgerEntrySchema = NewLedgerEntrySchema.extend({
  id: z.string(),
  companyId: z.string(),
  postedAt: z.iso.datetime(),
});
export type LedgerEntry = z.infer<typeof LedgerEntrySchema>;

/** `GET /mock-erp/entries`. */
export const LedgerListResponseSchema = z.object({ entries: z.array(LedgerEntrySchema) });
export type LedgerListResponse = z.infer<typeof LedgerListResponseSchema>;

/**
 * How a posting went: the ERP took it, refused it as a duplicate, rejected it
 * otherwise (an error response), or couldn't be reached.
 */
export type PostingResult =
  | { ok: true; entry: LedgerEntry }
  | { ok: false; error: "duplicate" | "rejected" | "unreachable"; message: string };

/** An accounting system that takes ledger entries. Implementations don't throw. */
export type AccountingClient = {
  postEntry(companyId: string, entry: NewLedgerEntry): Promise<PostingResult>;
};

/** What posting means for the invoice: `posted`, or `flagged` with `posting_failed`. */
export type PostingOutcome =
  { status: "posted"; entry: LedgerEntry } | { status: "flagged"; flag: Flag };

const postingFailed = (reason: string): PostingOutcome => ({
  status: "flagged",
  flag: { code: "posting_failed", severity: "hard", reason },
});

/**
 * Posts one invoice through `client` and says what its status becomes. The
 * caller stores the outcome; this never throws. Used by the pipeline for
 * invoices without flags, and by approving a flagged invoice.
 */
export async function postInvoice(
  client: AccountingClient,
  invoice: { companyId: string; id: string; fields: InvoiceFields },
  suppliers: readonly Supplier[],
): Promise<PostingOutcome> {
  const { fields } = invoice;
  const { invoiceNumber, netTotal, vatTotal, grossTotal } = fields;
  if (!invoiceNumber?.trim() || netTotal === null || vatTotal === null || grossTotal === null) {
    const missing = (
      [
        [!invoiceNumber?.trim(), "invoice number"],
        [netTotal === null, "net total"],
        [vatTotal === null, "VAT total"],
        [grossTotal === null, "gross total"],
      ] as const
    )
      .filter(([isMissing]) => isMissing)
      .map(([, label]) => label);
    return postingFailed(`Not posted: the invoice has no ${missing.join(", ")}.`);
  }

  const vat = normalizeVatNumber(fields.supplierVatNumber);
  const supplier = suppliers.find(
    (s) =>
      s.companyId === invoice.companyId && vat !== null && normalizeVatNumber(s.vatNumber) === vat,
  );
  let result: PostingResult;
  try {
    result = await client.postEntry(invoice.companyId, {
      invoiceId: invoice.id,
      supplierId: supplier?.id ?? null,
      supplierName: fields.supplierName,
      supplierVatNumber: fields.supplierVatNumber,
      invoiceNumber,
      netTotal,
      vatTotal,
      grossTotal,
    });
  } catch (error) {
    result = {
      ok: false,
      error: "rejected",
      message: error instanceof Error ? error.message : String(error),
    };
  }
  if (result.ok) return { status: "posted", entry: result.entry };
  switch (result.error) {
    case "duplicate":
      return postingFailed(
        `The ERP refused the posting as a duplicate: it already has invoice ${invoiceNumber} ` +
          `from supplier ${vat ?? "without a VAT number"}.`,
      );
    case "rejected":
      return postingFailed(`The ERP rejected the posting: ${result.message}`);
    case "unreachable":
      return postingFailed(
        `The ERP could not be reached (${result.message}). Is the server running?`,
      );
  }
}
