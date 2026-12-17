// Keep the detailed warnings in the API and summarize their scope for the dashboard.
const areas = [
  ["training", /trainee|training|assessment|endorsement/i],
  [
    "attendance",
    /attendance rate|attendance records|attendance_logs|work schedules|employee_work_schedules|absences|lateness|undertime/i,
  ],
  [
    "workforce",
    /employee records|employees|employee directory|employee_assignments|account assignments|movement records|resigned|awol|terminated|attrition|onboarding|offboarding|workforce|account mappings/i,
  ],
  [
    "operations",
    /traffic|check-ins|okay|shaky|exit statuses|account departures/i,
  ],
  ["QA", /\bqa\b|evaluation|benchmark/i],
] as const;

export function coverageSummary(warnings: string[]) {
  if (!warnings.length) return "";
  // Collapse repeated warnings into a single mention of each affected reporting area.
  const affected = new Set(
    warnings.map(
      (warning) =>
        areas.find(([, pattern]) => pattern.test(warning))?.[0] ??
        "other sources",
    ),
  );
  // Keep the message generic if no warning identifies a known source.
  if (affected.size === 1 && affected.has("other sources")) {
    return "Some data could not be verified.";
  }
  const list = new Intl.ListFormat("en", { type: "conjunction" }).format(
    affected,
  );
  return `Data gaps limited the review of ${list}.`;
}
