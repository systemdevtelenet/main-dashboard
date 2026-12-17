import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { postgres } from "../insights/db";
import { serve } from "../insights/api";

test(
  "dev restores the briefing after a worker leaves a stale socket",
  {
    skip: process.platform !== "linux",
  },
  async (t) => {
    // Use a disposable project and home directory so the test cannot reuse a developer's worker.
    const root = await mkdtemp("/tmp/insights-dev-");
    t.after(() => rm(root, { recursive: true, force: true }));
    for (const name of ["node_modules", "database", "insights"])
      await symlink(resolve(name), join(root, name));
    await mkdir(join(root, "app"));
    for (const name of ["package.json", "dev.mjs"])
      await cp(name, join(root, name));
    const env: NodeJS.ProcessEnv = {
      HOME: root,
      PATH: process.env.PATH,
      NODE_ENV: "development",
      NEXT_TELEMETRY_DISABLED: "1",
      SUPABASE_URL: "http://127.0.0.1:1",
      SUPABASE_SERVICE_ROLE_KEY: "fixture",
      INSIGHTS_AI_ENABLED: "false",
    };
    await writeFile(join(root, ".env.local"), "INSIGHTS_LOCAL_MODEL=test\n");
    // Exit without closing the listener, just like an interrupted worker.
    const dir = execFileSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "-e",
        `
    const {localDirectory, socketName} = require("./insights/local-path.ts");
    const dir = localDirectory();
    require("node:fs").mkdirSync(dir, {mode: 0o700});
    require("node:net").createServer().listen(dir + "/" + socketName, () => {
      process.stdout.write(dir, () => process.exit());
    });
  `,
      ],
      { cwd: root, env, encoding: "utf8" },
    );
    // Exercise the actual development launcher after leaving a stale socket on disk.
    const dev = spawn(
      "npm",
      [
        "run",
        "dev",
        "--",
        "--webpack",
        "--port",
        "0",
        "--hostname",
        "127.0.0.1",
      ],
      {
        cwd: root,
        env,
        detached: true,
        stdio: "ignore",
      },
    );
    // Check readiness through the same socket transport used by the web process.
    const db = postgres({ socketDirectory: dir });
    try {
      for (let attempt = 0; attempt < 120; attempt++) {
        await delay(250);
        const response = await serve(
          new Request("http://localhost/api/ai-insights/briefing"),
          ["briefing"],
          async () => "fixture",
          () => db,
        );
        if (response.ok) return;
        if (dev.exitCode !== null) break;
      }
      assert.fail("Briefing still unavailable after dev startup");
    } finally {
      await db.close();
      if (dev.pid && dev.exitCode === null) {
        process.kill(-dev.pid, "SIGTERM");
        await new Promise((resolve) => dev.once("close", resolve));
      }
    }
  },
);
