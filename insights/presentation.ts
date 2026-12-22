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
export function agentCount(r: Reading) {
  if (r.value === null || !r.n) return;
  const count = Math.round((r.value * r.n) / 100);
  if (
    percentage(count, r.n) === r.value &&
    percentage(count - 1, r.n) !== r.value &&
    percentage(count + 1, r.n) !== r.value
  )
    return count;
}

// The comparison panel owns the rates. The narrative explains what the
// denominators, score distribution and validated account evidence reveal.
function coverageGap(e: Evidence) {
  const before = agentCount(e.base),
    after = agentCount(e.now);
  if (before === undefined || after === undefined) return;
  const missing = e.now.n - after,
    prior = e.base.n - before;
  return `${missing} of ${e.now.n} assigned agents had no scored evaluation in the latest period, compared with ${prior} of ${e.base.n} previously.`;
}

function qaDistribution(e: Evidence) {
  const { base, now } = e;
  if (base.belowBenchmark == null || now.belowBenchmark == null) return;
  const share = (r: Reading) =>
    `${r.belowBenchmark} of ${r.n} (${percentage(r.belowBenchmark!, r.n)}%)`;
  if (!now.belowBenchmark && !base.belowBenchmark)
    return `All ${now.n} evaluations this period and all ${base.n} evaluations last period scored at least 90%.`;
  return `Scores below 90% accounted for ${share(now)} evaluations, compared with ${share(base)} previously.`;
}

function sampleChange(e: Evidence) {
  const diff = e.now.n - e.base.n;
  if (!diff) return `Both periods included ${e.now.n} ${sampleUnit(e)}.`;
  return `The latest period included ${Math.abs(diff)} ${diff > 0 ? "more" : "fewer"} ${sampleUnit(e)} than the previous one.`;
}

export function explainFinding(f: Finding) {
  const e = f.evidence;
  const { base, now, metric } = e;
  if (metric.key === "coverage") {
    const gap = coverageGap(e);
    if (!gap) return sampleChange(e);
    const peer = f.contributors?.find(
      (p) =>
        p.metric.key === "coverage" &&
        p.now.end === now.end &&
        p.base.end === base.end,
    );
    const before = peer && agentCount(peer.base),
      after = peer && agentCount(peer.now);
    if (peer && before !== undefined && after !== undefined) {
      return (
        gap +
        ` At ${peer.metric.scope}, the number without a score went from ${peer.base.n - before} to ${peer.now.n - after}.`
      );
    }
    const previous = agentCount(base)!,
      evaluated = agentCount(now)!;
    const needed = Math.ceil((previous * now.n) / base.n) - evaluated;
    return needed > 0
      ? gap +
          ` Matching the previous coverage rate would have required evaluating ${needed} more ${needed === 1 ? "agent" : "agents"}.`
      : gap;
  }
  if (["qa", "qa_today"].includes(metric.key)) {
    const distribution = qaDistribution(e);
    const context = f.related.find((r) => r.metric.key === "coverage");
    const gap = context && coverageGap(context);
    // Older briefings have no score distribution. When the second chart
    // shows coverage, keep both evaluation sample sizes in the explanation.
    const sample =
      context && now.n !== base.n
        ? `The average is based on ${now.n} evaluations this period and ${base.n} evaluations last period.`
        : sampleChange(e);
    return [distribution ?? sample, gap].filter(Boolean).join(" ");
  }
  if (metric.key === "low_repeat") {
    const before = agentCount(base),
      after = agentCount(now);
    if (before !== undefined && after !== undefined)
      return `${after} of ${now.n} evaluated agents scored below 90% at least twice, compared with ${before} of ${base.n} previously.`;
    return "Each agent counts once, even with several scores below 90%.";
  }
  return f.type === "AI Observation" ? sampleChange(e) : f.impact + ".";
}

export function nextStep(f: Finding) {
  const { metric, now, base } = f.evidence;
  if (metric.key === "coverage" && now.value! < base.value!) {
    const scope = f.contributors?.find(
      (p) => p.metric.key === "coverage" && p.now.value! < p.base.value!,
    )?.metric.scope;
    return `Match ${scope ? scope + "’s" : "the"} assignment roster against submitted evaluations. Check for late uploads before scheduling reviews for agents still missing a score`;
  }
  if (metric.key === "low_repeat" && now.value! > base.value!)
    return "Compare the scoring criteria missed across repeated low evaluations before choosing a coaching topic";
  if (metric.key === "qa" && now.value! < base.value!) {
    if (
      f.related.some(
        (r) => r.metric.key === "coverage" && r.now.value! < r.base.value!,
      )
    )
      return "Compare scores for agents evaluated in both periods to see whether the decline persists for the same group";
    if (now.belowBenchmark)
      return "Group the scores below 90% by evaluation criterion and compare the most frequent deductions with the previous period";
  }
  return f.action;
}
