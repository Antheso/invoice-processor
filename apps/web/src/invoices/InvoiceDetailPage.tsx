import {
  approvalBlockers,
  EMPTY_FIELDS,
  needsOverrideReason,
  type InvoiceDetail,
} from "@invoice-processor/core";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Grid,
  Link,
  Paper,
  Stack,
  Typography,
} from "@mui/material";
import { useState } from "react";
import { Link as RouterLink, useParams } from "react-router";
import {
  approveInvoice,
  errorMessage,
  invoicePdfUrl,
  rejectInvoice,
  updateInvoiceFields,
} from "../api/client.ts";
import { useInvoice } from "../api/useInvoice.ts";
import { InvoiceFieldsForm } from "./InvoiceFieldsForm.tsx";
import { InvoiceFieldsView } from "./InvoiceFieldsView.tsx";
import { FlagList, ReviewHistory } from "./ReviewInfo.tsx";
import { ReasonDialog } from "./ReasonDialog.tsx";
import { STATUS_COLORS, STATUS_LABELS } from "./status.ts";

type OpenDialog = "approve" | "reject" | null;

/** What a reviewer sees of a flagged invoice, and the approve / reject actions. */
function ReviewActions(props: {
  invoice: InvoiceDetail;
  /** While fields are being edited: approving would post the unsaved old ones. */
  editing: boolean;
  onDone: (invoice: InvoiceDetail) => void;
}) {
  const { invoice } = props;
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The same rules the API enforces; `posting_failed` doesn't block.
  const blocking = approvalBlockers(invoice.flags);
  const needsReason = needsOverrideReason(invoice.flags);

  const run = async (action: () => Promise<InvoiceDetail>) => {
    setBusy(true);
    setError(null);
    try {
      const updated = await action();
      props.onDone(updated);
      setDialog(null);
      // An approve whose posting failed leaves the invoice flagged; say why.
      const failed = updated.flags.find((flag) => flag.code === "posting_failed");
      if (updated.status === "flagged" && failed) setError(failed.reason);
    } catch (actionError) {
      setError(errorMessage(actionError));
    } finally {
      setBusy(false);
    }
  };

  const approve = (overrideReason?: string) =>
    run(() => approveInvoice(invoice.id, overrideReason ? { overrideReason } : {}));
  const reject = (reason: string) => run(() => rejectInvoice(invoice.id, { reason }));

  return (
    <Stack spacing={1}>
      <Stack direction="row" spacing={1}>
        <Button
          variant="contained"
          disabled={blocking.length > 0 || busy || props.editing}
          loading={busy && dialog === null}
          aria-describedby={blocking.length > 0 ? "approve-blocked" : undefined}
          onClick={() => (needsReason ? setDialog("approve") : void approve())}
        >
          Approve
        </Button>
        <Button
          variant="outlined"
          color="error"
          disabled={busy || props.editing}
          onClick={() => setDialog("reject")}
        >
          Reject
        </Button>
      </Stack>
      {props.editing && (
        <Typography variant="body2" color="text.secondary">
          Save or cancel the edit first.
        </Typography>
      )}
      {blocking.length > 0 && (
        <Typography id="approve-blocked" variant="body2" color="text.secondary">
          Hard flags block approval: {blocking.map((flag) => flag.code).join(", ")}. Fix the fields
          or reject the invoice.
        </Typography>
      )}
      {error && dialog === null && <Alert severity="error">{error}</Alert>}

      <ReasonDialog
        open={dialog === "approve"}
        title="Approve with soft flags"
        description="This invoice still has soft flags. Say why it can be posted anyway; the reason is recorded."
        label="Override reason"
        confirmLabel="Approve and post"
        busy={busy}
        error={error}
        onCancel={() => setDialog(null)}
        onConfirm={approve}
      />
      <ReasonDialog
        open={dialog === "reject"}
        title="Reject invoice"
        description="The invoice will not be posted. The reason is recorded."
        label="Reason"
        confirmLabel="Reject invoice"
        confirmColor="error"
        busy={busy}
        error={error}
        onCancel={() => setDialog(null)}
        onConfirm={reject}
      />
    </Stack>
  );
}

export function InvoiceDetailPage() {
  const { id = "" } = useParams();
  const { invoice, loading, error, reload, replace } = useInvoice(id);
  const [editing, setEditing] = useState(false);

  const back = (
    <Link component={RouterLink} to="/invoices">
      ← Invoices
    </Link>
  );

  if (error) {
    return (
      <Stack spacing={2}>
        {back}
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
      </Stack>
    );
  }
  if (loading || !invoice) {
    return (
      <Stack spacing={2}>
        {back}
        <CircularProgress aria-label="Loading invoice" />
      </Stack>
    );
  }

  return (
    <Stack spacing={2}>
      {back}
      <Stack direction="row" spacing={2} sx={{ alignItems: "center" }}>
        <Typography variant="h5" component="h1">
          {invoice.fileName}
        </Typography>
        <Chip label={STATUS_LABELS[invoice.status]} color={STATUS_COLORS[invoice.status]} />
      </Stack>

      <Grid container spacing={2}>
        <Grid size={{ xs: 12, md: 6 }}>
          <Stack spacing={2}>
            {invoice.flags.length > 0 && (
              <Paper sx={{ p: 2 }}>
                <Typography variant="h6" component="h2" gutterBottom>
                  Flags
                </Typography>
                <FlagList flags={invoice.flags} />
              </Paper>
            )}
            {invoice.status === "flagged" && (
              <Paper sx={{ p: 2 }}>
                <ReviewActions invoice={invoice} editing={editing} onDone={replace} />
              </Paper>
            )}
            <Paper sx={{ p: 2 }}>
              <Stack
                direction="row"
                sx={{ alignItems: "center", justifyContent: "space-between", mb: 1 }}
              >
                <Typography variant="h6" component="h2">
                  {editing ? "Edit fields" : "Extracted fields"}
                </Typography>
                {invoice.status === "flagged" && !editing && (
                  <Button size="small" variant="outlined" onClick={() => setEditing(true)}>
                    Edit fields
                  </Button>
                )}
              </Stack>
              {editing && invoice.status === "flagged" ? (
                <InvoiceFieldsForm
                  fields={invoice.fields ?? EMPTY_FIELDS}
                  onCancel={() => setEditing(false)}
                  onSave={async (body) => {
                    replace(await updateInvoiceFields(invoice.id, body));
                    setEditing(false);
                  }}
                />
              ) : invoice.fields ? (
                <InvoiceFieldsView fields={invoice.fields} />
              ) : (
                <Typography color="text.secondary">No fields: extraction failed.</Typography>
              )}
            </Paper>
            {invoice.history.length > 0 && (
              <Paper sx={{ p: 2 }}>
                <Typography variant="h6" component="h2" gutterBottom>
                  Review history
                </Typography>
                <ReviewHistory history={invoice.history} />
              </Paper>
            )}
          </Stack>
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <Box
            component="iframe"
            title="Original PDF"
            src={invoicePdfUrl(invoice.id)}
            sx={{
              width: "100%",
              height: { xs: 600, md: "calc(100vh - 180px)" },
              minHeight: 600,
              border: 1,
              borderColor: "divider",
              borderRadius: 1,
              bgcolor: "background.paper",
              position: { md: "sticky" },
              top: 16,
            }}
          />
        </Grid>
      </Grid>
    </Stack>
  );
}
