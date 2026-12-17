"use client";

import { ChartPie } from "lucide-react";

import { Plot } from "./plot";
import type { Report } from "../data/report";

export default function TrainingTrends({ report }: { report: Report }) {
  const interval = report.period;
  // The report supplies one rate per dated cohort bucket.
  const data = report.training.trend;
  return (
    <article className="panel flex flex-col p-3 max-sm:p-2.5">
      {/* Identify the cohort window used for the attrition series. */}
      <div className="mb-1 flex items-start justify-between gap-[10px] max-[1100px]:flex-col max-[1100px]:gap-1">
        <div className="mb-0 flex items-start gap-[6px]">
          <ChartPie
            size={15}
            className="mt-px shrink-0 fill-[#2b5ed3] text-white"
            aria-hidden="true"
          />
          <div>
            <h2 className="min-w-0 text-base font-semibold [overflow-wrap:break-word]">
              Combined Training Trends
            </h2>
            <p className="mt-px text-xs text-[#718096]">
              Attrition · Dated cohorts in {report.range}
            </p>
          </div>
        </div>
      </div>
      {/* Remount the plot when the interval changes to reset the selected bucket. */}
      <Plot
        key={interval}
        dailyMonth={interval === "Monthly" ? report.month : undefined}
        area
        title={interval + " training attrition"}
        labels={data.map((d) => d.label)}
        series={[
          {
            name: "Attrition",
            values: data.map((d) => d.rate),
            color: "#d5a52f",
          },
        ]}
        percent
        empty="No dated training cohorts in this period"
      />
    </article>
  );
}
