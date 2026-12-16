import { describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const supervise = fileURLToPath(new URL("../../scripts/supervise.mjs", import.meta.url));

// A child that ignores Ctrl+C, like `next start` waiting on a connection that never closes.
const STUBBORN = "process.on('SIGINT', () => {}); setInterval(() => {}, 1000); console.log('ready');";

describe("npm start: Ctrl+C always stops the server", () => {
  it("stops a child that ignores SIGINT once the grace period is over", async () => {
    // 1. Run the supervisor around the stubborn child, with a short grace period.
    const script = `import(${JSON.stringify(supervise)}).then((m) => m.supervise(process.execPath, ["-e", ${JSON.stringify(STUBBORN)}], 300));`;
    const proc = spawn(process.execPath, ["-e", script], { stdio: ["ignore", "pipe", "inherit"] });
    await new Promise((ready) => proc.stdout.once("data", ready));

    // 2. Press Ctrl+C: the supervisor must exit soon after the grace period, with the SIGINT code.
    const started = Date.now();
    proc.kill("SIGINT");
    const code = await new Promise((done) => proc.on("exit", (c) => done(c)));
    expect(code).toBe(130);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});
