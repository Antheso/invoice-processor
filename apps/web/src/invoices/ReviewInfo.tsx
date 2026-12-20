import type { Flag, FlagSeverity, ReviewEvent } from "@invoice-processor/core";
import { Chip, List, ListItem, ListItemText, Typography } from "@mui/material";
import { describeCorrection } from "./fields.ts";

const SEVERITY_STYLES = {
  hard: { label: "Hard", color: "error", variant: "filled", border: "error.main" },
  soft: { label: "Soft", color: "warning", variant: "outlined", border: "warning.main" },
} as const satisfies Record<FlagSeverity, object>;

/** The flags with their reasons; hard ones (which block approval) stand out in red. */
export function FlagList(props: { flags: readonly Flag[] }) {
  return (
    <List aria-label="Flags" disablePadding>
      {props.flags.map((flag, index) => {
        const style = SEVERITY_STYLES[flag.severity];
        return (
          <ListItem
            key={`${flag.code}-${index}`}
            disableGutters
            sx={{
              alignItems: "flex-start",
              gap: 1.5,
              borderLeft: 4,
              borderColor: style.border,
              pl: 1.5,
              mb: 1,
            }}
          >
            <Chip
              size="small"
              label={style.label}
              color={style.color}
              variant={style.variant}
              sx={{ mt: 0.5 }}
            />
            <ListItemText
              primary={flag.reason}
              secondary={flag.code}
              slotProps={{ secondary: { sx: { fontFamily: "monospace" } } }}
            />
          </ListItem>
        );
      })}
    </List>
  );
}

const describe = (event: ReviewEvent): string => {
  switch (event.type) {
    case "approved": {
      const outcome = event.outcome === "posted" ? "posted" : "posting failed";
      const reason = event.overrideReason ? `, override reason: ${event.overrideReason}` : "";
      return `Approved (${outcome})${reason}`;
    }
    case "rejected":
      return `Rejected: ${event.reason}`;
    case "corrected":
      return `Corrected ${event.changes.map(describeCorrection).join("; ")}`;
  }
};

/** What reviewers did with the invoice, oldest first. */
export function ReviewHistory(props: { history: readonly ReviewEvent[] }) {
  return (
    <List aria-label="Review history" disablePadding>
      {props.history.map((event, index) => (
        <ListItem key={index} disableGutters>
          <ListItemText
            primary={describe(event)}
            secondary={
              <Typography component="time" variant="body2" dateTime={event.at}>
                {new Date(event.at).toLocaleString()}
              </Typography>
            }
          />
        </ListItem>
      ))}
    </List>
  );
}
