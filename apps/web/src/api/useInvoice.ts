import type { InvoiceDetail } from "@invoice-processor/core";
import { useCallback, useEffect, useState } from "react";
import { errorMessage, fetchInvoice } from "./client.ts";

type Result = { key: string; invoice?: InvoiceDetail; error?: string };

/**
 * One invoice with its extraction and review history. `replace` swaps in a
 * newer copy (e.g. the answer to approving it); `reload` fetches it again.
 */
export function useInvoice(id: string) {
  const [reloads, setReloads] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const key = `${id}:${reloads}`;

  useEffect(() => {
    const controller = new AbortController();
    fetchInvoice(id, controller.signal).then(
      (invoice) => setResult({ key, invoice }),
      (error: unknown) => {
        if (!controller.signal.aborted) setResult({ key, error: errorMessage(error) });
      },
    );
    return () => controller.abort();
  }, [id, key]);

  const reload = useCallback(() => setReloads((count) => count + 1), []);
  const replace = useCallback((invoice: InvoiceDetail) => setResult({ key, invoice }), [key]);
  const current = result?.key === key ? result : null;
  return {
    invoice: current?.invoice ?? null,
    loading: current === null,
    error: current?.error ?? null,
    reload,
    replace,
  };
}
