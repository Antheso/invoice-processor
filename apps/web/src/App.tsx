import { Container, Typography } from "@mui/material";
import { appName } from "@invoice-processor/core";

export function App() {
  return (
    <Container sx={{ py: 4 }}>
      <Typography variant="h4" component="h1">
        {appName}
      </Typography>
      <Typography color="text.secondary">Review queue coming soon.</Typography>
    </Container>
  );
}
