import { currentExecutive } from "../../../auth/access";
import { serverDatabase } from "../../../data/client";

// Only invalidation signals cross the stream. Each report read rechecks access.
export async function GET(request: Request) {
  if (!(await currentExecutive())) return new Response(null, { status: 401 });
  const db = serverDatabase();
  const channel = db.channel("dashboard-" + crypto.randomUUID());
  const privateSignals = db.channel("ctnp-dashboard-refresh", {
    config: { private: true },
  });
  let stop: (cancelled?: boolean) => void;
  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      const send = (message: string) => {
        if (!closed)
          controller.enqueue(new TextEncoder().encode(message + "\n\n"));
      };
      // Heartbeats keep the connection active. Periodic renewal takes the next request through authorization.
      const heartbeat = setInterval(() => send(": heartbeat"), 15000);
      const renewal = setTimeout(() => stop(), 240000);
      const abort = () => stop();
      // Disconnect, cancellation and timeout can race, so release subscriptions only once.
      stop = (cancelled = false) => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        clearTimeout(renewal);
        request.signal.removeEventListener("abort", abort);
        void db.removeAllChannels().finally(() => db.realtime.disconnect());
        if (!cancelled) controller.close();
      };
      request.signal.addEventListener("abort", abort, { once: true });
      // Convert source changes into a generic refresh event without forwarding the changed row.
      for (const table of [
        "employees",
        "statuses",
        "roles",
        "accounts",
        "employee_assignments",
        "evaluations",
      ]) {
        channel.on(
          "postgres_changes",
          {
            event: "*",
            schema: table === "evaluations" ? "qa_system" : "public",
            table,
          },
          () => send("data: refresh"),
        );
      }
      channel.subscribe();
      // Optional statement triggers in database/dashboard-refresh.sql.
      privateSignals
        .on("broadcast", { event: "refresh" }, () => send("data: refresh"))
        .subscribe();
      send("retry: 3000");
    },
    cancel() {
      stop(true);
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "private, no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
