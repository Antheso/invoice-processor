import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { App } from "../App.tsx";

/** Renders the whole app at `path`. */
export function renderApp(path = "/") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}
