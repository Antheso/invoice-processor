import { Navigate, Route, Routes } from "react-router";
import { AppShell } from "./AppShell.tsx";
import { InvoiceDetailPage } from "./invoices/InvoiceDetailPage.tsx";
import { InvoicesPage } from "./invoices/InvoicesPage.tsx";
import { LedgerPage } from "./ledger/LedgerPage.tsx";

/** The routes; the router itself is provided by `main.tsx` (or a test). */
export function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Navigate to="/invoices" replace />} />
        <Route path="invoices" element={<InvoicesPage />} />
        <Route path="invoices/:id" element={<InvoiceDetailPage />} />
        <Route path="ledger" element={<LedgerPage />} />
        <Route path="*" element={<Navigate to="/invoices" replace />} />
      </Route>
    </Routes>
  );
}
