/** The message of a failed `fetch`: Node puts the reason (e.g. ECONNREFUSED) in `cause`. */
export function networkMessage(error: unknown): string {
  if (error instanceof Error && error.name === "TimeoutError") return "timed out";
  const cause = error instanceof Error ? error.cause : undefined;
  if (cause instanceof Error && cause.message) return cause.message;
  return error instanceof Error ? error.message : String(error);
}
