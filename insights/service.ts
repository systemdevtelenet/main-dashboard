import { randomUUID } from "node:crypto";
import { z } from "zod";
import { type Store, type SQL } from "./db";
import {
  configure,
  limitation,
  overrides,
  registry,
  shift,
  type Evidence,
  type Metric,
} from "./metrics";
import {
  correlate,
  detect,
  defaultWeights,
  hash,
  issueKey,
  order,
  type Signal,
  type Finding,
} from "./engine";
import { overviewIssue, overviewKey, overviewSignal, sameOverview } from "./overview";
import { reason, type Completion, type Context } from "./reasoning";
// Validate worker settings once so scheduling, ranking and provider budgets share the same defaults.
export const config = z
  .object({
    zone: z.string().default("Asia/Manila"),
    daily: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .default("08:00"),
    close: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .default("23:59"),
    weekly: z.number().int().min(0).max(6).default(1),
    debounce: z.number().min(0).default(120),
    cooldown: z.number().min(0).default(900),
    attempts: z.number().int().min(1).max(6).default(3),
    dailyTokens: z.number().int().nonnegative().default(50000),
    monthlyTokens: z.number().int().nonnegative().default(500000),
    input: z.number().int().positive().default(24000),
    output: z.number().int().positive().default(1500),
    model: z.string().default(""),
    strongModel: z.string().default(""),
    prices: z
      .record(
        z.string(),
        z.tuple([z.number().nonnegative(), z.number().nonnegative()]),
      )
      .default({}),
    tuning: z.record(z.string(), overrides).default({}),
    weights: z
      .object({
        impact: z.number(),
        urgency: z.number(),
        magnitude: z.number(),
        cross: z.number(),
        novelty: z.number(),
      })
      .refine(
        (w) =>
          Object.values(w).every((n) => n >= 0) &&
          Object.values(w).reduce((a, b) => a + b) === 100,
      )
      .default(defaultWeights),
  })
  .strict();
export type Config = z.infer<typeof config>;
// Use the configured business time zone for both schedule boundaries and snapshot dates.
export function local(at: string, c: Config) {
  const stamp = new Intl.DateTimeFormat("sv-SE", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: c.zone,
  }).format(new Date(at));
  return { day: stamp.slice(0, 10), clock: stamp.slice(11, 16) };
}
const add = (at: string, seconds: number) =>
  new Date(Date.parse(at) + seconds * 1000).toISOString();
const stringify = JSON.stringify;
// Serialize worker decisions inside the transaction that commits them.
const lock = async (tx: SQL) => {
  await tx.query("select pg_advisory_xact_lock(98901423)");
};
export type Sample = { evidence: Evidence[]; warnings: string[] };
export type Reader = (
  metrics: Metric[],
  day: string,
  clock: string,
  full: boolean,
) => Promise<Sample>;
// Combine calendar boundaries crossed since the last successful check into one set of run tags.
export function schedule(at: string, previous: string | undefined, c: Config) {
  const { day, clock } = local(at, c),
    prior = previous ? local(previous, c) : null;
  const due = ["monitor"];
  if (
    !prior ||
    prior.day !== day ||
    prior.clock.slice(0, 2) !== clock.slice(0, 2)
  )
    due.push("hourly");
  for (const [tag, time] of [
    ["daily", c.daily],
    ["close", c.close],
  ]) {
    if (
      (clock >= time && (!prior || prior.day !== day || prior.clock < time)) ||
      (prior && prior.day !== day && prior.clock < time && clock < time)
    )
      due.push(tag);
  }
  if (due.includes("daily") && new Date(day).getUTCDay() === c.weekly)
    due.push("weekly");
  if (!prior || prior.day.slice(0, 7) !== day.slice(0, 7)) due.push("monthly");
  return due;
}
// Claim a monitoring run before reading sources so competing workers can see work in progress.
async function begin(db: Store, c: Config, at: string, force: boolean) {
  return db.transaction(async (tx) => {
    await lock(tx);
    const { rows } = await tx.query<{ started: Date; state: string }>(
      "select started,state from ctnp_ai.runs order by started desc limit 1",
    );
    const last = rows[0],
      elapsed = last
        ? (Date.parse(at) - new Date(last.started).getTime()) / 1000
        : Infinity;
    // A recent in-progress run retains its lease. Older attempts can be marked failed.
    if (last?.state === "processing" && elapsed < 240) return;
    // Manual requests are immediately eligible. Change notifications wait for the debounce interval.
    const wake = await tx.query<{ kind: string }>(
      "select kind from ctnp_ai.wakeups where kind='manual' or requested <= $1::timestamptz",
      [add(at, -c.debounce)],
    );
    const previous = (
      await tx.query<{ started: Date }>(
        "select started from ctnp_ai.runs where state='completed' order by started desc limit 1",
      )
    ).rows[0]?.started;
    const due = schedule(
      at,
      previous ? new Date(previous).toISOString() : undefined,
      c,
    );
    // Ordinary monitoring waits five minutes unless a wakeup, forced run or scheduled review is due.
    if (
      !force &&
      !wake.rows.length &&
      elapsed < 300 &&
      (due.length === 1 || last?.state === "failed")
    )
      return;
    // Consume the selected wakeups in the same transaction that records the new run.
    if (wake.rows.length)
      await tx.query("delete from ctnp_ai.wakeups where kind=any($1::text[])", [
        wake.rows.map((w) => w.kind),
      ]);
    await tx.query(
      "update ctnp_ai.runs set state='failed',finished=$1 where state='processing'",
      [at],
    );
    const id = randomUUID(),
      tags = [...due, ...wake.rows.map((w) => w.kind)];
    await tx.query(
      "insert into ctnp_ai.runs(id,started,state,reason) values($1,$2,'processing',$3)",
      [id, at, tags.join(",")],
    );
    return { id, tags };
  });
}
// Rebuild the visible briefing from active findings while accounting for the previous ordering.
async function publish(tx: SQL, at: string, reason: string, c: Config) {
  const last =
    (
      await tx.query<{ body: Finding[] }>(
        "select body from ctnp_ai.briefings order by published desc limit 1",
      )
    ).rows[0]?.body ?? [];
  const all = (
    await tx.query<{ finding: Finding }>(
      "select finding from ctnp_ai.insights where state<>'ARCHIVED'",
    )
  ).rows.map((r) => r.finding);
  const ranked = order(
    all,
    last.map((f) => f.issue),
    at,
    c.weights,
  );
  const changed = ranked.filter(
    (f) => all.find((x) => x.issue === f.issue)?.priority !== f.priority,
  );
  // Persist priority changes in both the sortable column and the serialized finding.
  if (changed.length)
    await tx.query(
      `update ctnp_ai.insights i set previous_priority=i.priority,priority=p.score,
    finding=jsonb_set(i.finding,'{priority}',to_jsonb(p.score))
    from jsonb_to_recordset($1::jsonb) as p(issue text,score int)
    where i.issue=p.issue and i.priority<>p.score`,
      [stringify(changed.map((f) => ({ issue: f.issue, score: f.priority })))],
    );
  // Surface distinct developments before repeated views of one change.
  const families: Record<string, string> = {
    absence: "attendance",
    attendance: "attendance",
    traffic0: "traffic",
    traffic1: "traffic",
    traffic2: "traffic",
    qa_today: "qa",
    qa: "qa",
  };
  const seen = new Set<string>();
  const visible = ranked.filter((r) => {
    const key = r.evidence.metric.key;
    const family = (families[key] ?? key) + "/" + r.evidence.metric.scope;
    if (!r.critical && (seen.has(family) || seen.size >= 5)) return false;
    seen.add(family);
    return true;
  });
  const ids = (list: Finding[]) => list.map((f) => f.id);
  // Avoid publishing a duplicate briefing when the visible versions and their order are unchanged.
  if (stringify(ids(last)) === stringify(ids(visible))) return;
  await tx.query(
    "insert into ctnp_ai.briefings(id,published,reason,body) values($1,$2,$3,$4)",
    [randomUUID(), at, reason, stringify(visible)],
  );
}
export async function monitor(
  db: Store,
  c: Config,
  at: string,
  read: Reader,
  force = false,
) {
  const run = await begin(db, c, at, force);
  if (!run) return;
  const { day, clock } = local(at, c);
  try {
    const definitions = configure(c.tuning);
    // Read sources outside the write transaction so network latency does not hold the worker lock.
    const sample = await read(definitions, day, clock, run.tags.length > 1);
    return await db.transaction(async (tx) => {
      await lock(tx);
      // A slow collector may have lost its lease while fetching the sample.
      if (
        !(
          await tx.query(
            "select id from ctnp_ai.runs where id=$1 and state='processing' for update",
            [run.id],
          )
        ).rows.length
      )
        return;
      // Compare against published findings and the latest queued or unsuccessful attempt for each issue.
      const previous = new Map(
        (
          await tx.query<{ issue: string; finding: Finding }>(
            "select issue,finding from ctnp_ai.insights",
          )
        ).rows.map((r) => [r.issue, r.finding]),
      );
      const pending = new Map(
        (
          await tx.query<{
            issue: string;
            id: string;
            evidence: Signal;
            state: string;
            detected: Date;
            budgetRetry: boolean;
          }>(
            `select latest.*, j.error='budget' and j.due <= $2 as "budgetRetry"
             from (select distinct on(issue) id,issue,evidence,state,detected
                   from ctnp_ai.events order by issue,detected desc) latest
             left join ctnp_ai.jobs j on j.event_id=latest.id
             where latest.state in ('pending','processing','failed','withheld','superseded') or issue=$1`,
            [overviewIssue, at],
          )
        ).rows.map((r) => [r.issue, r]),
      );
      // Index archived readings by issue and day for comparisons that require past roster snapshots.
      const history = new Map(
        (
          await tx.query<{ metric: string; observation: Evidence }>(
            "select metric,observation from ctnp_ai.snapshots where day=any($1::date[])",
            [[shift(day, -7), shift(day, -30)]],
          )
        ).rows.map((r) => [
          r.metric + r.observation.now.end,
          r.observation.now,
        ]),
      );
      const limits: Record<string, string> = {},
        signals: Signal[] = [],
        snapshots: Evidence[] = [];
      let duplicates = 0;
      const warning = new Set(sample.warnings);
      for (const e of sample.evidence) {
        const key = issueKey(e),
          prev = previous.get(key),
          queued =
            pending.get(key)?.state === "superseded"
              ? undefined
              : pending.get(key);
        // Ordinary checks respect each metric's frequency. Additional review tags bypass that filter.
        if (
          e.metric.frequency > 5 &&
          run.tags.length === 1 &&
          (Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3))) %
            e.metric.frequency >=
            5
        )
          continue;
        // Replace the placeholder baseline only when the matching historical observation exists.
        if (e.base.problem === "Requires archived roster snapshot")
          e.base = history.get(key + e.base.end) ?? e.base;
        snapshots.push(e);
        const problem = limitation(e);
        // Store each limitation for diagnostics and surface selected warnings in the briefing.
        if (problem) {
          limits[key] = problem;
          if (prev && prev.state !== "ARCHIVED")
            warning.add(
              e.metric.scope +
                " · " +
                e.metric.label +
                " could not be rechecked. " +
                problem +
                ".",
            );
          if (
            e.metric.scope === "Organization" &&
            [
              "Stale or invalid dates",
              "Missing data",
              "Duplicate employee-days",
            ].includes(problem)
          )
            warning.add(e.metric.label + " · " + problem.toLowerCase());
        }
        const signal = problem ? null : detect(e, prev, at);
        if (!problem && prev)
          await tx.query(
            "update ctnp_ai.insights set last_seen=$1 where issue=$2",
            [at, key],
          );
        // Reuse matching queued work or retire the old job when its evidence is no longer current.
        if (
          queued &&
          (!signal || !["failed", "withheld"].includes(queued.state))
        ) {
          if (
            signal &&
            queued.evidence.state === signal.state &&
            queued.evidence.critical === signal.critical &&
            queued.evidence.favorable === signal.favorable &&
            Math.abs(queued.evidence.evidence.now.value! - e.now.value!) <
              e.metric.threshold * 0.5 &&
            queued.evidence.evidence.now.end === e.now.end
          ) {
            duplicates++;
            continue;
          }
          await supersede(tx, key);
        }
        if (!signal) continue;
        // A manual review can reconsider a failed or withheld alert even without a material change.
        if (
          queued &&
          ["failed", "withheld"].includes(queued.state) &&
          !queued.budgetRetry &&
          !run.tags.includes("manual") &&
          queued.evidence.evidence.now.end === e.now.end &&
          Math.abs(queued.evidence.evidence.now.value! - e.now.value!) <
            e.metric.threshold &&
          (!signal.critical || queued.evidence.critical)
        ) {
          duplicates++;
          continue;
        }
        signals.push(signal);
      }
      // Keep the latest observation per metric and business day for future baselines.
      if (snapshots.length)
        await tx.query(
          `insert into ctnp_ai.snapshots(metric,day,run_id,observation)
 select v->'metric'->>'key'||'/'||(v->'metric'->>'scope'),$1,$2,v from jsonb_array_elements($3::jsonb) v
 on conflict(metric,day) do update set observation=excluded.observation,run_id=excluded.run_id`,
          [day, run.id, stringify(snapshots)],
        );
      // Keep disabled or disconnected scopes out of the analysis queue.
      const eligibleKeys = new Set(sample.evidence.map(issueKey));
      for (const [key, event] of pending)
        if (
          ["pending", "processing"].includes(event.state) &&
          key !== overviewIssue &&
          !eligibleKeys.has(key)
        )
          await supersede(tx, key);
      correlate(signals, at, c.weights);
      // Routine comparisons come from this run's validated snapshots and share a separate queue entry.
      const lastOverview = pending.get(overviewIssue);
      const candidates = snapshots.filter((e) => !limits[issueKey(e)]);
      const canReview =
        process.env.INSIGHTS_AI_ENABLED === "true" &&
        candidates.length &&
        !signals.length &&
        ![...pending.values()].some(
          (p) =>
            p.issue !== overviewIssue &&
            ["pending", "processing"].includes(p.state),
        ) &&
        ![...previous.values()].some(
          (f) => f.issue !== overviewIssue && f.state !== "ARCHIVED",
        );
      const reviewed =
        lastOverview?.state === "published" &&
        previous.get(overviewIssue)?.state !== "ARCHIVED"
          ? lastOverview.evidence
          : undefined;
      const overview = canReview
        ? overviewSignal(candidates, at, reviewed)
        : null;
      // Compare the provider inputs with the last overview before scheduling another request.
      const same =
        overview &&
        lastOverview &&
        lastOverview.state !== "superseded" &&
        !(
          lastOverview.state === "published" &&
          previous.get(overviewIssue)?.state === "ARCHIVED"
        ) &&
        (reviewed
          ? sameOverview(overview, reviewed)
          : overviewKey(overview) === overviewKey(lastOverview.evidence));
      const retry =
        lastOverview &&
        (run.tags.includes("manual") || lastOverview.budgetRetry) &&
        ["failed", "withheld"].includes(lastOverview.state);
      // Withdraw obsolete work and remove the old overview from the briefing before replacing it.
      if (!same || retry) {
        if (
          lastOverview &&
          ["pending", "processing"].includes(lastOverview.state)
        )
          await supersede(tx, overviewIssue);
        const prior = previous.get(overviewIssue);
        if (prior && prior.state !== "ARCHIVED") {
          await tx.query(
            "update ctnp_ai.insights set state='ARCHIVED',finding=jsonb_set(finding,'{state}',to_jsonb('ARCHIVED'::text)) where issue=$1",
            [overviewIssue],
          );
          await publish(tx, at, "overview expired", c);
        }
        if (overview) signals.push(overview);
      }
      let created = 0;
      for (const s of signals) {
        const prior = previous.get(s.issue);
        // Include the previous event identity so a recurring issue can produce a new version.
        const key =
          s.issue === overviewIssue
            ? hash([overviewKey(s), lastOverview?.id])
            : hash([
                s.issue,
                s.evidence.now.end,
                s.state,
                s.critical,
                s.evidence.now.value,
                s.evidence.base.value,
                prior?.id,
                pending.get(s.issue)?.id,
                run.tags.includes("manual") ? run.id : null,
              ]);
        const id = randomUUID();
        // Let the unique fingerprint resolve duplicate event inserts before creating a job.
        const createdRow = await tx.query(
          "insert into ctnp_ai.events(id,issue,fingerprint,detected,run_id,evidence,state,priority) values($1,$2,$3,$4,$5,$6,'pending',$7) on conflict(fingerprint) do nothing returning id",
          [id, s.issue, key, at, run.id, stringify(s), s.priority],
        );
        if (!createdRow.rows.length) {
          duplicates++;
          continue;
        }
        const urgent =
          s.critical ||
          (s.state === "WORSENING" &&
            prior &&
            Math.abs(s.evidence.now.value! - prior.evidence.now.value!) >=
              2 * s.evidence.metric.threshold);
        // Urgent alerts and routine overviews run immediately. Other jobs also observe the prior analysis cooldown.
        const due =
          urgent || s.issue === overviewIssue
            ? at
            : [
                run.tags.includes("change") ? at : add(at, c.debounce),
                prior ? add(prior.analyzed, c.cooldown) : at,
              ]
                .sort()
                .at(-1);
        await tx.query(
          "insert into ctnp_ai.jobs(event_id,state,due,priority) values($1,'pending',$2,$3)",
          [id, due, s.priority],
        );
        created++;
      }
      // Extended reviews age out resolved or non-adverse findings and record the active metric settings.
      if (run.tags.length > 1) {
        await tx.query(
          "update ctnp_ai.insights set state='ARCHIVED',finding=jsonb_set(finding,'{state}','\"ARCHIVED\"') where (state='RESOLVED' or (finding->>'favorable' is distinct from 'false' and state='ACTIVE')) and analyzed<$1",
          [add(at, -7 * 86400)],
        );
        await publish(tx, at, run.tags.join(","), c);
        await tx.query(
          "insert into ctnp_ai.settings(key,value) values('registry',$1) on conflict(key) do update set value=excluded.value,updated_at=now()",
          [stringify({ registry, tuning: c.tuning })],
        );
      }
      // The close cycle prunes old monitoring data while retaining runs referenced by events.
      if (run.tags.includes("close")) {
        await tx.query("delete from ctnp_ai.snapshots where day<$1", [
          shift(day, -400),
        ]);
        await tx.query("delete from ctnp_ai.requests where started<$1", [
          add(at, -400 * 86400),
        ]);
        await tx.query("delete from ctnp_ai.manual_log where requested<$1", [
          add(at, -400 * 86400),
        ]);
        await tx.query(
          "delete from ctnp_ai.runs where started<$1 and not exists(select 1 from ctnp_ai.events where run_id=runs.id)",
          [add(at, -401 * 86400)],
        );
      }
      // Save the denominator and exclusions together so coverage can be explained for this exact run.
      const stats = {
        aiEnabled: process.env.INSIGHTS_AI_ENABLED === "true",
        metrics: snapshots.length,
        eligible: snapshots.length - Object.keys(limits).length,
        limits,
        sources: [...new Set(snapshots.map((e) => e.metric.source))],
        created,
        duplicates,
      };
      await tx.query(
        "update ctnp_ai.runs set state='completed',finished=clock_timestamp(),stats=$2,warnings=$3 where id=$1",
        [run.id, stringify(stats), stringify([...warning])],
      );
      return { id: run.id, created, duplicates, eligible: stats.eligible };
    });
  } catch {
    await db.query(
      "update ctnp_ai.runs set state='failed',finished=clock_timestamp() where id=$1",
      [run.id],
    );
    throw Error("monitor_failed");
  }
}
// Invalidate the job and its event together so a late provider response cannot publish them.
async function supersede(tx: SQL, key: string) {
  await tx.query(
    `update ctnp_ai.jobs set state='superseded' where state in ('pending','processing') and event_id in (select id from ctnp_ai.events where issue=$1)`,
    [key],
  );
  await tx.query(
    "update ctnp_ai.events set state='superseded' where issue=$1 and state in ('pending','processing')",
    [key],
  );
}
async function claim(db: Store, c: Config, at: string) {
  return db.transaction(async (tx) => {
    await lock(tx);
    // Recover interrupted budget reservations and jobs whose processing lease has expired.
    await tx.query(
      "update ctnp_ai.requests set state='failed',error='interrupted',finished=$1 where state='reserved' and started<$2",
      [at, add(at, -120)],
    );
    await tx.query(
      `update ctnp_ai.jobs set state=case when attempts >= $2 then 'failed' else 'pending' end,error='expired' where state='processing' and expires<=$1`,
      [at, c.attempts],
    );
    await tx.query(
      `update ctnp_ai.events e set state=j.state from ctnp_ai.jobs j where e.id=j.event_id and e.state='processing' and j.state<>'processing'`,
    );
    // Allow one in-flight batch at a time, with up to three due jobs in priority order.
    if (
      (
        await tx.query(
          "select 1 from ctnp_ai.jobs where state='processing' limit 1",
        )
      ).rows.length
    )
      return;
    const rows = (
      await tx.query<{ id: string; evidence: Signal; attempts: number }>(
        `select e.id,e.evidence,j.attempts from ctnp_ai.jobs j join ctnp_ai.events e on j.event_id=e.id where j.state='pending' and j.due<=$1 order by j.priority desc,j.due limit 3 for update of j skip locked`,
        [at],
      )
    ).rows;
    if (!rows.length) return;
    const lease = randomUUID(),
      batch: Context[] = [];
    for (const row of rows) {
      const signal = row.evidence;
      // Discard expired or invalid evidence before preparing provider context.
      if (
        Date.parse(at) - Date.parse(signal.detected) > 86400000 ||
        limitation(signal.evidence)
      ) {
        await supersede(tx, signal.issue);
        continue;
      }
      // Routine entries already carry their complete shortlist of comparisons.
      if (signal.issue === overviewIssue) {
        batch.push({ id: row.id, signal, history: [], peers: [] });
        continue;
      }
      // Assemble dated history, the previous finding and same-metric peers for alert analysis.
      const history = (
        await tx.query<{ observation: Evidence }>(
          "select observation from ctnp_ai.snapshots where metric=$1 and day=any($2::date[]) order by day desc",
          [signal.issue, [7, 30, 90].map((n) => shift(local(at, c).day, -n))],
        )
      ).rows.map((r) => r.observation);
      const previous = (
        await tx.query<{ finding: Finding }>(
          "select finding from ctnp_ai.insights where issue=$1",
          [signal.issue],
        )
      ).rows[0]?.finding;
      const peers = (
        await tx.query<{ observation: Evidence }>(
          "select observation from ctnp_ai.snapshots where day=$1 and observation->'metric'->>'key'=$2 order by metric",
          [local(at, c).day, signal.evidence.metric.key],
        )
      ).rows.map((r) => r.observation);
      batch.push({ id: row.id, signal, history, peers, previous });
    }
    if (!batch.length) return;
    // Attach one lease to the selected jobs so only this attempt can complete them.
    const ids = batch.map((b) => b.id);
    await tx.query(
      "update ctnp_ai.jobs set state='processing',lease=$1,expires=$2,attempts=attempts+1 where event_id=any($3::uuid[])",
      [lease, add(at, 120), ids],
    );
    await tx.query(
      "update ctnp_ai.events set state='processing' where id=any($1::uuid[])",
      [ids],
    );
    return { batch, lease, ids };
  });
}
export type Provider = (
  messages: { role: string; content: string }[],
  model: string,
  limit: number,
) => Promise<Completion>;
export async function processJobs(
  db: Store,
  c: Config,
  at: string,
  provider: Provider,
) {
  const claimed = await claim(db, c, at);
  if (!claimed) return;
  const { batch, lease, ids } = claimed;
  let failure = "provider";
  let reset: "day" | "month" | null = null;
  try {
    // Charge each provider call separately, including any permitted follow-up for more context.
    const results = await reason(
      batch,
      async (messages, strong) => {
        const model = (strong && c.strongModel) || c.model;
        // Estimate input conservatively from this call, including any follow-up messages.
        const inputBytes = Buffer.byteLength(stringify(messages));
        if (inputBytes > c.input) {
          failure = "context_limit";
          throw Error("context_limit");
        }
        const reserve = inputBytes + c.output;
        const id = randomUUID();
        // Check both budget periods and reserve capacity under the same transaction lock.
        await db.transaction(async (tx) => {
          await lock(tx);
          const { day } = local(at, c);
          const totals = (
            await tx.query<{ daily: number; monthly: number }>(
              `select coalesce(sum(tokens) filter(where started>=($1::date::timestamp at time zone $2)),0)::int daily,coalesce(sum(tokens),0)::int monthly from ctnp_ai.requests where started>=date_trunc('month',$1::date::timestamp) at time zone $2`,
              [day, c.zone],
            )
          ).rows[0];
          if (
            totals.daily + reserve > c.dailyTokens ||
            totals.monthly + reserve > c.monthlyTokens
          ) {
            reset = totals.monthly + reserve > c.monthlyTokens ? "month" : "day";
            failure = "budget";
            throw Error("budget");
          }
          await tx.query(
            "insert into ctnp_ai.requests(id,started,model,event_ids,state,tokens) values($1,$2,$3,$4,'reserved',$5)",
            [id, at, model, stringify(ids), reserve],
          );
        });
        try {
          // Call the provider outside the transaction, then reconcile the reservation with reported usage.
          const result = await provider(messages, model, c.output);
          const tokens = result.input + result.outputTokens;
          if (!Number.isSafeInteger(tokens) || tokens <= 0)
            throw Error("usage");
          const price = c.prices[model];
          const cost = price
            ? (result.input * price[0] + result.outputTokens * price[1]) / 1e6
            : null;
          await db.query(
            "update ctnp_ai.requests set state='completed',finished=clock_timestamp(),tokens=$2,cost=$3 where id=$1",
            [id, tokens, cost],
          );
          failure = "invalid_output";
          return result.output;
        } catch (err) {
          failure =
            err instanceof Error && err.message === "rate_limit"
              ? "rate_limit"
              : "provider";
          // Keep the reservation charged when a failed call cannot supply reliable usage.
          await db.query(
            "update ctnp_ai.requests set state='failed',finished=clock_timestamp(),error=$2 where id=$1",
            [id, failure],
          );
          throw err;
        }
      },
      at,
    );
    failure = "publish";
    // Commit job completion, finding history and the updated briefing as one publication.
    return await db.transaction(async (tx) => {
      await lock(tx);
      let published = 0;
      for (const ctx of batch) {
        const f = results.find((r) => r.id === ctx.id);
        // Only the current lease holder may publish a result for a still-processing job.
        const updated = await tx.query(
          "update ctnp_ai.jobs set state='completed',finished=$3,error=null where event_id=$1 and lease=$2 and state='processing' returning event_id",
          [ctx.id, lease, at],
        );
        if (!updated.rows.length) continue;
        await tx.query("update ctnp_ai.events set state=$2 where id=$1", [
          ctx.id,
          f ? "published" : "withheld",
        ]);
        // An abstention closes the job without overwriting a previously published finding.
        if (!f) continue;
        published++;
        const data = stringify(f);
        // Update the current version and append the corresponding event to the historical record.
        await tx.query(
          `insert into ctnp_ai.insights(issue,original,current_event,first_seen,last_seen,analyzed,state,priority,finding)
 values($1,$2,$2,$3,$3,$4,$5,$6,$7) on conflict(issue) do update set current_event=excluded.current_event,last_seen=excluded.last_seen,analyzed=excluded.analyzed,state=excluded.state,previous_priority=insights.priority,priority=excluded.priority,finding=excluded.finding`,
          [f.issue, f.id, f.detected, at, f.state, f.priority, data],
        );
        await tx.query(
          "insert into ctnp_ai.history(event_id,issue,published,finding) values($1,$2,$3,$4)",
          [f.id, f.issue, at, data],
        );
      }
      await publish(tx, at, "analysis", c);
      return { lease, published };
    });
  } catch {
    // End this attempt on a budget block. Monitoring rebuilds fresh evidence after reset.
    await db.transaction(async (tx) => {
      for (const id of ids) {
        const updated = await tx.query<{ state: string }>(
          `update ctnp_ai.jobs set error=$3,state=case when $6::text is not null or attempts>=$4 then 'failed' else 'pending' end,
           due=case when $6::text is null then $5::timestamptz+interval '1 minute'*power(2,attempts-1)
             else (date_trunc($6, $5::timestamptz at time zone $7)
               + case when $6='month' then interval '1 month' else interval '1 day' end) at time zone $7 end
           where event_id=$1 and lease=$2 and state='processing' returning state`,
          [id, lease, failure, c.attempts, at, reset, c.zone],
        );
        if (updated.rows.length)
          await tx.query("update ctnp_ai.events set state=$2 where id=$1", [
            id,
            updated.rows[0].state,
          ]);
      }
    });
    return { lease, failure };
  }
}
