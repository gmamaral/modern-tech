import { createRequire } from "node:module";
import { supervise } from "./supervise.mjs";

// `npm start`: the production server, with a Ctrl+C that always quits (see supervise.mjs).
const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
supervise(process.execPath, [next, "start", ...process.argv.slice(2)]);
