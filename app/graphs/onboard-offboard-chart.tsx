import { ChartNoAxesCombined } from "lucide-react";
import type { Report } from "../data/report";
import { Plot, useVisibleSeries } from "./plot";

export default function OnboardOffboardChart({ report }: { report: Report }) {
  const { movement, missingHires } = report;
  // Both series use the same time buckets so filtering a series preserves the date axis.
  const { legend, visible } = useVisibleSeries([
    {
      name: "Offboarding",
      values: movement.map((m) => m.exits),
      color: "#e94b4e",
    },
    {
      name: "Onboarding",
      values: movement.map((m) => m.hires),
      color: "#239454",
    },
  ]);
  return (
    <article className="panel flex flex-col p-3 max-sm:p-2.5">
      {/* The subtitle explains why the hire count can differ from the roster. */}
      <div className="mb-1 flex flex-wrap items-start gap-1.5">
        <ChartNoAxesCombined
          size={17}
          className="mt-1 shrink-0 text-blue-600"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1 basis-60">
          <h2 className="text-base font-semibold">
            Onboard &amp; Offboard Trend
          </h2>
          <p className="mt-px text-xs text-[#718096]">
            {report.range}
            {missingHires > 0 &&
              ` · Hiring totals exclude ${missingHires} records without hire dates`}
          </p>
        </div>
        {legend}
      </div>
      {/* Daily labels need a month to reconstruct full dates for the tooltip. */}
      <Plot
        title={report.period + " hires and company exits"}
        dailyMonth={report.period === "Monthly" ? report.month : undefined}
        labels={movement.map((m) => m.label)}
        series={visible}
      />
    </article>
  );
}
