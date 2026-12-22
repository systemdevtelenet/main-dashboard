import type { SupabaseClient } from "@supabase/supabase-js";
import type { Sources } from "./report";

// Account breakdowns and traffic checks cover client accounts only.
export const clientCodes = ["BF", "COVA", "DFT", "FLEET", "FLEXAR", "JS", "RM"];

type Page = PromiseLike<{
  data: unknown;
  error: unknown;
  count: number | null;
}>;
// Supabase ranges are inclusive. Advance by the number received and verify the exact total.
export async function pages<T>(
  read: (from: number, to: number) => Page,
): Promise<T[]> {
  const result: T[] = [];
  for (;;) {
    const { data, error, count } = await read(
      result.length,
      result.length + 999,
    );
    if (error || !Array.isArray(data) || count === null)
      throw new Error("Report query unavailable");
    result.push(...(data as T[]));
    if (result.length === count) return result;
    if (!data.length || result.length > count)
      throw new Error("Report changed while reading");
  }
}

export async function readSources(
  db: SupabaseClient,
  start: string,
  end: string,
  today: string,
): Promise<Sources> {
  const exact = { count: "exact" as const };
  const accountQuery = pages<Sources["accounts"][number]>((a, b) =>
    db
      .from("accounts")
      .select("account_id,account_code,is_active", exact)
      .in("account_code", clientCodes)
      .order("account_id")
      .range(a, b),
  );
  // Share the assignment read between report calculations and the account traffic requests.
  const assignmentQuery = pages<Sources["assignments"][number]>((a, b) =>
    db
      .from("employee_assignments")
      .select("employee_id,account_id,effective_from,effective_to", exact)
      .order("assignment_id")
      .range(a, b),
  );
  // Fetch report inputs together. Roster reconstruction also needs events outside the selected window.
  const [
    accounts,
    employees,
    assignments,
    events,
    attendance,
    training,
    evaluations,
    history,
    traffic,
  ] = await Promise.all([
    accountQuery,
    pages<Sources["employees"][number]>((a, b) =>
      db
        .from("employees")
        .select("id,hire_date,status:status_id(status_name)", exact)
        .order("id")
        .range(a, b),
    ),
    assignmentQuery,
    pages<Sources["events"][number]>((a, b) =>
      db
        .from("operation_system_attrition_events")
        .select(
          "employee_id,reason,exit_scope,separation_date,from_account_id",
          exact,
        )
        .lte("separation_date", today)
        .order("id")
        .range(a, b),
    ),
    pages<Sources["attendance"][number]>((a, b) =>
      db
        .from("attendance_logs")
        .select("workforce_employee_id,attendance_date,status", exact)
        .gte("attendance_date", start)
        .lte("attendance_date", end)
        .order("id")
        .range(a, b),
    ),
    pages<Sources["training"][number]>((a, b) =>
      db
        .schema("training_hub_system")
        .from("trainee_enrollments")
        .select(
          "trainee_id,enrolled_at,archived_at,status,started_on,batch:batch_id(starts_on)",
          exact,
        )
        .order("enrollment_id")
        .range(a, b),
    ),
    pages<Sources["evaluations"][number]>((a, b) =>
      db
        .schema("qa_system")
        .from("evaluations")
        .select("evaluation_date,account_id,qa_score", exact)
        .gte("evaluation_date", start)
        .lte("evaluation_date", end)
        .not("qa_score", "is", null)
        .order("evaluation_id")
        .range(a, b),
    ),
    // The current roster already includes today's status. Past cutoffs need the change history.
    end === today
      ? []
      : pages<Sources["history"][number]>((a, b) =>
          db
            .from("employee_separation_history")
            .select("employee_id,effective_date,from_status,to_status", exact)
            .lte("effective_date", today)
            .order("effective_date")
            .order("history_id")
            .range(a, b),
        ),
    accountQuery.then((rows) =>
      readTraffic(db, rows, assignmentQuery, start, end),
    ),
  ]);
  return {
    accounts,
    employees,
    assignments,
    events,
    attendance,
    training,
    evaluations,
    history,
    traffic,
  };
}

// The weekly dashboard RPC only exposes one account snapshot and 12 weeks.
// Read saved assessments for the exact window, without selecting remarks.
export async function readTraffic(
  db: SupabaseClient,
  accounts: Sources["accounts"],
  assignmentQuery: Promise<Sources["assignments"]>,
  start: string,
  end: string,
) {
  const assignments = await assignmentQuery;
  // The traffic RPC expects an exclusive upper bound, while the dashboard includes the final day.
  const exclusiveEnd = new Date(Date.parse(end) + 86400000)
    .toISOString()
    .slice(0, 10);
  const groups = await Promise.all(
    accounts.map(async ({ account_id }) => {
      // Send each assigned employee once per account, even when assignments repeat.
      const ids = [
        ...new Set(
          assignments
            .filter((a) => a.account_id === account_id)
            .map((a) => a.employee_id),
        ),
      ];
      if (!ids.length) return [];
      const entries = await pages<
        Omit<Sources["traffic"][number], "account_id">
      >((a, b) =>
        db
          .rpc(
            "get_account_traffic_light_entries",
            {
              p_account_id: account_id,
              p_month_start: start,
              p_month_end: exclusiveEnd,
              p_employee_ids: ids,
            },
            { count: "exact" },
          )
          .select("employee_id,assessment_date,value")
          .order("assessment_date")
          .order("employee_id")
          .range(a, b),
      );
      // Restore the account key before combining the per-account results.
      return entries.map((entry) => ({ ...entry, account_id }));
    }),
  );
  return groups.flat();
}
