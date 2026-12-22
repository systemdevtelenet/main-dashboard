import { createHash } from "node:crypto";
import { limitation, validate, shift, type Evidence } from "./metrics";
export const hash = (input: unknown) =>
  createHash("sha256").update(JSON.stringify(input)).digest("hex");
// Track each metric independently for the organization and each supported account.
export const issueKey = (e: Evidence) => e.metric.key + "/" + e.metric.scope;
export type State =
  | "ACTIVE"
  | "WORSENING"
  | "IMPROVING"
  | "RESOLVED"
  | "ARCHIVED";
export type Signal = {
  issue: string;
  reference: number;
  evidence: Evidence;
  reason: string;
  state: State;
  favorable: boolean | null;
  critical: boolean;
  delta: number;
  magnitude: number;
  related: Evidence[];
  changedComparisons?: string[];
  detected: string;
  priority: number;
  severity: "critical" | "high" | "moderate";
  confidence: string;
};
export type Finding = Signal & {
  id: string;
  title: string;
  impact: string;
  action: string;
  objective: string;
  owner: string;
  type: string;
  limitation: string;
  analyzed: string;
  contributors?: Evidence[];
};
export type Weights = {
  impact: number;
  urgency: number;
  magnitude: number;
  cross: number;
  novelty: number;
};
export const defaultWeights = {
  impact: 35,
  urgency: 25,
  magnitude: 20,
  cross: 10,
  novelty: 10,
};
// Require seven consecutive valid daily readings before testing for one-way movement.
function trend(e: Evidence) {
  const v = e.trend;
  if (
    v.length < 7 ||
    v.some(
      (r, i) =>
        validate(
          {
            ...e.metric,
            minimum: Math.max(5, Math.ceil(e.metric.minimum / 7)),
          },
          r,
        ) ||
        r.start !== r.end ||
        r.end !== shift(e.now.end, i - 6),
    )
  )
    return 0;
  const diff = v[6].value! - v[0].value!;
  // A sustained trend can qualify below the normal change threshold.
  return Math.abs(diff) >= e.metric.threshold * 0.75 &&
    v.slice(1).every((r, i) => (r.value! - v[i].value!) * Math.sign(diff) > 0)
    ? diff
    : 0;
}
// Combine magnitude, urgency and context with age. Reserve the maximum score for critical events.
export function rank(s: Signal, at: string, weights = defaultWeights) {
  const age = Math.max(0, (Date.parse(at) - Date.parse(s.detected)) / 86400000);
  const magnitude = Math.min(100, s.magnitude * 32);
  const urgency =
    s.state === "RESOLVED"
      ? 25
      : s.state === "WORSENING"
        ? 100
        : Math.min(100, 25 + magnitude * 0.75);
  const score =
    (s.evidence.metric.importance * weights.impact +
      urgency * weights.urgency +
      magnitude * weights.magnitude +
      (s.related.length ? 100 : 0) * weights.cross +
      Math.max(0, 100 - age * 10) * weights.novelty) /
    100;
  return s.critical ? 100 : Math.min(99, Math.round(score));
}
export function detect(
  e: Evidence,
  previous: Signal | undefined,
  at: string,
): Signal | null {
  if (limitation(e)) return null;
  const m = e.metric,
    v = e.now.value!,
    b = e.base.value!;
  // Normalize favorable movement across metrics where either higher or lower values are preferable.
  const sign = m.direction === "lower" ? -1 : 1;
  const delta = Number((v - b).toFixed(3)),
    drift = trend(e);
  const breach = m.target != null && sign * (v - m.target) < 0;
  const crossing = m.target != null && breach !== sign * (b - m.target) < 0;
  const critical = m.critical != null && sign * (v - m.critical) <= 0;
  // Compare the latest reading to the last published value while retaining the original recovery baseline.
  const prior = previous?.state === "ARCHIVED" ? undefined : previous;
  const old = prior?.evidence.now.value ?? b;
  const change = (v - old) * sign;
  const unresolved = prior?.favorable === false && prior.state !== "RESOLVED";
  const original = prior?.reference ?? b;
  let favorable =
    m.direction === "neutral" ? null : (drift || delta) * sign > 0;
  let state: State = "ACTIVE";
  let reason = drift ? "Sustained trend" : "Window change";
  // Target and critical checks can trigger even when the period-to-period movement is small.
  if (critical || breach) {
    reason = critical ? "Critical threshold" : "Target breach";
    favorable = false;
  } else if (crossing) {
    reason = "Target reached";
    favorable = true;
  }
  // An open concern can improve without returning all the way to its recovery boundary.
  if (unresolved) {
    const recovered =
      !critical &&
      (m.target != null
        ? !breach
        : sign * (v - original) >= -m.threshold * 0.25);
    if (recovered && change > 0) {
      state = "RESOLVED";
      reason = "Recovery";
      favorable = true;
    } else if (!critical && change >= m.threshold * 0.5) {
      state = "IMPROVING";
      reason = "Partial recovery";
      favorable = false;
    } else if (change <= -m.threshold * 0.5 || (critical && !prior.critical)) {
      state = "WORSENING";
      favorable = false;
    } else return null;
  } else if (
    Math.abs(delta) < m.threshold &&
    !drift &&
    !crossing &&
    !breach &&
    !critical
  )
    return null;
  // Suppress minor repeats of published developments and stable recoveries.
  if (
    prior &&
    state === "ACTIVE" &&
    prior.state !== "RESOLVED" &&
    prior.favorable === favorable &&
    prior.critical === critical &&
    Math.abs(change) < m.threshold * 0.5
  )
    return null;
  if (
    prior?.state === "RESOLVED" &&
    favorable !== false &&
    Math.abs(change) < m.threshold
  )
    return null;
  const signal: Signal = {
    reference: unresolved ? original : b,
    issue: issueKey(e),
    evidence: e,
    reason,
    state,
    favorable,
    critical,
    delta,
    magnitude:
      Math.max(Math.abs(delta), Math.abs(drift), Math.abs(change)) /
      m.threshold,
    related: [],
    severity: critical
      ? "critical"
      : Math.abs(delta) >= m.threshold * 2
        ? "high"
        : "moderate",
    detected: at,
    priority: 0,
    confidence:
      Math.min(e.now.n, e.base.n) >= m.minimum * 4 ? "High" : "Moderate",
  };
  signal.priority = rank(signal, at);
  return signal;
}
// Attach overlapping developments from different domains and sources within the same scope.
export function correlate(
  events: Signal[],
  at: string,
  weights = defaultWeights,
) {
  for (const event of events) {
    const a = event.evidence;
    event.related = events
      .filter((other) => {
        const b = other.evidence;
        return (
          b.metric.scope === a.metric.scope &&
          b.metric.domain !== a.metric.domain &&
          b.metric.source !== a.metric.source &&
          a.now.start <= b.now.end &&
          b.now.start <= a.now.end
        );
      })
      .sort((x, y) => y.magnitude - x.magnitude)
      .slice(0, 2)
      .map((x) => x.evidence);
    event.priority = rank(event, at, weights);
  }
}
// Recalculate priority at publication time so older findings lose novelty.
export function order(
  items: Finding[],
  previous: string[],
  at: string,
  weights = defaultWeights,
) {
  const ranked = items
    .filter((f) => f.state !== "ARCHIVED")
    .map((f) => ({ ...f, priority: rank(f, at, weights) }))
    .sort((a, b) => b.priority - a.priority || a.issue.localeCompare(b.issue));
  const leader = ranked.findIndex((f) => f.issue === previous[0]);
  // Retain a close incumbent leader unless a critical finding takes precedence.
  if (
    leader > 0 &&
    !ranked[0].critical &&
    ranked[0].priority - ranked[leader].priority < 4
  )
    ranked.unshift(...ranked.splice(leader, 1));
  return ranked;
}
