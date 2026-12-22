import { randomUUID } from "node:crypto";
import type { Briefing } from "./api";
import { correlate, detect, hash, type Signal } from "./engine";
import { configure, limitation, org } from "./metrics";
import { overviewIssue, overviewSignal, sameOverview } from "./overview";
import { displayFinding } from "./presentation";
import { groq, reason } from "./reasoning";
import { config, local, type Sample } from "./service";
import { collect, measure } from "./sources";
import type { SupabaseClient } from "@supabase/supabase-js";

// Keep only the last successful decision on this warm instance. Timed cache
// expiry rechecks sources, but does not itself justify another model call.
type ReviewMemory = {
  last?: { signal: Signal; key: string; result: Briefing };
};

// A manual review has no historical snapshots. Use only comparable, verified
// windows and send the highest-ranked event or a routine comparison to Groq.
export async function analyzeSample(
  sample: Sample,
  checked: string,
  call: Parameters<typeof reason>[1],
  memory: ReviewMemory = {},
): Promise<Briefing> {
  const warnings = new Set(sample.warnings);
  const rows = sample.evidence.filter((e) => {
    const problem = limitation(e);
    if (
      problem &&
      e.metric.scope === "Organization" &&
      problem !== "Requires archived roster snapshot"
    )
      warnings.add(e.metric.label + " · " + problem.toLowerCase());
    return !problem;
  });
  const events = rows
    .map((e) => detect(e, undefined, checked))
    .filter((s): s is Signal => s !== null);
  correlate(events, checked);
  events.sort((a, b) => b.priority - a.priority);
  const prior = memory.last;
  const routine =
    prior?.signal.issue === overviewIssue ? prior.signal : undefined;
  const signal =
    events[0] ?? (rows.length ? overviewSignal(rows, checked, routine) : null);
  const current = {
    status: !rows.length
      ? "Insufficient data"
      : warnings.size
        ? "Partial coverage"
        : "On demand",
    checked,
    eligible: rows.length,
    warnings: [...warnings],
  };
  // Only comparable accounts can inform an organization alert. An unrelated
  // correction elsewhere on the dashboard must not replay the same alert.
  const peers =
    events[0]?.evidence.metric.scope === org
      ? rows
          .filter(
            (e) =>
              e.metric.key === events[0].evidence.metric.key &&
              e.metric.scope !== org,
          )
          .sort((a, b) => a.metric.scope.localeCompare(b.metric.scope))
      : [];
  const key = events.length
    ? hash([{ ...events[0], detected: undefined }, peers])
    : "";
  if (
    prior &&
    signal &&
    (events.length
      ? key === prior.key
      : routine && sameOverview(signal, routine))
  ) {
    return { ...prior.result, ...current };
  }
  const findings = signal
    ? await reason(
        [{ id: randomUUID(), signal, peers, history: [] }],
        call,
        checked,
      )
    : [];
  const analyzed = signal ? new Date().toISOString() : null;
  const top = findings.map(displayFinding);
  const result: Briefing = {
    ...current,
    onDemand: true,
    analyzed,
    published: top.length ? analyzed : null,
    pending: 0,
    top,
    active: top,
  };
  memory.last =
    signal && top.length
      ? { signal: structuredClone(signal), key, result }
      : undefined;
  return result;
}

// Coalesce simultaneous requests across authorized executives on this instance.
// Cold starts have no prior result. Do not persist source rows or failed requests.
export function reuseReview(run: () => Promise<Briefing>) {
  let pending: Promise<Briefing> | undefined;
  let expires = 0;
  return () => {
    if (!pending || Date.now() >= expires) {
      expires = Date.now() + 300_000;
      pending = run().catch((error) => {
        pending = undefined;
        throw error;
      });
    }
    return pending;
  };
}

export function manualReview(database: () => SupabaseClient) {
  const memory: ReviewMemory = {};
  return reuseReview(async () => {
    const model = process.env.INSIGHTS_LOCAL_MODEL?.trim();
    if (!model) throw Error("model");
    const settings = config.parse({ model });
    const checked = new Date().toISOString();
    const { day, clock } = local(checked, settings);
    const source = await collect(database(), day, true, false);
    const sample = measure(source, configure(), day, clock, settings.zone);
    return analyzeSample(
      sample,
      checked,
      async (messages) => {
        if (Buffer.byteLength(JSON.stringify(messages)) > settings.input)
          throw Error("context_limit");
        return (await groq(messages, model, settings.output)).output;
      },
      memory,
    );
  });
}
