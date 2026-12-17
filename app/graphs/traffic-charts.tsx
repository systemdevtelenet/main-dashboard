import { useState, type ReactNode } from "react";
import { Activity, ChartNoAxesCombined } from "lucide-react";
import type { Report } from "../data/report";
import { accountColors } from "./account-colors";
import { Plot, useVisibleSeries, type Series } from "./plot";

// Array positions match the three counts in each traffic bucket.
const statuses = [
  { name: "Okay", color: "var(--color-okay)" },
  { name: "Shaky", color: "var(--color-shaky)" },
  { name: "Exit statuses", color: "var(--color-exit)" },
];

export default function TrafficCharts({ report }: { report: Report }) {
  const [status, setStatus] = useState(-1);
  const { trafficTrend } = report;
  // Account order is stable across buckets. Missing counts stay distinct from zero check-ins.
  const accounts = (trafficTrend[0]?.accounts ?? []).map(({ name }, i) => ({
    name,
    color: accountColors[name],
    values: trafficTrend.map((bucket) => {
      const counts = bucket.accounts[i].counts;
      if (!counts) return null;
      return status < 0
        ? counts.reduce((total, count) => total + count, 0)
        : counts[status];
    }),
  }));
  // The organization trend always includes all statuses, regardless of the account filter.
  const totals = statuses.map((item, i) => ({
    ...item,
    values: trafficTrend.map((bucket) => bucket.values[i]),
  }));
  return (
    <section
      className="mt-5 grid grid-cols-2 gap-[18px] max-[720px]:grid-cols-1"
      aria-label="Traffic light reports"
    >
      {/* Total check-ins by status across the reporting period. */}
      <TrafficChart
        title={report.period + " Traffic Light Trends"}
        report={report}
        series={accounts.length ? totals : []}
      />
      {/* The account view can isolate a status or sum all three. */}
      <TrafficChart
        title="Traffic Lights by Account"
        report={report}
        series={accounts}
        byAccount
      >
        {accounts.length > 0 && (
          <select
            aria-label="Traffic status by account"
            className="min-h-8 cursor-pointer rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-600 focus-visible:outline-blue-500"
            value={status}
            onChange={(event) => setStatus(Number(event.target.value))}
          >
            <option value={-1}>All check-ins</option>
            {statuses.map(({ name }, i) => (
              <option key={name} value={i}>
                {name}
              </option>
            ))}
          </select>
        )}
      </TrafficChart>
    </section>
  );
}

function TrafficChart({
  title,
  series,
  report,
  byAccount = false,
  children,
}: {
  title: string;
  series: Series[];
  report: Report;
  byAccount?: boolean;
  children?: ReactNode;
}) {
  const Icon = byAccount ? ChartNoAxesCombined : Activity;
  const { visible, legend } = useVisibleSeries(series);
  return (
    <article className="panel flex flex-col p-3 max-sm:p-2.5">
      {/* Only the account chart supplies a status selector alongside the legend. */}
      <div className="mb-1 flex flex-wrap items-start gap-1.5">
        <Icon size={17} className="mt-1 text-blue-600" />
        <div>
          <h2 className="text-base font-semibold">{title}</h2>
          <p className="mt-px text-xs text-[#718096]">
            Saved check-ins · {report.range}
          </p>
        </div>
        {legend}
        {children}
      </div>
      {/* Both charts share bucket labels and distinguish hidden series from empty data. */}
      <Plot
        title={title}
        series={visible}
        labels={report.trafficTrend.map((bucket) => bucket.label)}
        dailyMonth={report.period === "Monthly" ? report.month : undefined}
        connectGaps
        empty={
          series.length
            ? "Select a series above to show its values"
            : "No check-ins recorded for this period"
        }
      />
    </article>
  );
}
