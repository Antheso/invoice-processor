import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  TextField,
} from "@mui/material";
import { useState } from "react";

/** A dialog that asks for a required reason before confirming an action. */
export function ReasonDialog(props: {
  open: boolean;
  title: string;
  description: string;
  label: string;
  confirmLabel: string;
  confirmColor?: "primary" | "error";
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const trimmed = reason.trim();

  return (
    <Dialog
      open={props.open}
      onClose={props.busy ? undefined : props.onCancel}
      slotProps={{ transition: { onExited: () => setReason("") } }}
      fullWidth
      maxWidth="sm"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (trimmed) props.onConfirm(trimmed);
        }}
      >
        <DialogTitle>{props.title}</DialogTitle>
        <DialogContent>
          <DialogContentText sx={{ mb: 2 }}>{props.description}</DialogContentText>
          <TextField
            autoFocus
            required
            fullWidth
            multiline
            minRows={2}
            label={props.label}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          {props.error && (
            <Alert severity="error" sx={{ mt: 2 }}>
              {props.error}
            </Alert>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={props.onCancel} disabled={props.busy}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="contained"
            color={props.confirmColor ?? "primary"}
            disabled={!trimmed}
            loading={props.busy}
          >
            {props.confirmLabel}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
