import { Pool } from "pg";
// The briefing API only needs queries. Worker operations also require transactions.
export interface SQL {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    values?: unknown[],
  ): Promise<{ rows: T[] }>;
}
export interface Store extends SQL {
  transaction<T>(fn: (tx: SQL) => Promise<T>): Promise<T>;
}
export function postgres(
  url: string | { socketDirectory: string },
): Store & { close: () => Promise<void> } {
  // The local socket uses one connection to the embedded database. Remote workers use a bounded pool.
  const pool = new Pool({
    ...(typeof url === "string"
      ? { connectionString: url, max: 4 }
      : {
          host: url.socketDirectory,
          port: 5432,
          database: "postgres",
          user: "postgres",
          max: 1,
          ssl: false,
        }),
    connectionTimeoutMillis: 5000,
    statement_timeout: 15000,
  });
  pool.on("error", () =>
    console.error(
      JSON.stringify({ service: "ai-insights", error: "connection" }),
    ),
  );
  return {
    query: (sql, values) => pool.query(sql, values),
    close: () => pool.end(),
    // Keep the entire transaction on one checked-out connection, including rollback on failure.
    async transaction(fn) {
      const c = await pool.connect();
      try {
        await c.query("begin");
        const value = await fn(c);
        await c.query("commit");
        return value;
      } catch (err) {
        await c.query("rollback");
        throw err;
      } finally {
        c.release();
      }
    },
  };
}
