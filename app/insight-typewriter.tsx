import { percent, type Report } from "./data/report";

// Build the discussion panel's rule-based answers from the currently selected report.
export function observations(r: Report) {
  const checked = r.accounts.reduce((n, a) => n + a.checks, 0);
  const worked = r.attendance.reduce((n, a) => n + a.count, 0);
  return {
    workforce: `${r.estimated ? "Estimated roster" : "Roster"} as of ${r.end} · ${r.active} of ${r.total} employees active, with ${r.trainees} distinct trainee${r.trainees === 1 ? "" : "s"}.`,
    quality: r.scored
      ? `Average QA was ${percent(r.qa)} across ${r.scored.toLocaleString("en-US")} scored evaluation${r.scored === 1 ? "" : "s"} from ${r.start} to ${r.end}.`
      : "No scored evaluations were recorded for this period.",
    retention: `${r.exitCount} company exit${r.exitCount === 1 ? " was" : "s were"} recorded from ${r.start} to ${r.end}. The ${r.estimated ? "estimated " : ""}exit rate is ${percent(r.attrition)}.`,
    attendance: worked
      ? `${worked.toLocaleString("en-US")} employee-days were logged from ${r.start} to ${r.end}, including rest days.`
      : "No attendance logs are available for this period.",
    traffic: `${checked} check-in${checked === 1 ? " was" : "s were"} recorded from ${r.start} to ${r.end}.`,
  };
}
