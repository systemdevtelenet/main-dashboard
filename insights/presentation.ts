import { percentage } from "../app/data/report";
import type { Finding } from "./engine";
import type { Evidence, Reading } from "./metrics";

// Expand technical metric labels into the terms readers see in the narrative.
const names: Record<string, string> = {
  low_repeat:
    "The share of evaluated agents with two or more QA scores below 90%",
  qa: "Average QA score",
  qa_today: "Intraday average QA score",
  coverage: "The share of assigned agents evaluated",
};

// Format calendar dates in UTC so the browser's time zone cannot shift a reporting day.
const date = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

export function period(r: Reading) {
  return date.formatRange(new Date(r.start), new Date(r.end));
}

// Explain what the sample counts before comparing periods with different denominators.
export function sampleUnit(e: Evidence) {
  switch (e.metric.key) {
    case "qa":
    case "qa_today":
      return "evaluations";
    case "low_repeat":
      return "evaluated agents";
    case "coverage":
      return "assigned agents";
    default:
      return "observations";
  }
}

export function metricName(e: Evidence) {
  return names[e.metric.key] ?? e.metric.label;
}

// Describe numeric direction independently of whether that direction is favorable.
export function observationTitle(e: Evidence) {
  const change = e.now.value! - e.base.value!;
  const movement =
    change > 0 ? "increased" : change < 0 ? "decreased" : "held steady";
  const topic =
    e.metric.key === "low_repeat"
      ? "Rate of repeated QA scores below 90%"
      : metricName(e);
  return e.metric.scope + " · " + topic + " " + movement;
}

// Apply current wording to previously published observations without rewriting history.
export function displayFinding(f: Finding): Finding {
  if (f.issue !== "routine-overview") return f;
  return { ...f, type: "AI Observation", title: observationTitle(f.evidence) };
}

// Report absolute differences between rates in percentage points.
export function describeChange(e: Evidence) {
  const { metric: m, now, base } = e;
  const unit = m.unit === "%" ? "%" : " " + m.unit;
  const difference = Number(Math.abs(now.value! - base.value!).toFixed(3));
  const label = metricName(e);
  const counts = (reading: Reading) => {
    if (m.key !== "coverage") return "";
    const count = agentCount(reading);
    return count === undefined ? "" : ` (${count} of ${reading.n})`;
  };
  if (!difference)
    return `${label} held at ${now.value}${unit} in both periods.`;
  const amount =
    m.unit === "%"
      ? `${difference} percentage point${difference === 1 ? "" : "s"}`
      : difference + unit;
  return `${label} ${now.value! > base.value! ? "rose" : "fell"} from ${base.value}${unit}${counts(base)} to ${now.value}${unit}${counts(now)}, a change of ${amount}.`;
}

// Only show a count when exactly one integer produces the stored percentage.
function agentCount(r: Reading) {
  if (r.value === null || !r.n) return;
  const count = Math.round((r.value * r.n) / 100);
  if (
    percentage(count, r.n) === r.value &&
    percentage(count - 1, r.n) !== r.value &&
    percentage(count + 1, r.n) !== r.value
  )
    return count;
}

// Preserve the published impact for alerts and use metric-specific explanations for routine observations.
export function explainFinding(f: Finding) {
  if (f.type !== "AI Observation") return f.impact + ".";
  const context = f.related[0];
  const note = context ? describeChange(context) + " " : "";
  // Show agent counts only when both periods can be reconstructed unambiguously.
  if (f.evidence.metric.key === "low_repeat") {
    const { base, now } = f.evidence;
    const before = agentCount(base),
      after = agentCount(now);
    const counts =
      before !== undefined && after !== undefined
        ? `That represents ${after} of ${now.n} evaluated agents in the latest period, compared with ${before} of ${base.n} previously. `
        : "Each agent counts once, even if they scored below 90% several times. ";
    return (
      counts +
      (note || "The overall average can hide repeated low scores.").trim()
    );
  }
  if (f.evidence.metric.key === "coverage")
    return (
      note +
      "Only evaluated agents contribute to the QA results. A change in who was evaluated can affect the average."
    );
  if (["qa", "qa_today"].includes(f.evidence.metric.key))
    return (
      note +
      "Each evaluation counts toward the average, so agents with more evaluations have more influence on it."
    );
  return (
    note +
    "The result stayed within the alert threshold. Check the next reporting period to see whether the pattern continues."
  );
}
