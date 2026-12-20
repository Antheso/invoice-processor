import type { LedgerEntry } from "@invoice-processor/core";
import { useCallback, useEffect, useState } from "react";
import { errorMessage, fetchLedger } from "./client.ts";

type Result = { reload: number; entries?: LedgerEntry[]; error?: string };

/** The company's ledger entries in the mock ERP; `reload` fetches them again. */
export function useLedger() {
  const [reloads, setReloads] = useState(0);
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchLedger(controller.signal).then(
      (entries) => setResult({ reload: reloads, entries }),
      (error: unknown) => {
        if (!controller.signal.aborted) setResult({ reload: reloads, error: errorMessage(error) });
      },
    );
    return () => controller.abort();
  }, [reloads]);

  const reload = useCallback(() => setReloads((count) => count + 1), []);
  const current = result?.reload === reloads ? result : null;
  return {
    entries: current?.entries ?? result?.entries ?? [],
    loading: current === null,
    error: current?.error ?? null,
    reload,
  };
}
