"use client";

import { logout } from "./auth/actions";
import Image from "next/image";
import { useState } from "react";
import {
  Download,
  LogOut,
  CalendarDays,
  ChartPie,
  ChevronDown,
  FileChartColumn,
  UserRound,
  UsersRound,
  ContactRound,
} from "lucide-react";
import { Plot } from "./graphs/plot";
import AccountQaChart from "./graphs/account-qa-chart";
import ReportSections from "./report-sections";
import AccountHealth from "./account-health";
import {
  monthLabel,
  percent,
  shiftMonth,
  type Period,
  periods,
  isAnnual,
  yearOptions,
} from "./data/report";
import { useReport } from "./data/use-report";
import LiveInsights, { useBriefing } from "./live-insights";
import AiDiscussion from "./ai-discussion";

function AccountAvatar({ sources }: { sources: string[] }) {
  const [index, setIndex] = useState(0);
  const src = sources[index];
  return (
    <span className="grid size-[35px] shrink-0 place-items-center overflow-hidden rounded-full border-2 border-[#75bc67] bg-[#e6f0e9] text-[#446b53] max-[720px]:size-[30px]">
      {src ? (
        <Image
          key={src}
          src={src}
          alt=""
          width={35}
          height={35}
          unoptimized
          referrerPolicy="no-referrer"
          className="size-full object-cover"
          onError={() => setIndex(index + 1)}
        />
      ) : (
        <UserRound size={20} />
      )}
    </span>
  );
}

export default function DashboardClient({
  today,
  user,
}: {
  today: string;
  user: { name: string; position: string; avatars: string[] };
}) {
  // Keep separate month and year anchors so switching intervals preserves the last monthly selection.
  const [period, setPeriod] = useState<Period>("Monthly");
  const [selectedMonth, setMonth] = useState("");
  const [yearAnchor, setYearAnchor] = useState("");
  const annual = isAnnual(period);
  const month = annual ? yearAnchor : selectedMonth;
  const [discussionOpen, setDiscussionOpen] = useState(false);
  // Insights use their own reporting windows. Only the report depends on the dashboard filters.
  const feed = useBriefing();
  const { report, failed, updated, refresh } = useReport(month, period);
  const current = (report?.today ?? today).slice(0, 7);
  const range = report?.range ?? monthLabel(month || current);
  // Roster totals describe the cutoff date, while scores and exits cover the selected range.
  const snapshot = report
    ? (report.estimated ? "Estimate as of " : "As of ") + report.end
    : "";
  const summary = report
    ? [
        {
          label: "Total Employees",
          value: report.total.toLocaleString("en-US"),
          note: snapshot,
          icon: UsersRound,
        },
        {
          label: "Active Employees",
          value: report.active.toLocaleString("en-US"),
          note: snapshot,
          icon: ContactRound,
        },
        {
          label: "Total Trainees",
          value: report.trainees.toLocaleString("en-US"),
          note: snapshot,
          icon: UsersRound,
        },
        {
          label: "Average QA Score",
          value: percent(report.qa),
          note:
            report.scored +
            (report.scored === 1
              ? " scored evaluation"
              : " scored evaluations"),
          icon: FileChartColumn,
        },
        {
          label: "Attrition Rate",
          value: percent(report.attrition),
          note:
            (report.estimated ? "Estimated rate · " : "") +
            report.exitCount +
            (report.exitCount === 1 ? " company exit" : " company exits"),
          icon: UsersRound,
        },
      ]
    : [];
  // Build the download from the same snapshot as the visible cards and account table.
  function exportReport() {
    if (!report || failed) return;
    const records = [
      ["Metric", "Value", "Period", "Basis"],
      ...summary.map((s, i) => [
        s.label,
        s.value,
        i < 3 ? snapshot : range,
        report.estimated && i !== 3 ? "Estimate" : "Recorded",
      ]),
      [],
      [
        "Account",
        "QA",
        "Attendance",
        "Attrition",
        "Okay",
        "Shaky",
        "Exit statuses",
        "Health",
        "Period",
        "Attrition basis",
      ],
      ...report.accounts.map((a) => [
        a.name,
        percent(a.qa),
        percent(a.attendance),
        percent(a.attrition),
        ...a.traffic,
        a.health,
        range,
        report.estimated ? "Estimated roster" : "Recorded roster",
      ]),
    ];
    // Escape embedded quotes and guard cells that spreadsheet readers may interpret as formulas.
    const csv = records
      .map((row) =>
        row
          .map((cell) => {
            const text = String(cell).replaceAll('"', '""');
            return '"' + (/^[=+@\-\t\r]/.test(text) ? "'" : "") + text + '"';
          })
          .join(","),
      )
      .join("\r\n");
    const url = URL.createObjectURL(
      new Blob([csv], { type: "text/csv;charset=utf-8;" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `organization-${report.period}-${report.start}-${report.end}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }
  return (
    <div className="min-h-screen">
      {/* Global navigation and the signed-in executive's account menu. */}
      <header className="flex h-[72px] items-center justify-between gap-6 bg-kpi px-7 font-[Arial,Helvetica,sans-serif] text-white max-[1000px]:h-[61px] max-[1000px]:px-[18px] max-[720px]:gap-3">
        <a
          href="#"
          className="flex shrink-0 items-center gap-[13px] text-inherit focus-visible:outline-white no-underline max-[720px]:gap-[9px]"
          aria-label="Telenet Central Admin"
        >
          <Image
            src="/logo.png"
            alt="Telenet"
            width={300}
            height={138}
            unoptimized
            priority
            className="block h-auto w-[94px] shrink-0 max-[720px]:w-[78px]"
          />
          <span className="ml-1 h-10 w-px bg-white/50 max-[720px]:h-[30px]" />
          <span className="text-xs text-white max-[720px]:text-[10px]">
            Central Admin
          </span>
        </a>
        {/* Close the account menu on focus loss. Escape also restores focus to its trigger. */}
        <details
          className="group relative min-w-0"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget))
              event.currentTarget.open = false;
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.currentTarget.open = false;
              event.currentTarget.querySelector("summary")?.focus();
            }
          }}
        >
          <summary className="flex cursor-pointer list-none items-center gap-[9px] focus-visible:outline-white max-[720px]:gap-[6px] [&::-webkit-details-marker]:hidden">
            <AccountAvatar key={JSON.stringify(user.avatars)} sources={user.avatars} />
            <span className="min-w-0">
              <strong className="block truncate text-xs max-[720px]:text-[10px]">
                {user.name}
              </strong>
              <small className="mt-px block truncate text-[9px] text-white/90 max-[720px]:text-[8px]">
                {user.position}
              </small>
            </span>
            <ChevronDown
              size={13}
              className="ml-[10px] shrink-0 text-white group-open:rotate-180 max-[720px]:hidden"
            />
          </summary>
          <form
            action={logout}
            className="absolute top-full right-0 z-20 mt-2 w-40 rounded-xl border border-slate-200 bg-white p-1 shadow-lg"
          >
            <button
              type="submit"
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-slate-100"
            >
              <LogOut size={16} /> Sign out
            </button>
          </form>
        </details>
      </header>
      <main className="w-full px-[26px] py-7 max-[1000px]:px-[18px]">
        {/* Report controls and the summary they affect. */}
        <section aria-labelledby="summary-title">
          <div className="grid items-center gap-x-4 gap-y-3 mb-4 min-[800px]:grid-cols-[1fr_392px]">
            <div>
              <h1 className="text-[29px] font-bold tracking-[-0.04em] max-sm:text-2xl">
                Organization Overview
              </h1>
              <p className="mt-0.5 text-sm text-slate-500">
                Monitor workforce and operational performance.
              </p>
            </div>
            {/* The date selector switches between months and years. Export follows the selected interval. */}
            <div className="grid grid-cols-[minmax(178px,1fr)_1fr] gap-2 min-[440px]:gap-3 min-[800px]:self-end">
              <label className="control">
                <CalendarDays size={16} />
                <select
                  className="w-full min-w-0 text-center"
                  aria-label="Report date range"
                  value={month}
                  onChange={(e) =>
                    annual
                      ? setYearAnchor(e.target.value)
                      : setMonth(e.target.value)
                  }
                >
                  {Array.from({ length: annual ? yearOptions : 12 }, (_, i) => {
                    const value = annual
                      ? Number(current.slice(0, 4)) - i + "-12"
                      : shiftMonth(current, -i);
                    return (
                      <option key={value} value={i ? value : ""}>
                        {annual ? value.slice(0, 4) : monthLabel(value)}
                      </option>
                    );
                  })}
                </select>
                <ChevronDown size={15} />
              </label>
              <button
                className="control primary disabled:opacity-50"
                disabled={!report || failed}
                onClick={exportReport}
              >
                <Download size={16} />{" "}
                <span>
                  Export<span className="max-[350px]:sr-only"> Report</span>
                </span>
              </button>
            </div>
            <h2
              id="summary-title"
              className="text-base font-medium tracking-normal text-[#111] font-[Arial,Helvetica,sans-serif] max-[800px]:order-last max-[720px]:text-[15px]"
            >
              Performance summary
              <span className="ml-3 inline-block text-xs text-slate-500">
                {report && `${range} · Updated ${updated} PHT`}
              </span>
            </h2>
            {/* Switching into an annual view anchors past years in December and the current year in the latest month. */}
            <div
              className="grid h-10 grid-cols-4 rounded-[9px] border border-[#dbe2ed] bg-white p-1 shadow-[0_1px_3px_#18274a09]"
              role="group"
              aria-label="Dashboard reporting interval"
            >
              {periods.map((p) => (
                <button
                  key={p}
                  aria-pressed={period === p}
                  className="rounded-md text-[13px] font-medium text-slate-600 hover:bg-slate-50 aria-pressed:bg-[#eaf0ff] aria-pressed:font-semibold aria-pressed:text-[#245ada] max-sm:text-xs"
                  onClick={() => {
                    if (!annual && isAnnual(p)) {
                      const year = (selectedMonth || current).slice(0, 4);
                      setYearAnchor(
                        year === current.slice(0, 4) ? "" : year + "-12",
                      );
                    }
                    setPeriod(p);
                  }}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
          {/* A refresh can fail while a previous report is still available. */}
          {failed && (
            <div
              className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
              role="alert"
            >
              {report
                ? "Update failed. Showing the last successful report."
                : "Unable to load this report."}{" "}
              <button onClick={refresh} className="underline">
                Retry
              </button>
            </div>
          )}
          {!failed && !report && (
            <p
              className="panel p-6 text-center text-sm text-slate-500"
              role="status"
            >
              Loading dashboard…
            </p>
          )}
          {/* Each card includes its measurement basis so estimates remain visible. */}
          {report && (
            <div className="grid grid-cols-5 font-[Arial,Helvetica,sans-serif] gap-[7px] max-[720px]:grid-cols-2 max-[720px]:gap-2">
              {summary.map((item) => {
                const Icon = item.icon;
                return (
                  <article
                    className="relative min-h-[72px] overflow-hidden rounded-[10px] bg-kpi px-[10px] pt-3 pb-[7px] text-white min-[1400px]:min-h-[90px] min-[1400px]:p-[15px] max-[720px]:min-h-20 max-[720px]:p-3 max-[720px]:last:col-span-2"
                    key={item.label}
                  >
                    <div className="relative z-[1]">
                      <h3 className="mb-[2px] text-[10px] font-normal min-[1400px]:text-xs max-[720px]:text-[11px]">
                        {item.label}
                      </h3>
                      <strong className="block text-[23px] leading-none font-semibold tracking-[-.5px] text-[#b2f0e9] min-[1400px]:text-[28px] max-[1000px]:text-xl max-[720px]:text-[25px]">
                        {item.value}
                      </strong>
                      <p className="mt-1 text-[10px] text-blue-100">
                        {item.note}
                      </p>
                    </div>
                    <Icon
                      className="absolute -right-[2px] -bottom-[10px] size-[68px] text-[#8ab0c8] opacity-65 min-[1400px]:size-[85px] max-[1000px]:w-[58px] max-[720px]:size-[75px]"
                      strokeWidth={2.7}
                    />
                  </article>
                );
              })}
            </div>
          )}
        </section>
        {/* The briefing can load before the report. Discussion needs the report to answer questions. */}
        <div className="insight-frame">
          <LiveInsights
            feed={feed}
            discussionOpen={discussionOpen}
            onDiscuss={
              report ? () => setDiscussionOpen((open) => !open) : undefined
            }
          />
        </div>
        {report && (
          <>
            {/* Reset the conversation when the reporting period changes. */}
            <AiDiscussion
              report={report}
              key={report.month + period}
              open={discussionOpen}
              onClose={() => setDiscussionOpen(false)}
            />
            {/* Account findings add context without changing the traffic light classification. */}
            <AccountHealth report={report} findings={feed.data?.active ?? []} />
            <details className="mt-3 text-xs leading-5 text-slate-500">
              <summary className="cursor-pointer font-medium">
                How these metrics are calculated
              </summary>
              <p>
                Week 1 covers days 1–7, Week 2 covers 8–14, Week 3 covers 15–21
                and Week 4 covers day 22 through month-end. Roster counts are as
                of {report.end}. Historical estimates include employees without
                hire dates and use current status where no dated changes are
                available. Trainees are counted once from their start, batch
                start or enrollment date until archival. QA averages scored
                evaluations for {range}. Attendance counts present, late and
                undertime days out of those days plus absences, by assignment on
                the recorded day.
              </p>
              <p>
                Attrition is exits during the selected range divided by active
                headcount at the cutoff plus those exits. Account exits include
                account and line-of-business departures. Health reflects the
                selected period’s saved check-ins. Any exit is Critical,
                otherwise any Shaky is At Risk, otherwise Okay is Healthy. A
                dash means no data.
              </p>
              <p>
                Training attrition counts EOC and AWOL losses divided by average
                cohort size before and after losses. Only dated enrollments with
                a known status are included. All dates use Manila time.
              </p>
            </details>
            {/* Compare the organization trend with individually selectable account series. */}
            <section
              className="mt-[23px] grid grid-cols-2 gap-[18px] max-[720px]:mt-4 max-[720px]:grid-cols-1 max-[720px]:gap-[18px]"
              aria-label="QA performance"
            >
              <article className="panel flex flex-col p-3 max-sm:p-2.5">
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
                      Average QA Score · {range}
                    </p>
                  </div>
                </div>
                <Plot
                  title={period + " QA performance"}
                  connectGaps
                  dailyMonth={period === "Monthly" ? report.month : undefined}
                  labels={report.qaChart.labels}
                  series={[
                    {
                      name: "QA",
                      values: report.qaChart.values,
                      color: "#45c8b6",
                    },
                  ]}
                  percent
                  area
                  empty="No records for this period"
                  paddingBelowMin={5}
                />
              </article>
              <AccountQaChart key={report.month + period} report={report} />
            </section>
            {/* Movement, attendance, traffic lights and training share the same report. */}
            <ReportSections report={report} />
          </>
        )}
        <footer className="mt-5 text-right text-[10px] text-[#888] max-[720px]:text-[9px]">
          Central Admin · View-only access
        </footer>
      </main>
    </div>
  );
}
