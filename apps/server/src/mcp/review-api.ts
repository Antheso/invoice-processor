/**
 * What the MCP server needs from the review API: the flagged queue, one
 * invoice, approve and reject. The MCP server reaches the invoices only
 * through this, over HTTP, never through the store.
 */
import type {
  ApproveBody,
  InvoiceDetail,
  InvoiceListItem,
  RejectBody,
} from "@invoice-processor/core";

export interface ReviewApi {
  listFlaggedInvoices(): Promise<InvoiceListItem[]>;
  getInvoice(id: string): Promise<InvoiceDetail>;
  approveInvoice(id: string, body: ApproveBody): Promise<InvoiceDetail>;
  rejectInvoice(id: string, body: RejectBody): Promise<InvoiceDetail>;
}

/**
 * The API refused a request (`status` is the HTTP status), or could not be
 * reached (`status` is `null`). The message is the API's, or says what failed.
 */
export class ReviewApiError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null) {
    super(message);
    this.name = "ReviewApiError";
    this.status = status;
  }
}
