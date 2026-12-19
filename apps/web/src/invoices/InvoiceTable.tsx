import { formatEuros, type InvoiceListItem } from "@invoice-processor/core";
import { Chip, Link } from "@mui/material";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import { Link as RouterLink, useNavigate } from "react-router";
import { STATUS_COLORS, STATUS_LABELS } from "./status.ts";

const columns: GridColDef<InvoiceListItem>[] = [
  {
    field: "fileName",
    headerName: "File",
    flex: 1,
    minWidth: 140,
    renderCell: ({ row }) => (
      <Link component={RouterLink} to={`/invoices/${encodeURIComponent(row.id)}`}>
        {row.fileName}
      </Link>
    ),
  },
  { field: "supplierName", headerName: "Supplier", flex: 1.5, minWidth: 180 },
  { field: "invoiceNumber", headerName: "Invoice number", flex: 1, minWidth: 140 },
  {
    field: "grossTotal",
    headerName: "Gross total",
    type: "number",
    width: 140,
    valueFormatter: (value: number | null) => (value === null ? "" : formatEuros(value)),
  },
  {
    field: "status",
    headerName: "Status",
    width: 150,
    renderCell: ({ row }) => (
      <Chip size="small" label={STATUS_LABELS[row.status]} color={STATUS_COLORS[row.status]} />
    ),
  },
  { field: "flagCount", headerName: "Flags", type: "number", width: 90 },
];

export function InvoiceTable(props: {
  invoices: InvoiceListItem[];
  loading: boolean;
  emptyLabel: string;
}) {
  const navigate = useNavigate();
  return (
    <DataGrid
      rows={props.invoices}
      columns={columns}
      loading={props.loading}
      localeText={{ noRowsLabel: props.emptyLabel }}
      disableRowSelectionOnClick
      onRowClick={({ row }) => navigate(`/invoices/${encodeURIComponent(row.id)}`)}
      initialState={{ pagination: { paginationModel: { pageSize: 25 } } }}
      pageSizeOptions={[25, 50, 100]}
      sx={{ bgcolor: "background.paper", "& .MuiDataGrid-row": { cursor: "pointer" } }}
    />
  );
}
