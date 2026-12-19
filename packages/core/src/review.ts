/**
 * The review history of an invoice: an append-only list of what reviewers
 * did, each with a timestamp. Plain Zod, so the web app can share it.
 */
import { z } from "zod";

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

/** One entry of an invoice's review history. */
export const ReviewEventSchema = z.discriminatedUnion("type", [
  ApprovedEventSchema,
  RejectedEventSchema,
]);
export type ReviewEvent = z.infer<typeof ReviewEventSchema>;
