/**
 * The review history of an invoice: an append-only list of what reviewers
 * did, each with a timestamp. Plain Zod, so the web app can share it.
 */
import { z } from "zod";
import type { Flag } from "./flags.ts";

/**
 * A reviewer approved a flagged invoice. `overrideReason` is the reason
 * given for approving despite soft flags (`null` when none was needed or
 * given); `outcome` says whether the posting that followed succeeded.
 */
export const ApprovedEventSchema = z.object({
  type: z.literal("approved"),
  overrideReason: z.string().nullable(),
  outcome: z.enum(["posted", "posting_failed"]),
  at: z.iso.datetime(),
});

/** A reviewer rejected a flagged invoice, with a reason. */
export const RejectedEventSchema = z.object({
  type: z.literal("rejected"),
  reason: z.string(),
  at: z.iso.datetime(),
});

/**
 * One corrected field: its path (`grossTotal`, `lineItems[0].net`; a whole
 * line, `lineItems[2]`, when one was added or removed) with the value before
 * and after, as stored (money in cents). `null` is a missing value.
 */
export const CorrectionSchema = z.object({
  field: z.string(),
  oldValue: z.json(),
  newValue: z.json(),
});
export type Correction = z.infer<typeof CorrectionSchema>;

/**
 * A reviewer corrected fields of a flagged invoice: one event per save,
 * listing every field it changed. The original extraction is kept apart and
 * never changed.
 */
export const CorrectedEventSchema = z.object({
  type: z.literal("corrected"),
  changes: z.array(CorrectionSchema).min(1),
  at: z.iso.datetime(),
});
export type CorrectedEvent = z.infer<typeof CorrectedEventSchema>;

/** One entry of an invoice's review history. */
export const ReviewEventSchema = z.discriminatedUnion("type", [
  ApprovedEventSchema,
  RejectedEventSchema,
  CorrectedEventSchema,
]);
export type ReviewEvent = z.infer<typeof ReviewEventSchema>;

/**
 * The flags that block approving an invoice: every hard flag except
 * `posting_failed`, which approving again retries.
 */
export function approvalBlockers(flags: readonly Flag[]): Flag[] {
  return flags.filter((flag) => flag.severity === "hard" && flag.code !== "posting_failed");
}

/** Whether approving needs an override reason: when soft flags remain. */
export function needsOverrideReason(flags: readonly Flag[]): boolean {
  return flags.some((flag) => flag.severity === "soft");
}
