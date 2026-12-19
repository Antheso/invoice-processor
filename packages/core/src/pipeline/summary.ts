/**
 * What a pipeline run reports. Plain Zod (no Node APIs), so the web app can
 * check `POST /api/pipeline/run` responses against it.
 */
import { z } from "zod";
import { FlagSchema } from "../flags.ts";
import { InvoiceStatusSchema } from "../invoice.ts";

export const ProcessedFileSchema = z.object({
  fileName: z.string(),
  invoiceId: z.string(),
  status: InvoiceStatusSchema,
  flags: z.array(FlagSchema),
});
export type ProcessedFile = z.infer<typeof ProcessedFileSchema>;

/**
 * A file the run left alone: its content was already processed for the
 * company (in an earlier run or earlier in this one), or it couldn't be read
 * as a regular file in the inbox (e.g. replaced by a symlink after listing).
 */
export const SkippedFileSchema = z.object({
  fileName: z.string(),
  reason: z.enum(["already_processed", "unreadable"]),
});
export type SkippedFile = z.infer<typeof SkippedFileSchema>;

export const PipelineSummarySchema = z.object({
  processed: z.array(ProcessedFileSchema),
  skipped: z.array(SkippedFileSchema),
});
export type PipelineSummary = z.infer<typeof PipelineSummarySchema>;
