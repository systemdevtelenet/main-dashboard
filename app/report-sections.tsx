import TrafficCharts from "./graphs/traffic-charts";
import TrainingTrendsChart from "./graphs/training-trends-chart";
import BreakdownChart from "./graphs/breakdown-chart";
import OnboardOffboardChart from "./graphs/onboard-offboard-chart";
import { type Report } from "./data/report";

const colors: Record<string, string> = {
  RESIGNED: "#16b3d2",
  AWOL: "#ffad1f",
  TERMINATED: "#ef315b",
  Present: "#2860ed",
  Late: "#f3a000",
  Undertime: "#8e54ed",
  Absent: "#fa444d",
  "Vacation leave": "#13b6a6",
  "Sick leave": "#08b1c6",
  "Rest day": "#96a5bb",
};
// Use the same status color in the donut and its count table.
function colored(rows: Report["attendance"]) {
  return rows.map((row, i) => ({
    ...row,
    color: colors[row.name] ?? `hsl(${i * 137} 55% 50%)`,
  }));
}
export default function ReportSections({ report }: { report: Report }) {
  return (
    <>
      {/* Pair hiring and departure trends with the reasons for company exits. */}
      <section className="mt-5 grid grid-cols-[minmax(0,1.42fr)_minmax(0,1fr)] gap-[18px] max-[920px]:grid-cols-1">
        <OnboardOffboardChart report={report} />
        <BreakdownChart
          title="Company Exit Reasons"
          subtitle={report.range}
          unit="Total exits"
          rows={colored(report.reasons)}
        />
      </section>
      {/* Traffic views share the report but have independent legends. */}
      <TrafficCharts report={report} />
      {/* Show training attrition beside the attendance breakdown for the same period. */}
      <section
        className="mt-5 grid grid-cols-2 gap-[18px] max-[920px]:grid-cols-1"
        aria-label="Training and attendance reports"
      >
        <TrainingTrendsChart report={report} />
        <BreakdownChart
          title="Attendance Breakdown"
          subtitle={report.range + " · Recorded employee-days"}
          unit="employee-days"
          rows={colored(report.attendance)}
        />
      </section>
    </>
  );
}
