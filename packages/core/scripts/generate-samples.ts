import path from "node:path";
import { writeSamples } from "../src/samples/generate.ts";

const rootDir = path.resolve(import.meta.dirname, "../../..");
const written = await writeSamples(rootDir);
console.log(`Wrote ${written.length} files under ${rootDir}`);
