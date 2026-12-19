import { buildApp } from "./app.ts";

const port = 3000;
const app = buildApp();

try {
  await app.listen({ port, host: "127.0.0.1" });
  console.log(`Server listening on http://127.0.0.1:${port}`);
} catch (error) {
  console.error(error);
  process.exit(1);
}
