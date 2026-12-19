import type { InvoiceListItem, InvoiceStatus } from "@invoice-processor/core";
import { useCallback, useEffect, useState } from "react";
import { errorMessage, fetchInvoices } from "./client.ts";

type Result = { key: string; invoices?: InvoiceListItem[]; error?: string };

/**
 * The company's invoices, optionally filtered by status. While a request is
 * in flight `loading` is true and the previous invoices stay available, so
 * the table doesn't flash empty on a filter change or reload.
 */
export function useInvoices(status?: InvoiceStatus) {
  const [reloads, setReloads] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [lastInvoices, setLastInvoices] = useState<InvoiceListItem[]>([]);
  const key = `${status ?? "all"}:${reloads}`;

  useEffect(() => {
    const controller = new AbortController();
    fetchInvoices(status, controller.signal).then(
      (invoices) => {
        setResult({ key, invoices });
        setLastInvoices(invoices);
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setResult({ key, error: errorMessage(error) });
      },
    );
    return () => controller.abort();
  }, [status, key]);

  const reload = useCallback(() => setReloads((count) => count + 1), []);
  const current = result?.key === key ? result : null;
  return {
    invoices: current?.invoices ?? lastInvoices,
    loading: current === null,
    error: current?.error ?? null,
    reload,
  };
}
