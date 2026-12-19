import type { InvoiceStatus } from "@invoice-processor/core";

export const STATUS_LABELS: Record<InvoiceStatus, string> = {
  ready: "Ready to post",
  flagged: "Flagged",
  posted: "Posted",
  rejected: "Rejected",
};

export const STATUS_COLORS = {
  ready: "info",
  flagged: "warning",
  posted: "success",
  rejected: "default",
} as const satisfies Record<InvoiceStatus, string>;
