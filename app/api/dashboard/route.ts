import { discussionSnapshot } from "../../../insights/discussion";
import { currentExecutive } from "../../auth/access";
import { serverDatabase } from "../../data/client";
import { readSources } from "../../data/source";
import {
  buildReport,
  manilaDay,
  periods,
  isAnnual,
  yearOptions,
  shiftMonth,
  windowFor,
  type Period,
} from "../../data/report";

const headers = { "Cache-Control": "private, no-store" };
export async function GET(request: Request) {
  if (!(await currentExecutive()))
    return new Response(null, { status: 401, headers });
  const params = new URL(request.url).searchParams;
  const today = manilaDay();
  const current = today.slice(0, 7);
  const month = params.get("month") || current;
  const period = (params.get("period") || "Monthly") as Period;
  // Validate the reporting interval against the same month and year limits as the dashboard.
  if (
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ||
    month > current ||
    !periods.includes(period) ||
    (isAnnual(period)
      ? Number(month.slice(0, 4)) <= Number(current.slice(0, 4)) - yearOptions
      : month < shiftMonth(current, -11))
  )
    return new Response(null, { status: 400, headers });
  const { start, end } = windowFor(month, today, period);
  try {
    // Aggregate the source rows on the server before returning the report.
    const source = await readSources(serverDatabase(), start, end, today);
    const report = buildReport(source, today, month, period);
    return Response.json(
      { ...report, discussion: discussionSnapshot(report, source) },
      {
        headers,
      },
    );
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
