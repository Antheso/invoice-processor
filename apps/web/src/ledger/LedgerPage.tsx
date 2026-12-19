import { formatEuros, type LedgerEntry } from "@invoice-processor/core";
import { Alert, Box, Button, Stack, Typography } from "@mui/material";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import { useLedger } from "../api/useLedger.ts";

const euros = (value: number) => formatEuros(value);

const columns: GridColDef<LedgerEntry>[] = [
  { field: "supplierName", headerName: "Supplier", flex: 1.5, minWidth: 180 },
  { field: "invoiceNumber", headerName: "Invoice number", flex: 1, minWidth: 140 },
  { field: "netTotal", headerName: "Net", type: "number", width: 130, valueFormatter: euros },
  { field: "vatTotal", headerName: "VAT", type: "number", width: 130, valueFormatter: euros },
  { field: "grossTotal", headerName: "Gross", type: "number", width: 130, valueFormatter: euros },
  {
    field: "postedAt",
    headerName: "Posted at",
    width: 190,
    valueFormatter: (value: string) => new Date(value).toLocaleString(),
  },
];

/** Read-only: what the mock ERP received for the company. */
export function LedgerPage() {
  const { entries, loading, error, reload } = useLedger();
  return (
    <Stack spacing={2}>
      <Typography variant="h5" component="h1">
        Ledger
      </Typography>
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
          <DataGrid
            rows={entries}
            columns={columns}
            loading={loading}
            localeText={{ noRowsLabel: "Nothing posted yet." }}
            disableRowSelectionOnClick
            initialState={{
              sorting: { sortModel: [{ field: "postedAt", sort: "desc" }] },
              pagination: { paginationModel: { pageSize: 25 } },
            }}
            pageSizeOptions={[25, 50, 100]}
            sx={{ bgcolor: "background.paper" }}
          />
        </Box>
      )}
    </Stack>
  );
}
