import {
  InvoiceStatusSchema,
  type InvoiceStatus,
  type PipelineRunResponse,
} from "@invoice-processor/core";
import {
  Alert,
  Box,
  Button,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { errorMessage, runPipeline } from "../api/client.ts";
import { useInvoices } from "../api/useInvoices.ts";
import { InvoiceTable } from "./InvoiceTable.tsx";
import { STATUS_LABELS } from "./status.ts";

function summarize(summary: PipelineRunResponse): string {
  const count = (status: InvoiceStatus) =>
    summary.processed.filter((file) => file.status === status).length;
  return (
    `Processed ${summary.processed.length}: ${count("ready")} ready to post, ` +
    `${count("flagged")} flagged. Skipped ${summary.skipped.length}.`
  );
}

type RunOutcome = { severity: "success" | "error"; message: string };

export function InvoicesPage() {
  // The filter lives in the URL (`?status=`), so it survives reloads and links.
  const [searchParams, setSearchParams] = useSearchParams();
  const parsedStatus = InvoiceStatusSchema.safeParse(searchParams.get("status"));
  const status = parsedStatus.success ? parsedStatus.data : undefined;
  const { invoices, loading, error, reload } = useInvoices(status);

  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState<RunOutcome | null>(null);

  const onRun = async () => {
    setRunning(true);
    setOutcome(null);
    try {
      const summary = await runPipeline();
      setOutcome({ severity: "success", message: summarize(summary) });
      reload();
    } catch (runError) {
      setOutcome({ severity: "error", message: errorMessage(runError) });
    } finally {
      setRunning(false);
    }
  };

  return (
    <Stack spacing={2}>
      <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between" }}>
        <Typography variant="h5" component="h1">
          Invoices
        </Typography>
        <Button variant="contained" onClick={onRun} loading={running} loadingPosition="start">
          Run pipeline
        </Button>
      </Stack>

      {outcome && (
        <Alert severity={outcome.severity} onClose={() => setOutcome(null)}>
          {outcome.message}
        </Alert>
      )}

      <ToggleButtonGroup
        exclusive
        size="small"
        aria-label="Filter by status"
        value={status ?? "all"}
        onChange={(_, value: InvoiceStatus | "all" | null) => {
          if (value === null) return; // clicking the selected button again
          setSearchParams(value === "all" ? {} : { status: value });
        }}
      >
        <ToggleButton value="all">All</ToggleButton>
        {InvoiceStatusSchema.options.map((option) => (
          <ToggleButton key={option} value={option}>
            {STATUS_LABELS[option]}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>

      {error ? (
        <Alert
          severity="error"
          action={
            <Button color="inherit" size="small" onClick={reload}>
              Retry
            </Button>
          }
        >
          {error}
        </Alert>
      ) : (
        <Box sx={{ height: 600 }}>
          <InvoiceTable
            invoices={invoices}
            loading={loading}
            emptyLabel={
              status
                ? `No ${STATUS_LABELS[status].toLowerCase()} invoices.`
                : "No invoices yet. Run the pipeline to process the inbox."
            }
          />
        </Box>
      )}
    </Stack>
  );
}
