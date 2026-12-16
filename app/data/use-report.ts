"use client";

import { useEffect, useRef, useState } from "react";
import type { Period, Report } from "./report";

export function useReport(month: string, period: Period) {
  const [snapshot, setSnapshot] = useState<{ report: Report; at: string }>();
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useRef(() => {});
  useEffect(() => {
    let disposed = false,
      working = false,
      queued = false;
    let controller: AbortController | undefined;
    let debounce: ReturnType<typeof setTimeout>;
    async function load() {
      if (disposed || document.hidden) return;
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
    const events = new EventSource("/api/dashboard/events");
    events.onmessage = () => {
      clearTimeout(debounce);
      debounce = setTimeout(load, 350);
    };
    const timer = setInterval(load, 15000);
    document.addEventListener("visibilitychange", load);
    window.addEventListener("online", load);
    void load();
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
