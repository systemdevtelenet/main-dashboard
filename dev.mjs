import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";

// Resolve Next from this workspace and forward CLI arguments to its development server.
const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const web = spawn(process.execPath, [next, "dev", ...process.argv.slice(2)], {
  stdio: "inherit",
});

// Let Next load its own environment. Match insights:local for the worker.
let worker;
if (process.platform === "linux" && existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
  const env = process.env;
  // Start a companion worker only for a configured local model without remote database URLs.
  if (
    env.NODE_ENV !== "production" &&
    !env.INSIGHTS_DATABASE_URL &&
    !env.INSIGHTS_READ_URL &&
    env.SUPABASE_URL &&
    env.SUPABASE_SERVICE_ROLE_KEY &&
    env.INSIGHTS_LOCAL_MODEL?.trim()
  ) {
    // Next reloads the dashboard independently. Keep the local calculations in sync.
    worker = spawn(
      process.execPath,
      [
        "--watch",
        "--watch-preserve-output",
        "--import",
        "tsx",
        "insights/worker.ts",
        "--local",
        "--if-needed",
      ],
      { stdio: "inherit" },
    );
  }
}

// Forward shutdown to the web process and retire the worker launched with it.
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => web.kill(signal));
}
web.once("exit", (code) => {
  worker?.kill();
  process.exitCode = code ?? 0;
});
