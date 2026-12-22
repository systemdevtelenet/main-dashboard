import { z } from "zod";
import { clientCodes } from "../app/data/source";
export const org = "Organization";
export const scopes = [org, ...clientCodes];
export type Direction = "higher" | "lower" | "neutral";
// Only the listed tuning fields can override a metric's registered defaults.
export const overrides = z
  .object({
    enabled: z.boolean(),
    threshold: z.number().positive(),
    minimum: z.number().int().positive(),
    age: z.number().positive(),
    importance: z.number().min(0).max(100),
    target: z.number().nonnegative().nullable(),
    critical: z.number().nonnegative().nullable(),
    frequency: z.number().int().min(5),
  })
  .partial()
  .strict();
export type Tuning = z.infer<typeof overrides>;
// Define the formula, sampling rules and comparison window before expanding to individual scopes.
function metric(
  key: string,
  label: string,
  domain: string,
  source: string,
  formula: string,
  direction: Direction,
  threshold: number,
  minimum: number,
  importance: number,
  days = 7,
  age = 4,
  unit = "%",
  levels = ["organization", "account"],
) {
  return {
    key,
    label,
    domain,
    source,
    formula,
    direction,
    threshold,
    minimum,
    importance,
    days,
    age,
    unit,
    levels,
    baseline:
      key === "qa_today"
        ? "same weekday and time last week"
        : "preceding equal window",
    changeUnit: unit === "%" ? "pp" : unit,
    frequency: 5,
    enabled: true,
    target: null as number | null,
    critical: null as number | null,
  };
}
const qa = "qa_system.evaluations",
  att = "public.attendance_logs",
  ops = "operation_system.account_traffic_light_entries",
  exits = "public.operation_system_attrition_events",
  training = "training_hub_system.trainee_enrollments";
// Attendance measures share a denominator but count different status codes in the numerator.
const attendance = (key: string, label: string, code: string) =>
  metric(
    key,
    label,
    "Attendance",
    att,
    code + " / recorded P, L, U, A days",
    key === "attendance" ? "higher" : "lower",
    5,
    20,
    85,
    7,
    4,
    "%",
    ["organization", "account", "shift"],
  );
const workforce = (key: string, label: string) =>
  metric(
    key,
    label,
    "Workforce",
    "public.employees",
    label + " at cutoff",
    "neutral",
    5,
    20,
    75,
    7,
    1,
    "people",
    ["organization"],
  );
// Registry keys also identify the calculations written by the source collector.
export const registry = [
  metric(
    "qa",
    "QA score",
    "Quality",
    qa,
    "Mean scored evaluations",
    "higher",
    3,
    20,
    90,
  ),
  metric(
    "qa_today",
    "Intraday QA",
    "Quality",
    qa,
    "Mean submitted by same local time, same weekday last week",
    "higher",
    3,
    20,
    90,
    1,
    1,
  ),
  metric(
    "coverage",
    "Evaluation coverage",
    "Quality",
    qa,
    "Distinct agents scored in an assigned account / active Customer Service Associates with an Agent assignment at cutoff",
    "higher",
    8,
    20,
    65,
  ),
  metric(
    "low_repeat",
    "Repeat below-benchmark scores",
    "Quality",
    qa,
    "Agents with multiple scores below reporting benchmark / evaluated agents",
    "lower",
    5,
    15,
    72,
  ),
  // Separate individual attendance codes from recurrence across distinct employees.
  attendance("attendance", "Attendance rate", "P, L, U"),
  attendance("absence", "Absences", "A"),
  attendance("late", "Lateness", "L"),
  attendance("under", "Undertime", "U"),
  metric(
    "repeat",
    "Recurring absences",
    "Attendance",
    att,
    "People with multiple absences / people with recorded workdays",
    "lower",
    4,
    20,
    70,
  ),
  // Keep the status positions aligned with the dashboard's traffic counts.
  ...["Okay", "Shaky", "Exit statuses"].map((label, i) =>
    metric(
      "traffic" + i,
      label + " share",
      "Operations",
      ops,
      label + " / recorded check-ins",
      i === 0 ? "higher" : "lower",
      5,
      12,
      80,
      7,
      9,
    ),
  ),
  metric(
    "transitions",
    "Okay to Shaky transitions",
    "Operations",
    ops,
    "New Shaky after Okay / matched successive checks",
    "lower",
    5,
    12,
    80,
    7,
    9,
  ),
  metric(
    "attrition",
    "Attrition",
    "Workforce",
    exits,
    "Departures / active at cutoff plus departures",
    "lower",
    2,
    30,
    91,
    30,
    35,
  ),
  // Each reason is a share of company exits during the reporting period.
  ...["RESIGNED", "AWOL", "TERMINATED"].map((r) =>
    metric(
      r,
      r === "AWOL" ? r : r[0] + r.slice(1).toLowerCase(),
      "Workforce",
      exits,
      "Documented " + r + " / company exits",
      "neutral",
      10,
      10,
      72,
      30,
      35,
    ),
  ),
  metric(
    "hires",
    "Onboarding",
    "Staffing",
    "public.employees",
    "Recorded hire dates",
    "neutral",
    5,
    5,
    70,
    30,
    35,
    "people",
    ["organization"],
  ),
  metric(
    "offboard",
    "Offboarding",
    "Staffing",
    exits,
    "Company exits",
    "neutral",
    5,
    5,
    80,
    30,
    35,
    "exits",
  ),
  metric(
    "moves",
    "Account departures",
    "Operations",
    exits,
    "Account and LOB departures",
    "neutral",
    5,
    5,
    65,
    30,
    35,
    "moves",
  ),
  // These workforce readings depend on a saved roster for historical comparison.
  workforce("employees", "Total employees"),
  workforce("active", "Active employees"),
  metric(
    "tenure",
    "Recent hires in workforce",
    "Workforce",
    "public.employees",
    "Active with under ninety days tenure / dated active roster",
    "neutral",
    5,
    30,
    60,
    30,
    1,
    "%",
    ["organization"],
  ),
  // Training outcomes, session attendance and assessments use different source records.
  metric(
    "completion",
    "Training completion",
    "Training",
    training,
    "Completed by cutoff / closed batch enrollments",
    "higher",
    10,
    10,
    80,
    30,
    40,
  ),
  metric(
    "endorsement",
    "Endorsement rate",
    "Training",
    training,
    "Endorsed by cutoff / closed batch enrollments",
    "higher",
    10,
    10,
    80,
    30,
    40,
  ),
  metric(
    "trainee_att",
    "Trainee attendance",
    "Training",
    "training_hub_system.trainee_attendance",
    "Present / present and absent sessions",
    "higher",
    5,
    20,
    70,
    7,
    7,
  ),
  metric(
    "assessment",
    "Assessment results",
    "Training",
    "training_hub_system.trainee_assessments",
    "Mean mapped percentage ratings",
    "higher",
    5,
    10,
    70,
    30,
    35,
  ),
];
export type Definition = ReturnType<typeof metric>;
export function configure(tuning: Record<string, Tuning> = {}) {
  // Reject unknown keys and overrides for scopes the metric does not support.
  for (const key of Object.keys(tuning)) {
    const [name, scope, ...extra] = key.split("/");
    const m = registry.find((m) => m.key === name);
    if (
      !m ||
      extra.length ||
      (scope !== undefined &&
        (!scopes.includes(scope) ||
          (scope !== org && !m.levels.includes("account"))))
    )
      throw Error("invalid metric override");
  }
  // Apply metric-wide tuning first so a more specific account override wins.
  return registry
    .flatMap((m) =>
      scopes
        .filter((s) => s === org || m.levels.includes("account"))
        .map((scope) => ({
          ...m,
          ...overrides.parse(tuning[m.key] ?? {}),
          ...overrides.parse(tuning[m.key + "/" + scope] ?? {}),
          scope,
        })),
    )
    .filter((m) => m.enabled);
}
export type Metric = Definition & { scope: string };
// A reading carries its sample and source recency alongside the value.
export type Reading = {
  belowBenchmark?: number;
  breakdown?: { label: string; n: number; value: number }[];
  through?: string;
  start: string;
  end: string;
  value: number | null;
  n: number;
  last: string;
  problem?: string;
};
export type Evidence = {
  metric: Metric;
  now: Reading;
  base: Reading;
  trend: Reading[];
};
export const shift = (day: string, n: number) =>
  new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
// Keep a source-specific problem when available, then check values, dates and sample size.
export function validate(m: Metric, r: Reading) {
  if (r.problem) return r.problem;
  if (!r.last || r.value === null) return "Missing data";
  if (
    !Number.isFinite(r.value) ||
    r.value < 0 ||
    (m.unit === "%" && r.value > 100) ||
    (r.belowBenchmark !== undefined &&
      (!Number.isInteger(r.belowBenchmark) ||
        r.belowBenchmark < 0 ||
        r.belowBenchmark > r.n)) ||
    !Number.isInteger(r.n) ||
    r.n <= 0
  )
    return "Invalid measurement";
  // A calendar round trip catches dates that JavaScript would normalize into another month.
  if (
    ![r.start, r.end, r.last].every(
      (v) =>
        /^\d{4}-\d{2}-\d{2}$/.test(v) &&
        Number.isFinite(Date.parse(v)) &&
        shift(v, 0) === v,
    )
  )
    return "Invalid dates";
  if (
    r.last < r.start ||
    r.start > r.end ||
    r.last > r.end ||
    r.last < shift(r.end, -m.age)
  )
    return "Stale or invalid dates";
  if (r.n < m.minimum) return "Insufficient sample";
}
// Compare only valid windows of equal duration with the expected baseline offset and cutoff.
export function limitation(e: Evidence) {
  const { metric: m, now, base } = e;
  const problem = validate(m, now) || validate(m, base);
  if (problem) return problem;
  if (
    shift(now.start, m.days - 1) !== now.end ||
    shift(base.start, m.days - 1) !== base.end ||
    shift(now.start, m.key === "qa_today" ? -7 : -m.days) !== base.start
  )
    return "Incomparable windows";
  if (now.through !== base.through) return "Incomparable cutoffs";
}

// A conservative noise floor for complete, independent weekly windows.
// Explicit management targets and critical rules are evaluated separately.
export function historicalFloor(metric: Metric, history: Reading[]) {
  if (
    metric.days !== 7 ||
    history.length < 9 ||
    history.some((r) => validate(metric, r))
  )
    return metric.threshold;
  const changes = history
    .slice(1)
    .map((r, i) => Math.abs(r.value! - history[i].value!))
    .sort((a, b) => a - b);
  const median = changes[Math.floor(changes.length / 2)];
  return Math.max(metric.threshold, Number((median * 2).toFixed(2)));
}
