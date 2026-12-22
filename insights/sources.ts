import type { SupabaseClient } from "@supabase/supabase-js";
import { pages, clientCodes, readTraffic } from "../app/data/source";
import {
  dateOf,
  employmentAt,
  signals,
  average,
  percentage,
  type Sources,
} from "../app/data/report";
import {
  historicalFloor,
  org,
  shift,
  type Metric,
  type Reading,
  type Evidence,
} from "./metrics";

type Row = Record<string, string | number | null>;
// Each entry lists schema, table, selected columns and an optional date column. The first column is the row key.
const tables = {
  qa: [
    "qa_system",
    "evaluations",
    "evaluation_id,evaluation_date,submission_datetime,agent_employee_id,account_id,qa_score",
    "evaluation_date",
  ],
  attendance: [
    "public",
    "attendance_logs",
    "id,workforce_employee_id,attendance_date,status",
    "attendance_date",
  ],
  schedule: [
    "public",
    "employee_work_schedules",
    "id,employee_id,shift_start,shift_end,time_zone,effective_from,effective_to",
  ],
  roster: [
    "public",
    "employees",
    "id,hire_date,status:status_id(status_name),position:position_id(position_name)",
  ],
  history: [
    "public",
    "employee_separation_history",
    "history_id,employee_id,effective_date,from_status,to_status",
    "effective_date",
  ],
  events: [
    "public",
    "operation_system_attrition_events",
    "id,employee_id,separation_date,from_account_id,exit_scope,reason",
    "separation_date",
  ],
  enrollments: [
    "training_hub_system",
    "trainee_enrollments",
    "enrollment_id,batch_id,account_id,completed_on,endorsed_on,status,trainee_id",
  ],
  batches: [
    "training_hub_system",
    "training_batches",
    "batch_id,account_id,ends_on",
    "ends_on",
  ],
  sessions: [
    "training_hub_system",
    "training_sessions",
    "session_id,session_date",
    "session_date",
  ],
  trainee: [
    "training_hub_system",
    "trainee_attendance",
    "attendance_id,enrollment_id,session_id,status",
  ],
  tests: [
    "training_hub_system",
    "trainee_assessments",
    "assessment_id,enrollment_id,assessed_on,rating,assessment_type",
    "assessed_on",
  ],
} as const;
type Key = keyof typeof tables;
type Assignment = Sources["assignments"][number] & {
  role: { role_name: string } | null;
};
export type Input = Record<Exclude<Key, "roster" | "events" | "history">, Row[]> &
  Pick<Sources, "accounts" | "traffic" | "events" | "history"> & {
    assignments: Assignment[];
    roster: (Sources["employees"][number] & {
      position: { position_name: string } | null;
    })[];
    faults: string[];
  };
// Re-read the mutable tail on each regular check. Events and hourly reviews
// invalidate the full history, including backdated corrections.
// Reuse dated history within this worker process between full reloads.
const cache = new Map<string, { at: number; rows: Row[] }>();
export async function collect(
  db: SupabaseClient,
  today: string,
  full = false,
  retainHistory = true,
): Promise<Input> {
  const exact = { count: "exact" as const },
    start = shift(today, -97),
    faults: string[] = [];
  // Resolve account codes and assignment periods before loading account-specific traffic.
  const [accounts, assignments] = await Promise.all([
    pages<Sources["accounts"][number]>((a, b) =>
      db
        .from("accounts")
        .select("account_id,account_code,is_active", exact)
        .in("account_code", clientCodes)
        .order("account_id")
        .range(a, b),
    ),
    pages<Assignment>((a, b) =>
      db
        .from("employee_assignments")
        .select(
          "employee_id,account_id,effective_from,effective_to,role:role_id(role_name)",
          exact,
        )
        .order("assignment_id")
        .range(a, b),
    ),
  ]);
  // Duplicate codes make scope resolution ambiguous. Missing codes are recorded as coverage warnings.
  if (
    !accounts.length ||
    new Set(accounts.map((a) => a.account_code)).size !== accounts.length
  )
    throw Error("account mapping");
  if (accounts.length !== clientCodes.length)
    faults.push("Missing client account mappings");
  const input = { accounts, assignments, faults } as Input;
  await Promise.all(
    (Object.keys(tables) as Key[]).map(async (key) => {
      const [schema, table, cols, date] = tables[key];
      const cached = retainHistory ? cache.get(key) : undefined;
      // Within the cache lifetime, replace the last eight calendar days to pick up recent corrections.
      const incremental =
        date && cached && !full && Date.now() - cached.at < 3600000;
      const first = incremental ? shift(today, -7) : start;
      try {
        const recent = await pages<Row>((a, b) => {
          let q = db.schema(schema).from(table).select(cols, exact);
          if (date) q = q.gte(date, first).lte(date, today);
          return q.order(cols.split(",")[0]).range(a, b);
        });
        // Retain earlier rows only within the rolling history window, then append the fresh slice.
        const rows =
          incremental && date
            ? cached.rows
                .filter(
                  (r) => String(r[date]) >= start && String(r[date]) < first,
                )
                .concat(recent)
            : recent;
        // Check row keys after merging pages so duplicate records cannot inflate the sample.
        if (
          new Set(rows.map((r) => r[cols.split(",")[0]])).size !== rows.length
        )
          throw Error();
        if (date && retainHistory)
          cache.set(key, { at: incremental ? cached.at : Date.now(), rows });
        Object.assign(input, { [key]: rows });
      } catch {
        // Record the failed source and discard its cache to force a fresh read next time.
        Object.assign(input, { [key]: [] });
        faults.push(table + " unavailable or inconsistent");
        if (retainHistory) cache.delete(key);
      }
    }),
  );
  // Reuse the dashboard RPC so both views read the same saved traffic statuses.
  try {
    input.traffic = await readTraffic(
      db,
      accounts,
      Promise.resolve(assignments),
      start,
      today,
    );
  } catch {
    input.traffic = [];
    faults.push("Traffic check-ins unavailable");
  }
  return input;
}

// Turn source rows into scoped aggregates and collect coverage warnings separately from metric limitations.
export function measure(
  d: Input,
  metrics: Metric[],
  today: string,
  clock: string,
  zone: string,
) {
  const warnings = new Set(d.faults);
  if (!d.roster.length) warnings.add("Employee directory unavailable.");
  if (!d.assignments.length) warnings.add("Account assignments unavailable.");
  if (
    !d.events.some(
      (e) =>
        e.separation_date && String(e.separation_date) >= shift(today, -35),
    )
  )
    warnings.add("No recent dated movement records.");
  if (!d.attendance.some((e) => String(e.attendance_date) >= shift(today, -6)))
    warnings.add(
      "Attendance records may be stale. Check synchronization before interpreting staffing coverage.",
    );
  if (!d.traffic.length)
    warnings.add("No saved traffic check-ins in the review window.");
  if (d.trainee.some((t) => t.status === "UNMAPPED"))
    warnings.add("Unmapped trainee attendance codes were excluded.");
  const missing = d.roster.filter((e) => !e.hire_date).length;
  if (missing)
    warnings.add(
      missing +
        " employee records lack hire dates. Historical workforce comparisons are limited.",
    );
  if (!d.schedule.length)
    warnings.add(
      "No work schedules available. Only closed reporting days are evaluated for attendance.",
    );
  if (!d.enrollments.some((e) => e.completed_on))
    warnings.add("No training completion dates recorded.");
  if (
    !d.tests.some((t) => t.rating != null && t.assessment_type === "PERCENTAGE")
  )
    warnings.add("No mapped assessment ratings in the review window.");
  const enroll = new Map(d.enrollments.map((t) => [t.enrollment_id, t]));
  // Resolve session dates and assignment windows once before measuring individual scopes.
  const session = new Map(
    d.sessions.map((s) => [s.session_id, String(s.session_date)]),
  );
  const assignments = d.assignments.map((a) => ({
    ...a,
    from: dateOf(a.effective_from),
    to: dateOf(a.effective_to),
  }));
  const matches = (id: unknown, account: number, date: string) =>
    assignments.some(
      (a) =>
        a.employee_id === id &&
        a.account_id === account &&
        a.from <= date &&
        (!a.to || a.to >= date),
    );
  // Identify repeated employee-day pairs before computing attendance rates.
  const seen = new Set<string>(),
    duplicates = new Set<string>();
  for (const r of d.attendance) {
    const k = r.workforce_employee_id + "/" + r.attendance_date;
    if (seen.has(k)) duplicates.add(k);
    seen.add(k);
  }
  // Compare submission times in the business time zone for intraday QA.
  const fmt = new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const qa = d.qa.map(
    (r) =>
      ({
        ...r,
        local: r.submission_datetime
          ? fmt.format(new Date(String(r.submission_datetime)))
          : "",
      }) as Row,
  );
  const active = d.roster.filter(
    (e) =>
      e.status?.status_name === "Active" &&
      (!e.hire_date || e.hire_date <= today),
  );
  // Team leads can share the Agent role. QA assigns evaluations to CSAs only.
  const associates = d.roster.filter(
    (e) =>
      e.position?.position_name?.trim().toLowerCase() ===
      "customer service associate",
  );
  const coverageUnavailable =
    !assignments.length ||
    !d.roster.length ||
    d.faults.some((fault) =>
      /^(employee_separation_history|operation_system_attrition_events) /.test(fault),
    );
  const agentsByCutoff = new Map<string, Set<number>>();
  function activeAgents(end: string) {
    let ids = agentsByCutoff.get(end);
    if (!ids) {
      ids = employmentAt(
        { employees: associates, history: d.history, events: d.events },
        end,
        today,
      ).active;
      agentsByCutoff.set(end, ids);
    }
    return ids;
  }
  const evidence: Evidence[] = [];
  // Build one organization view and a separate view for each mapped client.
  for (const scope of [org, ...d.accounts.map((a) => a.account_code)]) {
    const account = d.accounts.find(
      (a) => a.account_code === scope,
    )?.account_id;
    const inScope = (id: unknown) => account === undefined || account === id;
    const evaluations = qa.filter((r) => inScope(r.account_id));
    const attendance = d.attendance.filter(
      (r) =>
        !account ||
        matches(r.workforce_employee_id, account, String(r.attendance_date)),
    );
    const events = d.events.filter((r) => inScope(r.from_account_id));
    const traffic = d.traffic.filter(
      (t) =>
        inScope(t.account_id) &&
        matches(t.employee_id, t.account_id, t.assessment_date),
    );
    const enrollments = d.enrollments.filter((e) => inScope(e.account_id));
    const trainee = d.trainee.filter(
      (r) =>
        enroll.has(r.enrollment_id) &&
        inScope(enroll.get(r.enrollment_id)?.account_id),
    );
    const tests = d.tests.filter(
      (r) =>
        enroll.has(r.enrollment_id) &&
        inScope(enroll.get(r.enrollment_id)?.account_id),
    );
    // Memoize each date window within its scope because several metrics share the same underlying rows.
    const cache = new Map<string, Map<string, Reading>>();
    function window(start: string, end: string, intraday = false) {
      const key = start + end + intraday;
      const old = cache.get(key);
      if (old) return old;
      const results = new Map<string, Reading>();
      cache.set(key, results);
      const within = (date: unknown) =>
        typeof date === "string" && date >= start && date <= end;
      // Retain sample size and the newest contributing date for downstream quality checks.
      const put = (
        name: string,
        value: number | null,
        n: number,
        dates: unknown[],
        problem?: string,
      ) => {
        const last = dates.reduce<string>(
          (a, b) => (typeof b === "string" && b > a ? b : a),
          "",
        );
        results.set(name, { start, end, value, n, last, problem });
      };
      // Intraday QA includes scores submitted on the evaluation day through the shared local cutoff.
      const q = evaluations.filter(
        (r) =>
          within(r.evaluation_date) &&
          (!intraday ||
            (String(r.local).startsWith(start) &&
              String(r.local).slice(11, 16) <= clock)) &&
          r.qa_score != null,
      );
      const agents = new Set(q.map((r) => r.agent_employee_id).filter(Boolean));
      const scores = q.map((r) => Number(r.qa_score));
      const dates = q.map((r) => r.evaluation_date);
      const invalid = scores.some(
        (v) => !Number.isFinite(v) || v < 0 || v > 100,
      )
        ? "Invalid QA score"
        : undefined;
      put(
        intraday ? "qa_today" : "qa",
        average(scores),
        q.length,
        dates,
        invalid,
      );
      const qaReading = results.get(intraday ? "qa_today" : "qa")!;
      qaReading.belowBenchmark = scores.filter((score) => score < 90).length;
      if (intraday) {
        qaReading.through = clock + " " + zone;
        return results;
      }
      // Count agents with at least two scores below the reporting benchmark, once per agent.
      const low = new Map<unknown, number>();
      for (const r of q)
        if (r.agent_employee_id && Number(r.qa_score) < 90)
          low.set(r.agent_employee_id, (low.get(r.agent_employee_id) ?? 0) + 1);
      put(
        "low_repeat",
        percentage([...low.values()].filter((n) => n >= 2).length, agents.size),
        agents.size,
        dates,
        invalid,
      );
      // Attrition uses the full roster. Coverage uses only eligible agent assignments.
      const roster = new Set<number>();
      const eligible = activeAgents(end);
      const assigned = new Set<number>();
      const pairs = new Set<string>();
      for (const a of assignments) {
        if (!inScope(a.account_id) || a.from > end || (a.to && a.to < end))
          continue;
        roster.add(a.employee_id);
        if (
          a.account_id != null &&
          a.role?.role_name?.trim().toLowerCase() === "agent" &&
          eligible.has(a.employee_id)
        ) {
          assigned.add(a.employee_id);
          pairs.add(a.employee_id + "/" + a.account_id);
        }
      }
      const covered = q.filter((r) =>
        pairs.has(r.agent_employee_id + "/" + r.account_id),
      );
      const evaluated = new Set(covered.map((r) => Number(r.agent_employee_id)));
      put(
        "coverage",
        percentage(evaluated.size, assigned.size),
        assigned.size,
        covered.map((r) => r.evaluation_date),
        !agents.size || q.some((r) => !r.agent_employee_id)
          ? "Incomplete agent mapping"
          : undefined,
      );
      // Restrict the workday denominator to present, late, undertime and absent records.
      const days = attendance.filter(
        (r) =>
          within(r.attendance_date) &&
          ["P", "L", "U", "A"].includes(String(r.status)),
      );
      const ad = days.map((r) => r.attendance_date);
      const duplicate = days.some((r) =>
        duplicates.has(r.workforce_employee_id + "/" + r.attendance_date),
      );
      // Only attribute a shift when exactly one local schedule applies to that employee-day.
      const shifts = new Map<string, Row[]>();
      for (const r of days) {
        const date = String(r.attendance_date);
        const schedules = d.schedule.filter(
          (s) =>
            s.employee_id === r.workforce_employee_id &&
            s.time_zone === zone &&
            dateOf(String(s.effective_from || "")) <= date &&
            (!s.effective_to || dateOf(String(s.effective_to)) >= date),
        );
        if (schedules.length !== 1) continue;
        const schedule = schedules[0];
        const times = [schedule.shift_start, schedule.shift_end].map((t) =>
          String(t).slice(0, 5),
        );
        if (times.some((t) => !/^\d\d:\d\d$/.test(t))) continue;
        const label = times.join("–");
        if (!shifts.has(label)) shifts.set(label, []);
        shifts.get(label)!.push(r);
      }
      // Recurrence is measured per person while individual status rates are measured per day.
      const people = new Set(days.map((r) => r.workforce_employee_id));
      const absent = new Map<unknown, number>();
      for (const r of days)
        if (r.status === "A")
          absent.set(
            r.workforce_employee_id,
            (absent.get(r.workforce_employee_id) ?? 0) + 1,
          );
      for (const [name, codes] of Object.entries({
        attendance: ["P", "L", "U"],
        absence: ["A"],
        late: ["L"],
        under: ["U"],
      })) {
        put(
          name,
          percentage(
            days.filter((r) => codes.includes(String(r.status))).length,
            days.length,
          ),
          days.length,
          ad,
          duplicate ? "Duplicate employee-days" : undefined,
        );
        // Limit shift details to sufficiently populated groups and keep the evidence compact.
        results.get(name)!.breakdown = [...shifts]
          .filter(([, rows]) => rows.length >= 20)
          .map(([label, rows]) => ({
            label,
            n: rows.length,
            value: percentage(
              rows.filter((r) => codes.includes(String(r.status))).length,
              rows.length,
            )!,
          }))
          .slice(0, 6);
      }
      put(
        "repeat",
        percentage(
          [...absent.values()].filter((n) => n > 1).length,
          people.size,
        ),
        people.size,
        ad,
        duplicate ? "Duplicate employee-days" : undefined,
      );
      const checks = traffic.filter((r) => within(r.assessment_date));
      const counts = signals(checks),
        total = counts.reduce((a, b) => a + b, 0);
      const cd = checks.map((t) => t.assessment_date);
      // Withhold unrecognized statuses and duplicate check-ins for the same employee, account and date.
      const bad =
        total !== checks.length ||
        new Set(
          checks.map((t) =>
            [t.employee_id, t.account_id, t.assessment_date].join("/"),
          ),
        ).size !== total
          ? "Invalid check-ins"
          : undefined;
      counts.forEach((v, i) =>
        put("traffic" + i, percentage(v, total), total, cd, bad),
      );
      // Compare against Okay check-ins for the same employee and account exactly one week earlier.
      const matched = checks.filter((t) =>
        traffic.some(
          (p) =>
            p.account_id === t.account_id &&
            p.employee_id === t.employee_id &&
            p.assessment_date === shift(t.assessment_date, -7) &&
            p.value === "Okay",
        ),
      );
      put(
        "transitions",
        percentage(
          matched.filter((r) => r.value === "Shaky").length,
          matched.length,
        ),
        matched.length,
        matched.map((t) => t.assessment_date),
        bad,
      );
      // Track company exits separately from account and line-of-business moves.
      const departures = events.filter((r) => within(r.separation_date));
      const exits = departures.filter((r) => r.exit_scope === "company");
      const ed = exits.map((e) => e.separation_date);
      put("offboard", exits.length, exits.length, ed);
      const moves = departures.filter((r) =>
        ["account", "lob"].includes(String(r.exit_scope)),
      );
      put(
        "moves",
        moves.length,
        moves.length,
        moves.map((r) => r.separation_date),
      );
      for (const reason of ["AWOL", "RESIGNED", "TERMINATED"])
        put(
          reason,
          percentage(
            exits.filter((e) => e.reason === reason).length,
            exits.length,
          ),
          exits.length,
          ed,
        );
      // Missing hire dates affect both hiring totals and the tenure distribution.
      const hires = d.roster.filter((e) => within(e.hire_date));
      const incomplete =
        missing > d.roster.length * 0.1 ? "Incomplete hire history" : undefined;
      put(
        "hires",
        hires.length,
        hires.length,
        hires.map((e) => e.hire_date),
        incomplete,
      );
      const dated = active.filter((e) => e.hire_date);
      put(
        "tenure",
        percentage(
          dated.filter((e) => String(e.hire_date) > shift(end, -90)).length,
          dated.length,
        ),
        dated.length,
        [end],
        incomplete,
      );
      results.get("tenure")!.breakdown = [
        [0, 89],
        [90, 364],
        [365, 36500],
      ].map(([lo, hi]) => ({
        label: lo + "–" + hi + " days",
        n: dated.length,
        value:
          percentage(
            dated.filter(
              (e) =>
                String(e.hire_date) >= shift(end, -hi) &&
                String(e.hire_date) <= shift(end, -lo),
            ).length,
            dated.length,
          ) ?? 0,
      }));
      put("employees", d.roster.length, d.roster.length, [end]);
      put("active", active.length, active.length, [end]);
      // Account attrition includes moves out of the account. Organization attrition counts company exits only.
      const n = account
        ? active.filter((e) => roster.has(Number(e.id))).length
        : active.length;
      const losses = exits.length + (account ? moves.length : 0);
      put(
        "attrition",
        percentage(losses, n + losses),
        n + losses,
        departures.map((e) => e.separation_date),
        !n || !losses ? "Insufficient exit or roster evidence" : undefined,
      );
      // Select training cohorts by batch end date and count outcomes recorded by the cutoff.
      const closed = new Map(
        d.batches
          .filter((b) => within(b.ends_on))
          .map((b) => [b.batch_id, b.ends_on]),
      );
      const cohort = enrollments.filter(
        (t) => closed.has(t.batch_id) && t.status !== "UNKNOWN",
      );
      for (const [name, col] of [
        ["completion", "completed_on"],
        ["endorsement", "endorsed_on"],
      ]) {
        const recorded = cohort.filter((t) => t[col] && String(t[col]) <= end);
        put(
          name,
          percentage(recorded.length, cohort.length),
          cohort.length,
          cohort.map((t) => closed.get(t.batch_id)),
          !recorded.length ? "No recorded outcome dates" : undefined,
        );
        // Include only sufficiently large batches with numeric identifiers in the supporting evidence.
        results.get(name)!.breakdown = [...closed.keys()]
          .flatMap((id) => {
            const group = cohort.filter((t) => t.batch_id === id);
            if (group.length < 10 || !Number.isSafeInteger(id)) return [];
            const value = percentage(
              recorded.filter((t) => t.batch_id === id).length,
              group.length,
            );
            return value
              ? [{ label: "Batch " + id, n: group.length, value }]
              : [];
          })
          .slice(0, 6);
      }
      // Use session dates to place trainee attendance in its reporting window.
      const sessions = trainee.filter(
        (r) =>
          within(session.get(r.session_id)) &&
          ["PRESENT", "ABSENT"].includes(String(r.status)),
      );
      put(
        "trainee_att",
        percentage(
          sessions.filter((r) => r.status === "PRESENT").length,
          sessions.length,
        ),
        sessions.length,
        sessions.map((t) => session.get(t.session_id)),
        new Set(sessions.map((t) => t.enrollment_id + "/" + t.session_id))
          .size === sessions.length
          ? undefined
          : "Duplicate training attendance",
      );
      // Accept only explicitly percentage-based ratings before checking their range.
      const ratings = tests.filter(
        (t) =>
          within(t.assessed_on) &&
          t.assessment_type === "PERCENTAGE" &&
          /^\d+(\.\d+)?$/.test(String(t.rating)),
      );
      put(
        "assessment",
        average(ratings.map((t) => Number(t.rating))),
        ratings.length,
        ratings.map((t) => t.assessed_on),
        ratings.some((t) => Number(t.rating) > 100)
          ? "Invalid rating"
          : undefined,
      );
      return results;
    }
    for (const m of metrics.filter((m) => m.scope === scope)) {
      const live = m.key === "qa_today",
        snapshot = ["employees", "active", "tenure", "attrition"].includes(
          m.key,
        );
      // Live and snapshot metrics include today. Attendance allows two days for shifts to close.
      const end = shift(
        today,
        live || snapshot ? 0 : m.domain === "Attendance" ? -2 : -1,
      );
      const get = (date: string) =>
        window(shift(date, 1 - m.days), date, live).get(m.key)!;
      // Compare intraday results with the same weekday last week and other metrics with the preceding window.
      const now = get(end),
        base = get(shift(end, live ? -7 : -m.days));
      if (!now || !base) throw Error("unregistered calculation");
      if (
        (m.key === "coverage" && coverageUnavailable) ||
        (["active", "employees", "attrition"].includes(m.key) &&
          !d.roster.length)
      )
        now.problem = "Required roster unavailable";
      // The service must supply an actual archived roster before it can compare snapshot metrics.
      if (snapshot) base.problem = "Requires archived roster snapshot";
      // Daily readings support trend detection. Nine prior weeks calibrate the weekly threshold.
      const trend =
        m.days === 7 && !snapshot
          ? Array.from(
              { length: 7 },
              (_, i) =>
                window(shift(end, i - 6), shift(end, i - 6)).get(m.key)!,
            )
          : [];
      const history =
        m.days === 7 && !snapshot
          ? Array.from({ length: 9 }, (_, i) => get(shift(end, -7 * (i + 1))))
          : [];
      evidence.push({
        metric: { ...m, threshold: historicalFloor(m, history) },
        now,
        base,
        trend,
      });
    }
  }
  return { evidence, warnings: [...warnings] };
}
