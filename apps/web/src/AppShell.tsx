import { AppBar, Box, Button, Container, Toolbar, Typography } from "@mui/material";
import { appName } from "@invoice-processor/core";
import { NavLink, Outlet } from "react-router";

/** The pages in the top navigation. */
const NAV_ITEMS = [
  { to: "/invoices", label: "Invoices" },
  { to: "/ledger", label: "Ledger" },
] as const;

export function AppShell() {
  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "grey.50" }}>
      <AppBar position="static">
        <Toolbar sx={{ gap: 3 }}>
          <Typography variant="h6" component="div">
            {appName}
          </Typography>
          <Box component="nav" sx={{ display: "flex", gap: 1 }}>
            {NAV_ITEMS.map((item) => (
              <Button
                key={item.to}
                component={NavLink}
                to={item.to}
                color="inherit"
                sx={{ "&.active": { bgcolor: "rgba(255, 255, 255, 0.16)" } }}
              >
                {item.label}
              </Button>
            ))}
          </Box>
        </Toolbar>
      </AppBar>
      <Container maxWidth="lg" sx={{ py: 3 }}>
        <Outlet />
      </Container>
    </Box>
  );
}
