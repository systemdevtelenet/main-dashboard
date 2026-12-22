export const periods = ["Weekly", "Monthly", "Quarterly", "Yearly"] as const;
export type Period = (typeof periods)[number];
// Quarterly and yearly views cover a calendar year with different bucket sizes.
export const isAnnual = (period: Period) =>
  period === "Quarterly" || period === "Yearly";
export const yearOptions = 5;
export type Account = {
  account_id: number;
  account_code: string;
  is_active: boolean;
};
// These projections describe the rows needed to compute the report before aggregation.
export type Sources = {
  accounts: Account[];
  employees: {
    id: number;
    hire_date: string | null;
    status: { status_name: string } | null;
  }[];
  assignments: {
    employee_id: number;
    account_id: number;
    effective_from: string | null;
    effective_to: string | null;
  }[];
  history: {
    employee_id: number;
    effective_date: string;
    from_status: string | null;
    to_status: string | null;
  }[];
  events: {
    employee_id: number | null;
    reason: string;
    exit_scope: string;
    separation_date: string;
    from_account_id: number | null;
  }[];
  attendance: {
    workforce_employee_id: number;
    attendance_date: string;
    status: string;
  }[];
  training: {
    trainee_id: number;
    enrolled_at: string | null;
    archived_at: string | null;
    status: string;
    started_on: string | null;
    batch: { starts_on: string | null } | null;
  }[];
  evaluations: {
    evaluation_date: string;
    account_id: number;
    qa_score: number | null;
  }[];
  traffic: {
    account_id: number;
    employee_id: number;
    assessment_date: string;
    value: string;
  }[];
};

const months = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const pad = (n: number) => String(n).padStart(2, "0");
// Convert the instant to the Manila calendar day before taking its date portion.
export function manilaDay(date = new Date()) {
  return new Date(date.getTime() + 8 * 3600000).toISOString().slice(0, 10);
}
// Anchor month arithmetic on day one so shorter months cannot overflow.
export function shiftMonth(month: string, offset: number) {
  const date = new Date(month + "-01T00:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}
function monthEnd(month: string) {
  return new Date(Date.parse(shiftMonth(month, 1) + "-01") - 86400000)
    .toISOString()
    .slice(0, 10);
}
// Clip the current interval to today while retaining the full span of completed periods.
export function windowFor(
  month: string,
  today: string,
  period: Period = "Monthly",
) {
  const year = month.slice(0, 4);
  const annual = isAnnual(period);
  const start = annual ? year + "-01-01" : month + "-01";
  const last = annual ? year + "-12-31" : monthEnd(month);
  return { start, end: last < today ? last : today, year };
}
export function monthLabel(month: string) {
  return months[Number(month.slice(5, 7)) - 1] + " " + month.slice(0, 4);
}

// An absent denominator is displayed as missing data, distinct from a measured zero.
export function percentage(n: number, d: number) {
  return d ? Number(((100 * n) / d).toFixed(2)) : null;
}
export function average(values: number[]) {
  return values.length
    ? Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(2))
    : null;
}
function counts(values: string[]) {
  const totals = new Map<string, number>();
  for (const v of values) totals.set(v, (totals.get(v) ?? 0) + 1);
  return [...totals]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
// Table segments and chart series depend on this order of Okay, Shaky and exit counts.
export function signals(entries: Sources["traffic"]) {
  const result = [0, 0, 0];
  for (const { value } of entries) {
    if (value === "Okay") result[0]++;
    else if (value === "Shaky") result[1]++;
    else if (["Account Removed", "Terminated", "Resigned"].includes(value))
      result[2]++;
  }
  return result;
}
// Preserve date-only fields and convert timestamps to the local business day.
export function dateOf(value: string | null) {
  if (!value) return "";
  return value.length === 10 ? value : manilaDay(new Date(value));
}
// A single bucket sequence keeps dates aligned across charts, including future gaps.
function intervals(period: Period, month: string) {
  if (isAnnual(period)) {
    const span = period === "Quarterly" ? 3 : 1;
    const year = month.slice(0, 4);
    return Array.from({ length: 12 / span }, (_, i) => ({
      label: span === 3 ? "Q" + (i + 1) : months[i],
      from: year + "-" + pad(i * span + 1) + "-01",
      to: monthEnd(year + "-" + pad((i + 1) * span)),
    }));
  }
  const days = Number(monthEnd(month).slice(8));
  const weekly = period === "Weekly";
  return Array.from({ length: weekly ? 4 : days }, (_, i) => {
    const first = weekly ? i * 7 + 1 : i + 1;
    // Week 4 includes every remaining day, even in leap years.
    const last = weekly ? (i === 3 ? days : first + 6) : first;
    return {
      label: weekly ? "Week " + (i + 1) : String(first),
      from: month + "-" + pad(first),
      to: month + "-" + pad(last),
    };
  });
}

// Estimate historical membership using dated records and retain employees whose hire date is unknown.
export function employmentAt(
  src: Pick<Sources, "employees" | "events" | "history">,
  end: string,
  today: string,
) {
  const employees = src.employees.filter(
    (e) => !e.hire_date || e.hire_date <= end,
  );
  const statuses = new Map(employees.map((e) => [e.id, e.status?.status_name]));
  if (end < today) {
    // Prefer the last known status at cutoff or roll back the first later change.
    const changes = new Map<number, { date: string; status: string }>();
    const future = new Map<number, { date: string; status: string }>();
    // Only company exits change employment status across the entire organization.
    for (const event of src.events) {
      if (
        event.employee_id == null ||
        event.exit_scope !== "company" ||
        event.separation_date > today
      )
        continue;
      const id = event.employee_id;
      const date = event.separation_date;
      if (date <= end && date > (changes.get(id)?.date ?? ""))
        changes.set(id, { date, status: "Inactive" });
      if (date > end && date < (future.get(id)?.date ?? "9999"))
        future.set(id, { date, status: "Active" });
    }
    // Explicit status history can refine the status inferred from separation events.
    for (const h of src.history) {
      const date = h.effective_date;
      if (date > today) continue;
      if (
        date <= end &&
        h.to_status &&
        date >= (changes.get(h.employee_id)?.date ?? "")
      )
        changes.set(h.employee_id, { date, status: h.to_status });
      if (
        date > end &&
        h.from_status &&
        date <= (future.get(h.employee_id)?.date ?? "9999")
      )
        future.set(h.employee_id, { date, status: h.from_status });
    }
    // Ignore a status that predates the employee's recorded hire.
    for (const e of employees) {
      const last = changes.get(e.id);
      const next = future.get(e.id);
      if (last && (!e.hire_date || last.date >= e.hire_date))
        statuses.set(e.id, last.status);
      else if (next) statuses.set(e.id, next.status);
    }
  }
  const active = new Set(
    employees
      .filter((e) => statuses.get(e.id)?.trim().toLowerCase() === "active")
      .map((e) => e.id),
  );
  return { employees, active };
}

function rosterAt(src: Sources, end: string, today: string) {
  const { employees, active } = employmentAt(src, end, today);
  // Count a trainee once even when multiple enrollments overlap the cutoff.
  const trainees = new Set(
    src.training
      .filter((t) => {
        const from =
          t.started_on || t.batch?.starts_on || dateOf(t.enrolled_at);
        const archived = dateOf(t.archived_at);
        return (
          (from ? from <= end : end === today) && (!archived || archived > end)
        );
      })
      .map((t) => t.trainee_id),
  );
  return { employees, active, trainees: trainees.size };
}

const attendanceLabels: Record<string, string> = {
  P: "Present",
  L: "Late",
  U: "Undertime",
  A: "Absent",
  RD: "Rest day",
  VL: "Vacation leave",
  SL: "Sick leave",
  HOL: "Holiday",
};
// Assemble one report from cutoff headcounts and events inside the selected range.
export function buildReport(
  src: Sources,
  today: string,
  month: string,
  period: Period,
) {
  const { start, end, year } = windowFor(month, today, period);
  const { employees, active, trainees } = rosterAt(src, end, today);
  const inRange = (date: string) => date >= start && date <= end;
  const events = src.events.filter((e) => inRange(e.separation_date));
  const exits = events.filter((e) => e.exit_scope === "company");
  const scores = src.evaluations.filter(
    (e) => inRange(e.evaluation_date) && e.qa_score != null,
  );
  const logs = src.attendance.filter((a) => inRange(a.attendance_date));
  const assignments = src.assignments.map((a) => ({
    ...a,
    from: dateOf(a.effective_from),
    to: dateOf(a.effective_to),
  }));
  const clientIds = new Set(src.accounts.map((a) => a.account_id));
  // Attribute a check-in only when the employee was assigned to that account on the assessment date.
  const checksInRange = src.traffic.filter(
    (t) =>
      clientIds.has(t.account_id) &&
      inRange(t.assessment_date) &&
      assignments.some(
        (a) =>
          a.account_id === t.account_id &&
          a.employee_id === t.employee_id &&
          a.from <= t.assessment_date &&
          (!a.to || a.to >= t.assessment_date),
      ),
  );
  // Keep inactive accounts in historical comparisons when they have scored evaluations.
  const accounts = src.accounts
    .filter(
      (a) => a.is_active || scores.some((s) => s.account_id === a.account_id),
    )
    .sort((a, b) => a.account_code.localeCompare(b.account_code));
  const rows = accounts.map(({ account_id: id, account_code: name }) => {
    const roster = assignments.filter((a) => a.account_id === id);
    // Deduplicate active employees across overlapping assignments at the cutoff.
    const current = new Set(
      roster
        .filter(
          (a) =>
            a.from <= end &&
            (!a.to || a.to >= end) &&
            active.has(a.employee_id),
        )
        .map((a) => a.employee_id),
    );
    // Account attrition includes transfers out of the account or line of business.
    const departures = events.filter(
      (e) =>
        e.from_account_id === id &&
        ["company", "account", "lob"].includes(e.exit_scope),
    ).length;
    // Match attendance to the assignment on each workday and exclude rest and leave codes.
    const days = logs.filter(
      (l) =>
        ["P", "L", "U", "A"].includes(l.status) &&
        roster.some(
          (a) =>
            a.employee_id === l.workforce_employee_id &&
            a.from <= l.attendance_date &&
            (!a.to || a.to >= l.attendance_date),
        ),
    );
    const qa = average(
      scores.filter((s) => s.account_id === id).map((s) => s.qa_score!),
    );
    const traffic = signals(checksInRange.filter((t) => t.account_id === id));
    const checks = traffic.reduce((a, b) => a + b, 0);
    // Exit statuses take precedence over Shaky. No check-ins leave health unclassified.
    const health = traffic[2]
      ? "Critical"
      : traffic[1]
        ? "At Risk"
        : checks
          ? "Healthy"
          : "No check-ins";
    return {
      name,
      qa,
      attendance: percentage(
        days.filter((d) => d.status !== "A").length,
        days.length,
      ),
      attrition: percentage(departures, current.size + departures),
      traffic,
      health,
      checks,
      assigned: current.size,
    };
  });
  // Reuse calendar boundaries for workforce movement, QA, traffic and training.
  const buckets = intervals(period, month);
  const movement = buckets.map(({ label, from, to }) => ({
    label,
    hires:
      from > end
        ? null
        : employees.filter(
            (e) => e.hire_date && e.hire_date >= from && e.hire_date <= to,
          ).length,
    exits:
      from > end
        ? null
        : exits.filter(
            (e) => e.separation_date >= from && e.separation_date <= to,
          ).length,
  }));
  // Group scores once so organization and account averages use identical time boundaries.
  const groupedScores = buckets.map(({ from, to }) =>
    scores.filter((s) => s.evaluation_date >= from && s.evaluation_date <= to),
  );
  const averages = (id?: number) =>
    groupedScores.map((group) =>
      average(
        group
          .filter((s) => id === undefined || s.account_id === id)
          .map((s) => s.qa_score!),
      ),
    );
  const qaChart = {
    labels: buckets.map((b) => b.label),
    values: averages(),
    series: accounts
      .filter((a) => scores.some((s) => s.account_id === a.account_id))
      .map((a) => ({ name: a.account_code, values: averages(a.account_id) })),
  };
  // Choose participating accounts once to keep their series positions stable across buckets.
  const checkedAccounts = accounts.filter((_, i) => rows[i].checks > 0);
  const trafficTrend = buckets.map(({ label, from, to }) => {
    const entries = checksInRange.filter(
      (t) => t.assessment_date >= from && t.assessment_date <= to,
    );
    return {
      label,
      // Distinguish future periods from elapsed periods with no saved check-ins.
      values: from > end ? [null, null, null] : signals(entries),
      accounts: checkedAccounts.map(({ account_id, account_code }) => ({
        name: account_code,
        counts:
          from > end
            ? null
            : signals(entries.filter((t) => t.account_id === account_id)),
      })),
    };
  });
  // Training trends require a dated cohort with a known outcome or status.
  const dated = src.training.flatMap((t) => {
    const date = t.started_on || t.batch?.starts_on;
    return date && inRange(date) && t.status && t.status !== "UNKNOWN"
      ? [{ date, status: t.status }]
      : [];
  });
  function trainingTrend(groups: typeof buckets) {
    return groups.map(({ label, from, to }) => {
      const cohort = dated.filter((t) => t.date >= from && t.date <= to);
      const losses = cohort.filter((t) =>
        /\b(EOC|AWOL)\b/i.test(t.status),
      ).length;
      // The denominator averages the cohort size before and after losses.
      return { label, rate: percentage(losses, cohort.length - losses / 2) };
    });
  }
  return {
    today,
    start,
    range: start + " – " + end,
    estimated: end < today,
    month,
    period,
    end,
    year,
    total: employees.length,
    active: active.size,
    trainees,
    qa: average(scores.map((s) => s.qa_score!)),
    scored: scores.length,
    attrition: percentage(exits.length, active.size + exits.length),
    exitCount: exits.length,
    missingHires: employees.filter((e) => !e.hire_date).length,
    accounts: rows,
    movement,
    qaChart,
    reasons: counts(exits.map((e) => e.reason || "Unclassified")),
    attendance: counts(
      logs.map((l) => attendanceLabels[l.status] ?? l.status ?? "Unclassified"),
    ),
    trafficTrend,
    training: {
      trend: trainingTrend(buckets),
    },
  };
}
export type Report = ReturnType<typeof buildReport>;
export function percent(n: number | null) {
  return n === null ? "—" : n + "%";
}
