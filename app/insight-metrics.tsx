import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import type { Finding } from "../insights/engine";
import { agentCount, sampleUnit } from "../insights/presentation";
import type { Evidence } from "../insights/metrics";

function MetricComparison({ item }: { item: Evidence }) {
  const { metric, now, base } = item;
  const current = now.value!,
    previous = base.value!;
  // Round the difference before selecting the direction indicator so floating-point noise stays neutral.
  const delta = Number((current - previous).toFixed(3));
  const percent = metric.unit === "%";
  const suffix = percent ? "%" : " " + metric.unit;
  // Percentages use a common scale. Counts share the larger of the two values as their maximum.
  const max = percent ? 100 : Math.max(current, previous, 1);
  // Arrow direction follows the numbers, while color follows whether a higher value is desirable.
  const improved = metric.direction === "higher" ? delta > 0 : delta < 0;
  const tone =
    !delta || metric.direction === "neutral"
      ? "bg-slate-100 text-slate-600"
      : improved
        ? "bg-emerald-50 text-emerald-800"
        : "bg-rose-50 text-rose-700";
  const Arrow = delta > 0 ? ArrowUpRight : ArrowDownRight;
  const label =
    metric.key === "qa"
      ? "Average QA score"
      : metric.key === "low_repeat"
        ? "Agents with repeated QA scores below 90%"
        : metric.label;

  return (
    <section className="metric-comparison">
      {/* Pair the metric name with its change in percentage points or native units. */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold leading-snug text-slate-800">{label}</h4>
        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${tone}`}
        >
          {delta ? (
            <>
              <Arrow size={14} strokeWidth={2.4} aria-hidden="true" />
              <span className="sr-only">{delta > 0 ? "Up" : "Down"} by </span>
              {Math.abs(delta)}
              {percent ? (
                <abbr title="percentage points" className="no-underline">
                  pp
                </abbr>
              ) : (
                metric.unit
              )}
            </>
          ) : (
            "Unchanged"
          )}
        </span>
      </div>
      {/* Both bars share one scale. The text gives the exact values even when their widths look identical. */}
      <dl className="metric-bars">
        {[current, previous].map((value, i) => (
          <div key={i} className="contents">
            <dt className="text-sm text-slate-600">
              {i ? "Previous" : "Current"}
            </dt>
            <dd className="contents">
              <span
                aria-hidden="true"
                className="h-1.5 overflow-hidden rounded-full bg-slate-200/70"
              >
                <span
                  className={
                    i
                      ? "block h-full rounded-full bg-slate-300"
                      : "metric-fill block h-full rounded-full"
                  }
                  style={{ width: (value / max) * 100 + "%" }}
                />
              </span>
              <span
                className={
                  i
                    ? "text-right text-sm font-medium text-slate-600"
                    : "text-right text-xl font-semibold leading-none tracking-tight text-slate-950"
                }
              >
                {value}
                {suffix}
              </span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function chartContext(lead: Finding) {
  const primary = lead.evidence;
  // A second comparison must use the same scope, dates and time cutoff as the lead.
  return lead.related.find(
    (e) =>
      e.metric.scope === primary.metric.scope &&
      e.now.start === primary.now.start &&
      e.now.end === primary.now.end &&
      e.base.start === primary.base.start &&
      e.base.end === primary.base.end &&
      e.now.through === primary.now.through,
  );
}

export default function InsightMetrics({ lead }: { lead: Finding }) {
  const primary = lead.evidence;
  const context = chartContext(lead);
  const readings = [primary.now, primary.base];
  const counts =
    primary.metric.key === "coverage" ? readings.map(agentCount) : undefined;
  const evaluated = counts?.every((n) => n !== undefined) ? counts : undefined;
  return (
    <aside
      aria-label="Key metrics"
      className="insight-metrics rounded-xl p-4 text-sm tabular-nums sm:p-5"
    >
      <h3 className="sr-only">Key metrics</h3>
      <MetricComparison item={primary} />
      {/* Fall back to sample sizes when no related comparison matches both periods. */}
      {context ? (
        <MetricComparison item={context} />
      ) : (
        <section className="metric-comparison">
          <h4 className="mb-2 font-semibold text-slate-800">
            {evaluated ? "Agents evaluated" : "Sample size"}
          </h4>
          <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-3 text-sm">
            {readings.map((reading, i) => (
              <div key={i}>
                <dt>{i ? "Previous" : "Current"}</dt>
                <dd className="mt-1">
                  <strong className="mr-1 text-lg font-semibold text-slate-900">
                    {(evaluated?.[i] ?? reading.n).toLocaleString("en-US")}
                  </strong>
                  {!evaluated && sampleUnit(primary)}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </aside>
  );
}
