import type { InvoiceStatus } from "@invoice-processor/core";

export const STATUS_LABELS: Record<InvoiceStatus, string> = {
  flagged: "Flagged",
  posted: "Posted",
  rejected: "Rejected",
};

export const STATUS_COLORS = {
  flagged: "warning",
  posted: "success",
  rejected: "default",
} as const satisfies Record<InvoiceStatus, string>;
