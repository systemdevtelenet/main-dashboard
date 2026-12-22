"use client";

import { useEffect, useRef, useState } from "react";
import type { Period, Report as BaseReport } from "./report";
type Report = BaseReport & {
  discussion: { snapshot: string; signature: string };
};

export function useReport(month: string, period: Period) {
  const [snapshot, setSnapshot] = useState<{ report: Report; at: string }>();
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useRef(() => {});
  // Each filter combination owns its fetches, event stream and fallback timer.
  useEffect(() => {
    let disposed = false,
      working = false,
      queued = false;
    let controller: AbortController | undefined;
    let debounce: ReturnType<typeof setTimeout>;
    async function load() {
      if (disposed || document.hidden) return;
      // Collapse refreshes received during an active request into a single follow-up read.
      if (working) {
        queued = true;
        return;
      }
      working = true;
      controller = new AbortController();
      const timeout = setTimeout(() => controller?.abort(), 30000);
      try {
        const response = await fetch(
          "/api/dashboard?" + new URLSearchParams({ month, period }),
          { cache: "no-store", signal: controller.signal },
        );
        if (disposed) return;
        if (response.status === 401 || response.status === 403) {
          window.location.replace("/login");
          return;
        }
        if (!response.ok) throw new Error();
        const report: Report = await response.json();
        // Commit the report and its display timestamp together.
        if (!disposed) {
          setSnapshot({
            report,
            at: new Date().toLocaleTimeString("en-PH", {
              timeZone: "Asia/Manila",
            }),
          });
          setFailed(false);
        }
      } catch {
        if (!disposed) setFailed(true);
      } finally {
        clearTimeout(timeout);
        working = false;
        if (!disposed) {
          setRefreshing(false);
          if (queued) {
            queued = false;
            void load();
          }
        }
      }
    }
    refresh.current = () => {
      setRefreshing(true);
      void load();
    };
    // Coalesce bursts of table changes and keep polling in case the live stream disconnects.
    const events = new EventSource("/api/dashboard/events");
    events.onmessage = () => {
      clearTimeout(debounce);
      debounce = setTimeout(load, 350);
    };
    const timer = setInterval(load, 15000);
    document.addEventListener("visibilitychange", load);
    window.addEventListener("online", load);
    void load();
    // Stop old subscriptions before a new date selection starts loading.
    return () => {
      disposed = true;
      events.close();
      controller?.abort();
      clearTimeout(debounce);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
      window.removeEventListener("online", load);
    };
  }, [month, period]);
  // Keep the last successful snapshot visible only when it matches the selected filters.
  const matches =
    snapshot?.report.period === period &&
    (!month || snapshot.report.month === month);
  return {
    report: matches ? snapshot.report : null,
    updated: matches ? snapshot.at : null,
    failed,
    refreshing,
    refresh: () => refresh.current(),
  };
}
