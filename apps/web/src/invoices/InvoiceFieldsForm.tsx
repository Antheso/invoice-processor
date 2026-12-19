import {
  formatEuros,
  toCents,
  type EditFieldsBody,
  type InvoiceFields,
} from "@invoice-processor/core";
import { Alert, Box, Button, Grid, Stack, TextField, Typography } from "@mui/material";
import { useState } from "react";
import { HEADER_FIELDS, LINE_FIELDS } from "./fields.ts";

type HeaderKey = (typeof HEADER_FIELDS)[number]["key"];
type LineKey = (typeof LINE_FIELDS)[number]["key"];
type Kind = (typeof HEADER_FIELDS)[number]["kind"] | (typeof LINE_FIELDS)[number]["kind"];

/** What the inputs hold: text, with money as euros ("121.00"). */
type FormValues = { header: Record<HeaderKey, string>; lines: Array<Record<LineKey, string>> };

/** Cents as an input value: euros with two decimals, no symbol. */
const eurosInput = (cents: number) => formatEuros(cents).replace(/\s*€$/, "");

function toInput(kind: Kind, value: string | number | null): string {
  if (value === null) return "";
  return kind === "money" && typeof value === "number" ? eurosInput(value) : String(value);
}

function toFormValues(fields: InvoiceFields): FormValues {
  const header = Object.fromEntries(
    HEADER_FIELDS.map((field) => [field.key, toInput(field.kind, fields[field.key])]),
  ) as Record<HeaderKey, string>;
  const lines = fields.lineItems.map(
    (line) =>
      Object.fromEntries(
        LINE_FIELDS.map((field) => [field.key, toInput(field.kind, line[field.key])]),
      ) as Record<LineKey, string>,
  );
  return { header, lines };
}

const ERRORS: Record<Kind, string> = {
  text: "",
  date: "Enter a date.",
  money: "Enter an amount in euros, e.g. 12.34.",
  number: "Enter a number.",
  rate: "Enter a whole percentage, 0 to 100.",
};

type Parsed = { ok: true; value: string | number | null } | { ok: false };

/** An input's value as stored; blank is `null` (missing), where that's allowed. */
function parse(kind: Kind, input: string, required: boolean): Parsed {
  const text = input.trim();
  if (text === "") {
    // A line's description may be blank; its numbers may not.
    if (!required) return { ok: true, value: null };
    return kind === "text" ? { ok: true, value: "" } : { ok: false };
  }
  switch (kind) {
    case "text":
    case "date":
      return { ok: true, value: text };
    case "money":
      return /^-?\d+(?:[.,]\d{1,2})?$/.test(text)
        ? { ok: true, value: toCents(Number(text.replace(",", "."))) }
        : { ok: false };
    case "number":
      return /^-?\d+(?:[.,]\d+)?$/.test(text)
        ? { ok: true, value: Number(text.replace(",", ".")) }
        : { ok: false };
    case "rate":
      return /^\d{1,3}$/.test(text) && Number(text) <= 100
        ? { ok: true, value: Number(text) }
        : { ok: false };
  }
}

/** The edit body, or `null` while some input is invalid. */
function toBody(values: FormValues): EditFieldsBody | null {
  const body: Record<string, unknown> = {};
  for (const field of HEADER_FIELDS) {
    const parsed = parse(field.kind, values.header[field.key], false);
    if (!parsed.ok) return null;
    body[field.key] = parsed.value;
  }
  const lineItems: Array<Record<string, unknown>> = [];
  for (const line of values.lines) {
    const item: Record<string, unknown> = {};
    for (const field of LINE_FIELDS) {
      const parsed = parse(field.kind, line[field.key], true);
      if (!parsed.ok) return null;
      item[field.key] = parsed.value;
    }
    lineItems.push(item);
  }
  return { ...body, lineItems } as EditFieldsBody;
}

function FieldInput(props: {
  label: string;
  kind: Kind;
  value: string;
  required: boolean;
  onChange: (value: string) => void;
}) {
  const { kind } = props;
  const invalid = !parse(kind, props.value, props.required).ok;
  return (
    <TextField
      fullWidth
      size="small"
      label={kind === "money" ? `${props.label} (€)` : props.label}
      type={kind === "date" ? "date" : "text"}
      value={props.value}
      error={invalid}
      helperText={invalid ? ERRORS[kind] : undefined}
      onChange={(event) => props.onChange(event.target.value)}
      slotProps={{
        inputLabel: kind === "date" ? { shrink: true } : undefined,
        htmlInput: kind === "text" || kind === "date" ? undefined : { inputMode: "decimal" },
      }}
    />
  );
}

/**
 * The fields of a flagged invoice as a form: header fields and the existing
 * line items (lines can't be added or removed here). Money is entered in
 * euros and sent in cents; a blank header field is sent as missing.
 */
export function InvoiceFieldsForm(props: {
  fields: InvoiceFields;
  onSave: (body: EditFieldsBody) => Promise<void>;
  onCancel: () => void;
}) {
  const [values, setValues] = useState(() => toFormValues(props.fields));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const body = toBody(values);

  const setHeader = (key: HeaderKey, value: string) =>
    setValues((current) => ({ ...current, header: { ...current.header, [key]: value } }));
  const setLine = (index: number, key: LineKey, value: string) =>
    setValues((current) => ({
      ...current,
      lines: current.lines.map((line, i) => (i === index ? { ...line, [key]: value } : line)),
    }));

  const save = async () => {
    if (!body) return;
    setBusy(true);
    setError(null);
    try {
      await props.onSave(body);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError));
      setBusy(false);
    }
  };

  return (
    <Box
      component="form"
      aria-label="Edit fields"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Grid container spacing={2}>
        {HEADER_FIELDS.map((field) => (
          <Grid key={field.key} size={{ xs: 12, sm: 6 }}>
            <FieldInput
              label={field.label}
              kind={field.kind}
              required={false}
              value={values.header[field.key]}
              onChange={(value) => setHeader(field.key, value)}
            />
          </Grid>
        ))}
      </Grid>

      <Typography variant="subtitle1" component="h3" sx={{ mt: 2, mb: 1 }}>
        Line items
      </Typography>
      {values.lines.length === 0 && (
        <Typography variant="body2" color="text.secondary">
          No line items.
        </Typography>
      )}
      <Stack spacing={2}>
        {values.lines.map((line, index) => (
          <Grid key={index} container spacing={1} role="group" aria-label={`Line ${index + 1}`}>
            {LINE_FIELDS.map((field) => (
              <Grid key={field.key} size={field.key === "description" ? 12 : { xs: 6, sm: 2.4 }}>
                <FieldInput
                  label={`Line ${index + 1} ${field.label}`}
                  kind={field.kind}
                  required
                  value={line[field.key]}
                  onChange={(value) => setLine(index, field.key, value)}
                />
              </Grid>
            ))}
          </Grid>
        ))}
      </Stack>

      {error && (
        <Alert severity="error" sx={{ mt: 2 }}>
          {error}
        </Alert>
      )}
      <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
        <Button type="submit" variant="contained" disabled={!body || busy} loading={busy}>
          Save
        </Button>
        <Button disabled={busy} onClick={props.onCancel}>
          Cancel
        </Button>
      </Stack>
    </Box>
  );
}
