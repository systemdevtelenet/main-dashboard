import {
  ArrowDown,
  ArrowUp,
  ChevronsUpDown,
  ChevronDown,
  ListFilter,
} from "lucide-react";
import type { Finding } from "../insights/engine";
import { FindingDetails } from "./live-insights";
import { Fragment, useState } from "react";

import { percent, type Report } from "./data/report";
// Column keys also select the comparison used when sorting the table.
const columns = [
  ["name", "Account"],
  ["qa", "QA Score"],
  ["attendance", "Attendance"],
  ["attrition", "Attrition"],
  ["traffic", "Traffic Lights"],
  ["health", "Health"],
] as const;
type Column = (typeof columns)[number][0];
const statuses = ["Healthy", "At Risk", "Critical", "No check-ins"];

export default function AccountHealth({
  report,
  findings,
}: {
  report: Report;
  findings: Finding[];
}) {
  const accounts = report.accounts;
  const [filter, setFilter] = useState("All statuses");
  const [sort, setSort] = useState<{ key: Column; ascending: boolean }>();
  // Filter first so sorting only mutates the local list of visible rows.
  const rows = accounts.filter(
    (row) => filter === "All statuses" || row.health === filter,
  );
  if (sort) {
    const { key, ascending } = sort;
    // Health follows the status list. Traffic compares the share of Okay check-ins.
    rows.sort((a, b) => {
      const difference =
        key === "name"
          ? a.name.localeCompare(b.name)
          : key === "health"
            ? statuses.indexOf(a.health) - statuses.indexOf(b.health)
            : key === "traffic"
              ? (a.checks ? a.traffic[0] / a.checks : -1) -
                (b.checks ? b.traffic[0] / b.checks : -1)
              : (a[key] ?? -1) - (b[key] ?? -1);
      return ascending ? difference : -difference;
    });
  }

  return (
    <section
      className="panel mt-5 overflow-hidden"
      aria-labelledby="account-health-title"
    >
      {/* Report range, estimate indicator and health filter. */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-4 max-sm:px-4">
        <div>
          <h2 id="account-health-title">Account Health Metrics</h2>
          <p className="text-xs text-slate-500">
            {report.range} · Rates and check-ins
            {report.estimated && " · Estimated attrition"}
          </p>
        </div>
        <label className="control compact">
          <ListFilter size={15} />
          <select
            aria-label="Filter by health"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option>All statuses</option>
            {statuses.map((status) => (
              <option key={status}>{status}</option>
            ))}
          </select>
          <ChevronDown size={14} />
        </label>
      </div>
      {/* Keep the wide table scrollable without widening the dashboard. */}
      <div className="overflow-x-auto">
        <table
          className="account-table min-w-[840px] table-fixed"
          aria-labelledby="account-health-title"
        >
          {/* Each header exposes its sort state to keyboard and screen reader users. */}
          <thead>
            <tr>
              {columns.map(([key, title]) => {
                const active = sort?.key === key;
                const Icon = !active
                  ? ChevronsUpDown
                  : sort.ascending
                    ? ArrowUp
                    : ArrowDown;
                return (
                  <th
                    key={key}
                    scope="col"
                    className={key === "traffic" ? "w-[26%]" : undefined}
                    aria-sort={
                      !active
                        ? undefined
                        : sort.ascending
                          ? "ascending"
                          : "descending"
                    }
                  >
                    <button
                      className="flex items-center gap-1.5 hover:text-blue-700"
                      onClick={() =>
                        setSort({ key, ascending: !active || !sort.ascending })
                      }
                    >
                      {title}
                      <Icon
                        size={14}
                        className={active ? "text-blue-600" : "text-slate-400"}
                      />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {!rows.length && (
              <tr>
                <td colSpan={6} className="text-center">
                  No matching accounts
                </td>
              </tr>
            )}
            {rows.map(
              ({
                name,
                qa,
                attendance,
                attrition,
                traffic,
                health,
                checks,
              }) => {
                // Only attach findings whose primary evidence belongs to this account.
                const relevant = findings.filter(
                  (f) => f.evidence.metric.scope === name,
                );
                return (
                  <Fragment key={name}>
                    <tr>
                      <th scope="row">{name}</th>
                      <td>{percent(qa)}</td>
                      <td>{percent(attendance)}</td>
                      <td>{percent(attrition)}</td>
                      {/* A missing check-in history has no percentage to plot. */}
                      <td>
                        {!checks ? (
                          "—"
                        ) : (
                          <div className="flex items-center gap-3">
                            <div
                              className="flex h-2 flex-1 overflow-hidden rounded-full"
                              role="img"
                              aria-label={`${traffic[0]} okay, ${traffic[1]} shaky, ${traffic[2]} exit statuses`}
                            >
                              {traffic.map((count, i) => (
                                <span
                                  key={i}
                                  style={{
                                    width: (count * 100) / checks + "%",
                                  }}
                                  className={
                                    ["bg-okay", "bg-shaky", "bg-exit"][i]
                                  }
                                />
                              ))}
                            </div>
                            <span className="text-xs">
                              {Math.round((traffic[0] * 100) / checks)}% Okay
                            </span>
                          </div>
                        )}
                      </td>
                      <td>
                        <span
                          className={`badge status ${!checks ? "bg-slate-100 text-slate-500" : health === "Healthy" ? "healthy" : health === "Critical" ? "critical" : "risk"}`}
                        >
                          {health}
                        </span>
                      </td>
                    </tr>
                    {/* Keep the expandable evidence adjacent to its account after sorting. */}
                    {!!relevant.length && (
                      <tr>
                        <td
                          colSpan={6}
                          style={{ whiteSpace: "normal", textAlign: "left" }}
                        >
                          <details>
                            <summary className="cursor-pointer text-xs font-medium text-indigo-700">
                              {name} · AI Insights ({relevant.length}) ·
                              Independent reporting periods
                            </summary>
                            <p className="mt-2 text-xs">
                              Dashboard health follows the selected range.{" "}
                              {traffic[2]} exit statuses, {traffic[1]} Shaky and{" "}
                              {traffic[0]} Okay. Exit statuses take precedence
                              over Shaky. AI findings do not change this rating.
                            </p>
                            {relevant.map((f) => (
                              <div key={f.id} className="mt-3">
                                <strong>{f.title}</strong>
                                <FindingDetails item={f} />
                              </div>
                            ))}
                          </details>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              },
            )}
          </tbody>
        </table>
      </div>
      {/* The legend follows the segment order used by every traffic bar. */}
      <div
        className="flex justify-center gap-5 py-4 text-xs text-slate-600"
        aria-label="Traffic light legend"
      >
        <span>
          <i className="bg-okay" />
          Okay
        </span>
        <span>
          <i className="bg-shaky" />
          Shaky
        </span>
        <span>
          <i className="bg-exit" />
          Exit Statuses
        </span>
      </div>
    </section>
  );
}
