import { ChartPie } from "lucide-react";
import type { Report } from "../data/report";
import { Plot, useVisibleSeries } from "./plot";

import { accountColors } from "./account-colors";

// Shared reporting benchmark used by the Quality app's aggregate QA tool.
const target = 90;

export default function AccountQaChart({ report }: { report: Report }) {
  const { period, qaChart } = report;
  // Assign colors before filtering so toggling a legend entry preserves the other account colors.
  const series = qaChart.series.map((s) => ({
    ...s,
    color: accountColors[s.name],
  }));
  // Keep the full list to distinguish an empty period from a chart with all accounts hidden.
  const { visible, legend } = useVisibleSeries(series, target);

  return (
    <article className="panel flex flex-col p-3 max-sm:p-2.5">
      {/* Chart heading, reporting range and interactive account legend. */}
      <div className="mb-1 flex flex-wrap items-start gap-1.5">
        <ChartPie
          size={15}
          className="mt-px shrink-0 fill-[#2b5ed3] text-white"
        />
        <div>
          <h2 className="min-w-0 text-base font-semibold [overflow-wrap:break-word]">
            QA Performance Trend
          </h2>
          <p className="mt-px text-xs text-[#718096]">
            Account QA Score · {report.range}
          </p>
        </div>
        {legend}
      </div>
      {/* Monthly buckets represent days. Connecting gaps changes the line, not the underlying scores. */}
      <Plot
        title={period + " QA by account"}
        dailyMonth={period === "Monthly" ? report.month : undefined}
        labels={qaChart.labels}
        series={visible}
        percent
        paddingBelowMin={5}
        target={target}
        connectGaps
        empty={
          series.length
            ? "Select an account above to show its scores"
            : "No records for this period"
        }
      />
    </article>
  );
}
