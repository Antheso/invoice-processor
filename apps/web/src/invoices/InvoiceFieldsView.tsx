import { formatEuros, type InvoiceFields } from "@invoice-processor/core";
import {
  Box,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";

const euros = (cents: number | null) => (cents === null ? null : formatEuros(cents));

/** A missing value, shown so it is easy to spot. */
const Missing = () => (
  <Typography component="span" variant="body2" color="error">
    missing
  </Typography>
);

function FieldRow(props: { label: string; value: string | null }) {
  return (
    <TableRow>
      <TableCell component="th" scope="row" sx={{ color: "text.secondary", width: "40%" }}>
        {props.label}
      </TableCell>
      <TableCell>{props.value ?? <Missing />}</TableCell>
    </TableRow>
  );
}

/** The extracted header fields and line items, money in euros. */
export function InvoiceFieldsView(props: { fields: InvoiceFields }) {
  const { fields } = props;
  return (
    <Box>
      <Table size="small" aria-label="Fields">
        <TableBody>
          <FieldRow label="Supplier" value={fields.supplierName} />
          <FieldRow label="Supplier VAT number" value={fields.supplierVatNumber} />
          <FieldRow label="Buyer" value={fields.buyerName} />
          <FieldRow label="Buyer VAT number" value={fields.buyerVatNumber} />
          <FieldRow label="Invoice number" value={fields.invoiceNumber} />
          <FieldRow label="Issue date" value={fields.issueDate} />
          <FieldRow label="Due date" value={fields.dueDate} />
          <FieldRow label="Currency" value={fields.currency} />
          <FieldRow label="Net total" value={euros(fields.netTotal)} />
          <FieldRow label="VAT total" value={euros(fields.vatTotal)} />
          <FieldRow label="Gross total" value={euros(fields.grossTotal)} />
        </TableBody>
      </Table>

      <Typography variant="subtitle1" component="h3" sx={{ mt: 2, mb: 1 }}>
        Line items
      </Typography>
      <TableContainer>
        <Table size="small" aria-label="Line items">
          <TableHead>
            <TableRow>
              <TableCell>Description</TableCell>
              <TableCell align="right">Qty</TableCell>
              <TableCell align="right">Unit price</TableCell>
              <TableCell align="right">Net</TableCell>
              <TableCell align="right">VAT %</TableCell>
              <TableCell align="right">VAT</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {fields.lineItems.length === 0 && (
              <TableRow>
                <TableCell colSpan={6}>
                  <Missing />
                </TableCell>
              </TableRow>
            )}
            {fields.lineItems.map((line, index) => (
              <TableRow key={index}>
                <TableCell>{line.description}</TableCell>
                <TableCell align="right">{line.quantity}</TableCell>
                <TableCell align="right">{formatEuros(line.unitPrice)}</TableCell>
                <TableCell align="right">{formatEuros(line.net)}</TableCell>
                <TableCell align="right">{line.vatRate}</TableCell>
                <TableCell align="right">
                  {formatEuros(line.vatAmount)}
                  {line.vatAmountComputed && (
                    <Typography component="div" variant="caption" color="text.secondary">
                      computed (not on the invoice)
                    </Typography>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  );
}
