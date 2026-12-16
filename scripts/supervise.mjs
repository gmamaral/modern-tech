import { spawn } from "node:child_process";

const CODES = { SIGINT: 130, SIGTERM: 143 };

/**
 * Run a command and make Ctrl+C always end it. `next start` closes gracefully: it waits for every
 * open connection, and a port forwarder (VS Code Remote) can hold one open forever. So pass the
 * signal on, wait `graceMs` for a clean stop, then end the child with SIGKILL.
 */
export function supervise(command, args, graceMs = 3000) {
  const child = spawn(command, args, { stdio: "inherit" });
  let stopping = null;
  const stop = (signal) => {
    if (stopping) return child.kill("SIGKILL"); // A second Ctrl+C: stop now.
    stopping = signal;
    child.kill(signal);
    setTimeout(() => {
      console.error(`Still running after ${graceMs / 1000}s (an open connection?): stopping it now.`);
      child.kill("SIGKILL");
    }, graceMs).unref();
  };
  process.on("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => stop("SIGTERM"));
  child.on("exit", (code) => process.exit(stopping ? CODES[stopping] : (code ?? 1)));
  return child;
}
