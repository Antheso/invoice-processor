/**
 * The demo's main path through the real app: reset, run the pipeline, fix a
 * flagged invoice, approve it and find it in the ledger; and a hard flag that
 * blocks approval. The server runs with the stub extractor (see `env.ts`), so
 * every sample gets exactly its expected fields and flags:
 *
 * - `inv-005.pdf`: `totals_mismatch` only; its gross total is 10.00 € more
 *   than net + VAT, and correcting it clears the flag.
 * - `inv-009.pdf`: `wrong_buyer`, a hard flag no edit here fixes.
 */
import { expect, test, type Page } from "@playwright/test";
import { loadConfig, resetDemo } from "@invoice-processor/core/pipeline";
import { e2eEnv } from "./env.ts";

test.beforeAll(() => {
  resetDemo(loadConfig(e2eEnv));
});

async function openInvoice(page: Page, fileName: string) {
  await page.getByRole("link", { name: "Invoices", exact: true }).click();
  await page.getByRole("link", { name: fileName }).click();
  await expect(page.getByRole("heading", { level: 1, name: fileName })).toBeVisible();
}

test("the main demo path", async ({ page }) => {
  await test.step("run the pipeline from the UI", async () => {
    await page.goto("/invoices");
    await expect(page.getByText("No invoices yet.")).toBeVisible();
    await page.getByRole("button", { name: "Run pipeline" }).click();
    await expect(page.getByRole("alert")).toHaveText(
      /Processed \d+: [1-9]\d* posted, [1-9]\d* flagged\. Skipped 0\./,
    );
  });

  await test.step("fix a flagged invoice and approve it", async () => {
    await openInvoice(page, "inv-005.pdf");
    const flags = page.getByRole("list", { name: "Flags" });
    await expect(flags).toContainText("totals_mismatch");
    const approve = page.getByRole("button", { name: "Approve" });
    await expect(approve).toBeDisabled();

    // The gross total that doesn't match net + VAT.
    await page.getByRole("button", { name: "Edit fields" }).click();
    await page.getByLabel("Gross total (€)").fill("614.39");
    await page.getByRole("button", { name: "Save" }).click();

    await expect(flags).toBeHidden();
    await expect(page.getByRole("list", { name: "Review history" })).toContainText("Gross total");
    await expect(approve).toBeEnabled();
    await approve.click();
    await expect(page.getByText("Posted", { exact: true })).toBeVisible();
  });

  await test.step("find it in the ledger", async () => {
    await page.getByRole("link", { name: "Ledger", exact: true }).click();
    const entry = page.getByRole("row").filter({ hasText: "ZK 2610-08" });
    await expect(entry).toContainText("UAB Žalia kava");
    await expect(entry).toContainText("614.39 €");
  });

  await test.step("an invoice with a hard flag can't be approved", async () => {
    await openInvoice(page, "inv-009.pdf");
    await expect(page.getByRole("list", { name: "Flags" })).toContainText("wrong_buyer");
    await expect(page.getByRole("button", { name: "Approve" })).toBeDisabled();
    await expect(page.getByText("Hard flags block approval: wrong_buyer.")).toBeVisible();

    // The API refuses it too, whatever the UI shows.
    const id = new URL(page.url()).pathname.split("/").pop() ?? "";
    const response = await page.request.post(`/api/invoices/${id}/approve`, { data: {} });
    expect(response.status()).toBe(409);
    expect(await response.json()).toEqual({ error: "Hard flags block approval: wrong_buyer." });
  });
});
