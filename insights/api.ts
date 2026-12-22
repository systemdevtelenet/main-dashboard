import { displayFinding } from "./presentation";
import type { SQL } from "./db";
import type { Finding } from "./engine";
import { scopes } from "./metrics";
import { z } from "zod";

// The client tracks monitoring, analysis and publication separately because each can finish at a different time.
export type Briefing = {
  onDemand?: boolean;
  status: string;
  checked: string | null;
  analyzed: string | null;
  published: string | null;
  warnings: string[];
  active: Finding[];
  top: Finding[];
  pending: number;
  eligible: number;
  review?: "waiting" | "completed" | "failed";
};
const headers = { "Cache-Control": "private, no-store" };
function send(value: unknown, status = 200) {
  return Response.json(value, { status, headers });
}
// Check every attached comparison against the supported scopes before returning a finding.
function allowed(f: Finding) {
  return (
    scopes.includes(f.evidence.metric.scope) &&
    [...f.related, ...(f.contributors ?? [])].every((r) =>
      scopes.includes(r.metric.scope),
    )
  );
}
export async function serve(
  request: Request,
  path: string[],
  authenticate: () => Promise<string | null>,
  database: () => SQL | null,
  analyze?: () => Promise<Briefing>,
) {
  try {
    // Reject unauthenticated reads and review requests before initializing the database.
    const actor = await authenticate();
    if (!actor) return send({ error: "Unauthorized" }, 401);
    const db = database();
    const route = path.join("/");
    // Manual review requires a same-origin POST and a dedicated request header.
    if (request.method === "POST") {
      if (route !== "reanalyze") return send({}, 404);
      const origin = process.env.APP_ORIGIN || new URL(request.url).origin;
      if (
        request.headers.get("origin") !== origin ||
        request.headers.get("x-insights-review") !== "1"
      )
        return send({}, 403);
    }
    // Reading availability must never start a model request.
    if (!db) {
      if (analyze && request.method === "POST") return send(await analyze());
      if (request.method === "GET" && (route === "briefing" || route === "")) {
        return send({
          onDemand: analyze ? true : undefined,
          status: analyze ? "Ready to analyze" : "Monitoring not configured",
          checked: null,
          analyzed: null,
          published: null,
          warnings: [],
          active: [],
          top: [],
          pending: 0,
          eligible: 0,
        } satisfies Briefing);
      }
      return send({ error: "unconfigured" }, 503);
    }
    if (request.method === "POST") {
      const { ok, requested } = (
        await db.query(
          "select ctnp_ai.request_review($1) ok, now() requested",
          [actor],
        )
      ).rows[0];
      return ok
        ? send({ accepted: true, requested }, 202)
        : send({ accepted: false }, 429);
    }
    // Operational status includes recent activity and usage totals without provider message bodies.
    if (route === "status") {
      const runs = (
        await db.query(
          "select id,started,finished,reason,state,stats,warnings from ctnp_ai.runs order by started desc limit 20",
        )
      ).rows;
      const jobs = (
        await db.query(
          "select event_id,state,due,attempts,finished,error from ctnp_ai.jobs order by due desc limit 50",
        )
      ).rows;
      const requests = (
        await db.query(
          "select started,finished,model,state,tokens,cost,error from ctnp_ai.requests order by started desc limit 50",
        )
      ).rows;
      const usage = (
        await db.query(
          "select state,count(*) requests,sum(tokens) tokens,sum(cost) cost from ctnp_ai.requests where started>=now()-interval '30 days' group by state",
        )
      ).rows;
      const events = (
        await db.query(
          "select state,count(*) total from ctnp_ai.events group by state",
        )
      ).rows;
      return send({ runs, jobs, requests, usage, events });
    }
    // Resolve detail, evidence and history requests from the saved finding version.
    if (route !== "briefing" && route !== "") {
      const [id, detail] = path;
      if (
        !z.uuid().safeParse(id).success ||
        path.length > 2 ||
        (detail && !["history", "evidence"].includes(detail))
      )
        return send({}, 404);
      const item = (
        await db.query<{ issue: string; finding: Finding }>(
          "select issue,finding from ctnp_ai.history where event_id=$1",
          [id],
        )
      ).rows[0];
      if (!item || !allowed(item.finding)) return send({}, 404);
      if (detail === "history")
        return send(
          (
            await db.query<{ finding: Finding }>(
              "select finding from ctnp_ai.history where issue=$1 order by published desc limit 100",
              [item.issue],
            )
          ).rows
            .map((r) => r.finding)
            .filter(allowed)
            .map(displayFinding),
        );
      return send(
        detail === "evidence"
          ? [
              item.finding.evidence,
              ...item.finding.related,
              ...(item.finding.contributors ?? []),
            ]
          : displayFinding(item.finding),
      );
    }
    // The POST only acknowledges a queued review. Follow the manual run
    // and its jobs without waiting for unrelated automatic checks.
    const requested = new URL(request.url).searchParams.get("review");
    let review: Briefing["review"];
    if (requested !== null) {
      if (!z.iso.datetime().safeParse(requested).success) return send({}, 400);
      const result = (
        await db.query<{ state: string; pending: boolean; failed: boolean }>(
          `
        select r.state,
          coalesce(bool_or(j.state in ('pending','processing') and (r.stats->>'aiEnabled')::boolean),false) pending,
          coalesce(bool_or(j.state='failed'),false) failed
        from (select id,state,stats from ctnp_ai.runs
          where started >= $1::timestamptz - interval '4 minutes' and finished >= $1 and 'manual'=any(string_to_array(reason,','))
          order by started desc limit 1) r
        left join ctnp_ai.events e on e.run_id=r.id
        left join ctnp_ai.jobs j on j.event_id=e.id
        group by r.id,r.state`,
          [requested],
        )
      ).rows[0];
      review =
        result?.failed || result?.state === "failed"
          ? "failed"
          : !result || result.pending
            ? "waiting"
            : "completed";
    }
    // Use the most recent successful run for coverage even if a later attempt failed.
    const run = (
      await db.query<{
        finished: string;
        warnings: string[];
        eligible: number;
        fresh: boolean;
        enabled: boolean;
      }>(
        `select finished,warnings,(stats->>'aiEnabled')::boolean enabled,(stats->>'eligible')::int eligible,finished>now()-interval '10 minutes' fresh from ctnp_ai.runs where state='completed' order by started desc limit 1`,
      )
    ).rows[0];
    const state = (
      await db.query<{
        pending: number;
        failed: boolean;
        analyzed: string;
        failure: string | null;
      }>(`select
 (select count(*)::int from ctnp_ai.jobs where state in ('pending','processing')) pending,
 (select state='failed' from ctnp_ai.runs order by started desc limit 1) failed,
 (select max(finished) from ctnp_ai.jobs where state='completed') analyzed,
 (select case when j.state='failed' then coalesce(j.error,'unknown') end
  from ctnp_ai.jobs j join ctnp_ai.events e on e.id=j.event_id
  order by e.detected desc, (j.state='failed') desc, j.error limit 1) failure`)
    ).rows[0];
    // Published rankings and all active findings serve different parts of the dashboard.
    const latest = (
      await db.query<{ body: Finding[]; published: string }>(
        "select body,published from ctnp_ai.briefings order by published desc limit 1",
      )
    ).rows[0];
    const active = (
      await db.query<{ finding: Finding }>(
        "select finding from ctnp_ai.insights where state<>'ARCHIVED' order by priority desc",
      )
    ).rows
      .map((x) => x.finding)
      .filter(allowed)
      .map(displayFinding);
    // Prioritize failed or stale monitoring over normal queue and coverage indicators.
    const payload: Briefing = {
      review,
      status: state.failed
        ? "Check failed"
        : !run
          ? "Awaiting first check"
          : !run.fresh
            ? "Monitoring delayed"
            : !run.enabled
              ? "Monitoring only"
              : state.pending
                ? "Analysis queued"
                : state.failure === "budget"
                  ? "AI budget paused"
                  : state.failure
                    ? "Analysis interrupted"
                    : run.warnings.length
                      ? "Partial coverage"
                      : "Monitoring",
      checked: run?.finished ?? null,
      analyzed: state.analyzed ?? null,
      published: latest?.published ?? null,
      warnings: run?.warnings ?? [],
      eligible: run?.eligible ?? 0,
      pending: state.pending,
      active,
      top: latest?.body.filter(allowed).map(displayFinding) ?? [],
    };
    return send(payload);
  } catch {
    return send({ error: "unavailable" }, 503);
  }
}
