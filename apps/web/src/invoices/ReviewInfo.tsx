import type { Flag, ReviewEvent } from "@invoice-processor/core";
import { Chip, List, ListItem, ListItemText, Typography } from "@mui/material";

/** The flags with their reasons; hard ones (which block approval) stand out in red. */
export function FlagList(props: { flags: readonly Flag[] }) {
  return (
    <List aria-label="Flags" disablePadding>
      {props.flags.map((flag, index) => {
        const hard = flag.severity === "hard";
        return (
          <ListItem
            key={`${flag.code}-${index}`}
            disableGutters
            sx={{
              alignItems: "flex-start",
              gap: 1.5,
              borderLeft: 4,
              borderColor: hard ? "error.main" : "warning.main",
              pl: 1.5,
              mb: 1,
            }}
          >
            <Chip
              size="small"
              label={hard ? "Hard" : "Soft"}
              color={hard ? "error" : "warning"}
              variant={hard ? "filled" : "outlined"}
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
