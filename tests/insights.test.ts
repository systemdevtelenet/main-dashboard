import {
  period,
  displayFinding,
  describeChange,
  explainFinding,
} from "../insights/presentation";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import {
  configure,
  historicalFloor,
  shift,
  limitation,
  type Evidence,
} from "../insights/metrics";
import {
  config,
  monitor,
  processJobs,
  schedule,
  type Provider,
} from "../insights/service";
import { correlate, detect, order, type Finding } from "../insights/engine";
import { reason } from "../insights/reasoning";
import type { Store } from "../insights/db";
const c = config.parse({ debounce: 0, model: "test", dailyTokens: 500000 });
// Convert the test's Manila clock hours to UTC timestamps for the scheduler.
const at = (h: number) => new Date(Date.UTC(2026, 11, 15, 0, (h - 8) * 60)).toISOString();
const day = "2026-12-14";
// Build equal consecutive windows with enough observations for normal validation.
function sample(key: string, now: number, base: number): Evidence {
  const metric = configure().find(
    (m) => m.key === key && m.scope === "Organization",
  )!;
  const point = (end: string, value: number) => ({
    start: shift(end, 1 - metric.days),
    end,
    value,
    n: 150,
    last: end,
  });
  return {
    metric,
    now: point(day, now),
    base: point(shift(day, -metric.days), base),
    trend: [],
  };
}
// Generate structured responses from each request so event identifiers stay consistent across runs.
const provider: Provider = async (messages) => {
  const data = JSON.parse(messages[1].content);
  return {
    input: 300,
    outputTokens: 50,
    output: {
      schema_version: "1.0",
      findings: data.events.map(
        (e: { id: string; primary: { id: string } }) => ({
          event_id: e.id,
          evidence_ids: [e.primary.id],
          action: "verify",
          impact: "planning",
          owner: "Operations",
          objective: "reliability",
          interpretation: "information",
        }),
      ),
    },
  };
};
// Create the real analytics schema in memory for each independent worker scenario.
async function isolated() {
  const db = new PGlite();
  await db.exec(readFileSync("database/ai-insights.sql", "utf8"));
  return { db: db as unknown as Store, close: () => db.close() };
}
test("priority scenario persists evidence, preserves other issues and avoids stable calls", async (t) => {
  const { db, close } = await isolated();
  t.after(close);
  const evidence = [sample("attendance", 85, 97)];
  let calls = 0;
  // Advance the monitor, process due jobs and read the latest published ranking as one test step.
  async function cycle(h: number) {
    const now = at(h);
    await monitor(db, c, now, async () => ({ evidence, warnings: [] }), true);
    const result = await processJobs(db, c, now, async (...args) => {
      calls++;
      return provider(...args);
    });
    assert.ok(!result || !("failure" in result), JSON.stringify(result));
    return (
      await db.query<{ body: Finding[] }>(
        "select body from ctnp_ai.briefings order by published desc limit 1",
      )
    ).rows[0]?.body;
  }
  assert.equal((await cycle(8))[0].issue, "attendance/Organization");
  evidence.push(sample("completion", 95, 75));
  const ten = await cycle(10);
  assert.equal(ten.length, 2);
  assert.ok(ten.some((f) => f.favorable));
  evidence.push(sample("qa", 78, 99));
  const noon = await cycle(12);
  assert.equal(noon[0].issue, "qa/Organization");
  assert.equal(noon.length, 3);
  evidence[0] = sample("attendance", 97, 97);
  const afternoon = await cycle(14);
  assert.equal(
    afternoon.find((f) => f.issue.startsWith("attendance"))?.state,
    "RESOLVED",
  );
  assert.deepEqual(await cycle(16), afternoon);
  assert.equal(calls, 4);
  evidence[0] = sample("attendance", 80, 97);
  assert.equal(
    (await cycle(18)).find((f) => f.issue.startsWith("attendance"))?.state,
    "ACTIVE",
  );
  assert.equal(
    (
      await db.query(
        "select * from ctnp_ai.history where issue='attendance/Organization'",
      )
    ).rows.length,
    3,
  );
});
test("reject stale, duplicate, incomplete, invalid, insufficient or mismatched evidence", () => {
  for (const patch of [
    { last: "2025-10-10" },
    { value: null },
    { value: 110 },
    { n: 2 },
    { problem: "duplicate" },
    { start: "2026-12-13" },
  ]) {
    const e = sample("qa", 75, 98);
    Object.assign(e.now, patch);
    assert.ok(limitation(e));
    assert.equal(detect(e, undefined, at(8)), null);
  }
  const e = sample("qa", 75, 98);
  e.base.value = null;
  assert.equal(detect(e, undefined, at(8)), null);
});
test("trends, targets, cross-system changes, neutral stable data and positive leadership", () => {
  const e = sample("attendance", 94, 96);
  e.trend = Array.from({ length: 7 }, (_, i) => {
    const date = shift(day, i - 6);
    return { n: 40, start: date, end: date, last: date, value: 97 - i };
  });
  assert.equal(detect(e, undefined, at(8))?.reason, "Sustained trend");
  assert.equal(detect(sample("qa", 96, 96), undefined, at(8)), null);
  const q = sample("qa", 89, 91);
  q.metric.target = 90;
  assert.equal(detect(q, undefined, at(8))?.reason, "Target breach");
  const events = [
    sample("traffic1", 19, 12),
    sample("attrition", 9, 5),
    sample("completion", 95, 40),
  ].map((r) => detect(r, undefined, at(8))!);
  correlate(events, at(8));
  assert.ok(events.every((s) => s.related.length));
  assert.equal(order(events as Finding[], [], at(8))[0].favorable, true);
});
test("invalid model responses and unverified claims fail closed", async () => {
  const ctx = {
    id: randomUUID(),
    signal: detect(sample("qa", 70, 98), undefined, at(8))!,
    peers: [],
    history: [],
  };
  for (const output of [
    "not json",
    {},
    {
      schema_version: "1.0",
      findings: [{ event_id: ctx.id, title: "98% caused by staff" }],
    },
    { tool: "sql", event_id: ctx.id },
  ])
    await assert.rejects(reason([ctx], async () => output, at(8)));
});
test("concurrent monitoring, recovery after restart, bounded provider retries, manual throttle", async (t) => {
  const { db, close } = await isolated();
  t.after(close);
  const read = async () => ({ evidence: [sample("qa", 70, 98)], warnings: [] });
  // Competing checks at the same instant should produce a single monitoring run.
  const runs = await Promise.all([
    monitor(db, c, at(8), read),
    monitor(db, c, at(8), read),
  ]);
  assert.equal(runs.filter(Boolean).length, 1);
  await monitor(db, c, at(9), read);
  assert.equal((await db.query("select * from ctnp_ai.jobs")).rows.length, 1);
  // Simulate an interrupted attempt by leaving an expired lease in the queue.
  await db.query(
    "update ctnp_ai.jobs set state='processing',expires=$1,attempts=1",
    [at(8)],
  );
  for (const h of [10, 11, 12])
    await processJobs(db, c, at(h), async () => {
      throw Error();
    });
  assert.deepEqual(
    (await db.query("select state,attempts from ctnp_ai.jobs")).rows,
    [{ state: "failed", attempts: 3 }],
  );
  assert.equal(
    (await db.query("select * from ctnp_ai.insights")).rows.length,
    0,
  );
  // The database shares the manual review limit across callers.
  for (const allowed of [true, false])
    assert.equal(
      (await db.query("select ctnp_ai.request_review($1) ok", ["a".repeat(64)]))
        .rows[0].ok,
      allowed,
    );
});
test("deterministic local schedules", () => {
  assert.ok(schedule(at(8), at(7), c).includes("daily"));
  assert.deepEqual(schedule(at(9), at(8), c), ["monitor", "hourly"]);
});

import { serve } from "../insights/api";
import { measure, type Input } from "../insights/sources";
import { retrieve } from "../insights/reasoning";
test("all analytical interfaces deny unauthenticated requests before storage access", async () => {
  for (const route of [
    "",
    "status",
    "briefing",
    "reanalyze",
    randomUUID() + "/history",
    randomUUID() + "/evidence",
  ]) {
    const response = await serve(
      new Request("https://example.test/api/ai-insights/" + route, {
        method: route === "reanalyze" ? "POST" : "GET",
      }),
      route.split("/"),
      async () => null,
      () => {
        throw Error();
      },
    );
    assert.equal(response.status, 401);
  }
  assert.equal(
    (
      await serve(
        new Request("https://example.test", { method: "POST" }),
        ["reanalyze"],
        async () => "a".repeat(64),
        () => ({}) as Store,
      )
    ).status,
    403,
  );
});
test("critical override, cooldown, API history, stable polling, no-cost budget cutoff", async (t) => {
  const { db, close } = await isolated();
  t.after(close);
  const metric = sample("qa", 92, 98);
  metric.metric.critical = 80;
  const read = async () => ({ evidence: [metric], warnings: [] });
  const now = at(8);
  // Exercise the API against the same store the monitoring cycle writes.
  const get = (path: string) =>
    serve(
      new Request("https://example.test/" + path),
      path.split("/"),
      async () => "a".repeat(64),
      () => db,
    );
  await monitor(db, c, now, read);
  await processJobs(db, c, now, provider);
  const first = await (await get("briefing")).json();
  assert.equal(first.top[0].evidence.now.value, 92);
  assert.deepEqual(await (await get("briefing")).json(), first);
  metric.now.value = 90;
  const later = (n: number) =>
    new Date(Date.parse(now) + n * 60000).toISOString();
  await monitor(db, c, later(1), read, true);
  assert.equal(await processJobs(db, c, later(1), provider), undefined);
  metric.now.value = 77;
  await monitor(db, c, later(2), read, true);
  await processJobs(db, c, later(2), provider);
  const newest = await (await get("briefing")).json();
  assert.equal(newest.top[0].critical, true);
  assert.equal(newest.top[0].state, "WORSENING");
  assert.equal(
    (await (await get(first.top[0].id + "/history")).json()).length,
    2,
  );
  assert.equal(
    (await (await get(first.top[0].id + "/evidence")).json())[0].now.value,
    92,
  );
  assert.equal((await get("status")).status, 200);
  metric.now.value = 60;
  await monitor(db, c, at(10), read, true);
  // Check the budget before the provider can incur a charge.
  const result = await processJobs(
    db,
    { ...c, dailyTokens: 0 },
    at(10),
    async () => assert.fail(),
  );
  assert.ok(result && "failure" in result && result.failure === "budget");
  assert.equal(
    (await (await get("briefing")).json()).top[0].id,
    newest.top[0].id,
  );
});
test("attendance calculations exclude partial shifts, approved leave and rest days, and reject duplicates", () => {
  const input: Input = {
    accounts: [],
    assignments: [],
    traffic: [],
    qa: [],
    events: [],
    roster: [],
    history: [],
    schedule: [],
    batches: [],
    sessions: [],
    trainee: [],
    tests: [],
    enrollments: [],
    faults: [],
    attendance: ["RD", "VL", "SL", "P", "U", "L", "A"].map((status, i) => ({
      status,
      workforce_employee_id: i,
      attendance_date: "2026-12-13",
    })),
  };
  input.attendance.push({
    status: "A",
    workforce_employee_id: 1,
    attendance_date: "2026-12-15",
  });
  const metric = sample("attendance", 90, 97).metric;
  const calc = () =>
    measure(input, [metric], "2026-12-15", "13:00", "Asia/Manila").evidence[0]
      .now;
  assert.equal(calc().value, 75);
  assert.equal(calc().n, 4);
  input.attendance.push(input.attendance[3]);
  assert.ok(calc().problem);
});
test("one bounded context request, unauthorized scope rejection and malformed narrative", async () => {
  const e = sample("qa", 80, 90),
    id = randomUUID();
  e.metric.scope = "BF";
  const ctx = {
    id,
    signal: detect(e, undefined, at(8))!,
    peers: [sample("qa", 79, 98)],
    history: [],
  };
  assert.deepEqual(retrieve(ctx, "accounts"), []);
  let calls = 0;
  await assert.rejects(
    reason(
      [ctx],
      async () => {
        calls++;
        return { tool: "history", event_id: id };
      },
      at(8),
    ),
  );
  assert.equal(calls, 2);
  await assert.rejects(
    reason(
      [ctx],
      async (messages) => {
        const output = (await provider(messages, "", 0)).output as {
          findings: Record<string, string>[];
        };
        output.findings[0].action = "Reduce headcount by 42%";
        return output;
      },
      at(8),
    ),
  );
});

test("private roles, read-only API and transactional source invalidations", async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  await pg.exec(
    "create role ctnp_ai_reader;create role ctnp_ai_worker;create table public.employees(id int)",
  );
  for (const script of ["ai-insights", "ai-access", "ai-events"])
    await pg.exec(readFileSync("database/" + script + ".sql", "utf8"));
  await pg.exec(
    "insert into public.employees values(1); insert into public.employees values(2);set role ctnp_ai_worker",
  );
  assert.equal(
    (await pg.query("select kind from ctnp_ai.wakeups")).rows.length,
    1,
  );
  // Switch database roles to verify what the web application can actually read or modify.
  await pg.exec("reset role;set role ctnp_ai_reader");
  await pg.query("select * from ctnp_ai.insights");
  await assert.rejects(pg.query("select * from ctnp_ai.snapshots"));
  await assert.rejects(pg.query("delete from ctnp_ai.insights"));
  await pg.exec("reset role");
  await pg.exec(readFileSync("database/ai-pause.sql", "utf8"));
  await pg.exec("set role ctnp_ai_reader");
  await assert.rejects(pg.query("select * from ctnp_ai.insights"));
});

test("noise floor only adapts with nine sufficient historical weeks", () => {
  const e = sample("qa", 92, 96);
  const history = Array.from({ length: 9 }, (_, i) => ({
    ...e.now,
    value: 96 - 4 * i,
    start: shift(e.now.start, -7 * (i + 1)),
    end: shift(day, -7 * (i + 1)),
    last: shift(day, -7 * (i + 1)),
  }));
  assert.equal(historicalFloor(e.metric, history), 8);
  history[0].n = 1;
  assert.equal(historicalFloor(e.metric, history), 3);
});
test("withdraw invalid evidence before analysis and allow verified recurrence on the same day", async (t) => {
  const { db, close } = await isolated();
  t.after(close);
  const e = sample("qa", 80, 97);
  const cycle = (hour: number, evidence: Evidence[]) =>
    monitor(db, c, at(hour), async () => ({ evidence, warnings: [] }), true);
  assert.equal((await cycle(8, [e]))?.created, 1);
  assert.equal((await cycle(9, [e]))?.duplicates, 1);
  await cycle(10, []);
  assert.equal(await processJobs(db, c, at(10), provider), undefined);
  assert.equal((await cycle(11, [e]))?.created, 1);
  const result = await processJobs(db, c, at(11), provider);
  assert.ok(result && "published" in result);
  assert.equal(result.published, 1);
});

test("a queued review stays pending until the worker publishes the new finding", async (t) => {
  const { db, close } = await isolated();
  t.after(close);
  const actor = async () => "b".repeat(64);
  const post = await serve(
    new Request("https://example.test/api/ai-insights/reanalyze", {
      method: "POST",
      headers: {
        origin: process.env.APP_ORIGIN || "https://example.test",
        "x-insights-review": "1",
      },
    }),
    ["reanalyze"],
    actor,
    () => db,
  );
  assert.equal(post.status, 202);
  // Follow the timestamp returned by the POST through monitoring and publication.
  const { requested } = await post.json();
  const get = async () => {
    const response = await serve(
      new Request(
        "https://example.test/api/ai-insights/briefing?review=" +
          encodeURIComponent(requested),
      ),
      ["briefing"],
      actor,
      () => db,
    );
    assert.equal(response.status, 200);
    return response.json();
  };
  assert.equal((await get()).review, "waiting");
  const now = new Date().toISOString();
  const old = process.env.INSIGHTS_AI_ENABLED;
  try {
    process.env.INSIGHTS_AI_ENABLED = "true";
    await monitor(db, c, now, async () => ({
      evidence: [sample("qa", 76, 98)],
      warnings: [],
    }));
  } finally {
    if (old === undefined) delete process.env.INSIGHTS_AI_ENABLED;
    else process.env.INSIGHTS_AI_ENABLED = old;
  }
  assert.equal((await get()).review, "waiting");
  await processJobs(db, c, now, provider);
  const done = await get();
  assert.equal(done.review, "completed");
  assert.equal(done.top[0].evidence.now.value, 76);
});

test("Groq selects a routine observation once per comparable dataset without creating a metric alert", async (t) => {
  const { db, close } = await isolated();
  t.after(close);
  const enabled = process.env.INSIGHTS_AI_ENABLED;
  process.env.INSIGHTS_AI_ENABLED = "true";
  t.after(() => {
    if (enabled === undefined) delete process.env.INSIGHTS_AI_ENABLED;
    else process.env.INSIGHTS_AI_ENABLED = enabled;
  });
  const evidence = [
    sample("qa", 98.05, 98.17),
    sample("low_repeat", 2.11, 1.41),
    sample("attendance", 90, 90),
  ];
  evidence[2].now.n = 0;
  const run = (hour: number) =>
    monitor(db, c, at(hour), async () => ({ evidence, warnings: [] }), true);
  assert.equal((await run(8))?.created, 1);
  const result = await processJobs(db, c, at(8), async (messages) => {
    const { comparisons } = JSON.parse(messages[1].content);
    assert.equal(comparisons.length, 2);
    return {
      input: 300,
      outputTokens: 40,
      output: {
        primary: "low_repeat/Organization",
        context: "qa/Organization",
        action: "quality",
      },
    };
  });
  assert.deepEqual(result && "published" in result && result.published, 1);
  const latest = async () =>
    (
      await db.query<{ body: Finding[] }>(
        "select body from ctnp_ai.briefings order by published desc limit 1",
      )
    ).rows[0].body;
  const [item] = await latest();
  assert.equal(item.type, "AI Observation");
  // Older stored observations should display the current wording without a data migration.
  const legacy = displayFinding({ ...item, type: "Groq observation" });
  assert.equal(legacy.type, "AI Observation");
  assert.match(
    describeChange(legacy.evidence),
    /two or more QA scores below 90% rose from 1.41% to 2.11%, a change of 0.7 percentage points/,
  );
  assert.doesNotMatch(explainFinding(legacy), /of 150/);
  legacy.evidence.now.n = legacy.evidence.base.n = 142;
  assert.match(explainFinding(legacy), /3 of 142.*2 of 142/);
  assert.doesNotMatch(explainFinding(legacy), /98.17%|98.05%/);
  assert.equal(item.evidence.metric.key, "low_repeat");
  assert.match(item.impact, /98.17%.*98.05%/);
  assert.equal(item.favorable, null);
  // A different source order must not trigger another provider request.
  evidence.reverse();
  assert.equal((await run(9))?.created, 0);
  // Minor score corrections and a single extra evaluation must not replay a review.
  evidence[2].now.n++;
  evidence[2].now.value! += 0.01;
  assert.equal((await run(9.5))?.created, 0);
  assert.equal((await latest())[0].id, item.id);
  // Remove the valid sample, restore it, then replace the routine observation with a metric alert.
  evidence[2].now.n = evidence[1].now.n = 0;
  assert.equal((await run(10))?.created, 0);
  assert.deepEqual(await latest(), []);
  evidence[2].now.n = evidence[1].now.n = 150;
  assert.equal((await run(11))?.created, 1);
  evidence[2].now.value = 75;
  assert.equal((await run(12))?.created, 1);
  assert.deepEqual(await latest(), []);
  await processJobs(
    db,
    c,
    new Date(Date.parse(at(12)) + 1000).toISOString(),
    provider,
  );
  assert.equal((await latest())[0].issue, "qa/Organization");
});

import { analyzeSample, reuseReview } from "../insights/on-demand";

test("on-demand reviews require executive authorization and same-origin POST, and reuse a verified answer", async () => {
  let calls = 0;
  const analyze = reuseReview(() =>
    analyzeSample(
      { evidence: [sample("qa", 98.05, 98.17)], warnings: [] },
      at(8),
      async (messages) => {
        calls++;
        assert.equal(JSON.parse(messages[1].content).comparisons.length, 1);
        return { primary: "qa/Organization", context: null, action: "quality" };
      },
    ),
  );
  const request = (
    method: string,
    origin = "https://dashboard.test",
    actor: string | null = "exec",
    marker = "1",
  ) =>
    serve(
      new Request("https://dashboard.test/api/ai-insights", {
        method,
        headers: { origin, "x-insights-review": marker },
      }),
      [method === "GET" ? "briefing" : "reanalyze"],
      async () => actor,
      () => null,
      analyze,
    );
  assert.equal((await (await request("GET")).json()).onDemand, true);
  assert.equal((await request("POST", undefined, null)).status, 401);
  assert.equal((await request("POST", "https://external.test")).status, 403);
  assert.equal((await request("POST", undefined, "exec", "")).status, 403);
  assert.equal(calls, 0);
  const results = await Promise.all([request("POST"), request("POST")]);
  for (const response of results) {
    const body = await response.json();
    assert.equal(body.onDemand, true);
    assert.equal(body.top[0].type, "AI Observation");
  }
  assert.equal(calls, 1);
});

test("on-demand analysis skips missing data and retries failed calls without retaining failures", async () => {
  const empty = await analyzeSample(
    { evidence: [], warnings: [] },
    at(8),
    async () => assert.fail(),
  );
  assert.equal(empty.analyzed, null);
  let calls = 0;
  const review = reuseReview(() =>
    analyzeSample(
      { evidence: [sample("qa", 76, 98)], warnings: [] },
      at(8),
      async (messages) => {
        if (++calls === 1) throw Error("provider");
        return (await provider(messages, "fixture", 1500)).output;
      },
    ),
  );
  await assert.rejects(review(), /provider/);
  assert.equal((await review()).top[0].evidence.now.value, 76);
});

test("a small review fits the remaining daily budget after 25,656 tokens", async (t) => {
  const { db, close } = await isolated();
  t.after(close);
  const settings = config.parse({ debounce: 0, model: "test" });
  await monitor(db, settings, at(8), async () => ({
    evidence: [sample("qa", 60, 98)],
    warnings: [],
  }));
  await db.query(
    "insert into ctnp_ai.requests(id,started,model,event_ids,state,tokens) values($1,$2,'test','[]','completed',25656)",
    [randomUUID(), at(8)],
  );
  const result = await processJobs(db, settings, at(8), provider);
  assert.ok(result && "published" in result, JSON.stringify(result));
});

test("budget pauses end at the local reset and monitoring rechecks unchanged evidence", async (t) => {
  const { db, close } = await isolated();
  t.after(close);
  const old = process.env.INSIGHTS_AI_ENABLED;
  process.env.INSIGHTS_AI_ENABLED = "true";
  t.after(() => {
    if (old === undefined) delete process.env.INSIGHTS_AI_ENABLED;
    else process.env.INSIGHTS_AI_ENABLED = old;
  });
  const settings = { ...c, dailyTokens: 50000 };
  const read = async () => ({ evidence: [sample("qa", 98, 98)], warnings: [] });
  await db.query(
    "insert into ctnp_ai.requests(id,started,model,event_ids,state,tokens) values($1,$2,'test','[]','completed',50000)",
    [randomUUID(), at(8)],
  );
  await monitor(db, settings, at(9), read);
  await processJobs(db, settings, at(9), async () => assert.fail());
  const get = async () => (await serve(
    new Request("https://example.test/briefing"),
    ["briefing"],
    async () => "b".repeat(64),
    () => db,
  )).json();
  assert.equal((await get()).status, "AI budget paused");
  assert.equal(await processJobs(db, settings, at(10), provider), undefined);
  assert.equal((await monitor(db, settings, at(23), read))?.created, 0);
  assert.equal((await monitor(db, settings, at(24), read))?.created, 1);
  assert.equal((await get()).status, "Analysis queued");
  const result = await processJobs(db, settings, at(24), async () => ({
    input: 300, outputTokens: 40,
    output: { primary: "qa/Organization", context: null, action: "quality" },
  }));
  assert.ok(result && "published" in result && result.published === 1);
});

test("a monthly limit blocks an unchanged alert through the next daily reset", async (t) => {
  const { db, close } = await isolated();
  t.after(close);
  const settings = { ...c, monthlyTokens: 50000 };
  const read = async () => ({ evidence: [sample("qa", 60, 98)], warnings: [] });
  await db.query(
    "insert into ctnp_ai.requests(id,started,model,event_ids,state,tokens) values($1,$2,'test','[]','completed',50000)",
    [randomUUID(), at(8)],
  );
  await monitor(db, settings, at(9), read);
  await processJobs(db, settings, at(9), async () => assert.fail());
  assert.equal((await monitor(db, settings, at(24), read))?.created, 0);
  const reset = "2026-12-31T16:00:00.000Z";
  assert.equal((await monitor(db, settings, reset, read))?.created, 1);
  const result = await processJobs(db, settings, reset, provider);
  assert.ok(result && "published" in result && result.published === 1);
});

test("QA coverage counts distinct active agents assigned to the evaluated account at cutoff", () => {
  const roster = Array.from({ length: 9 }, (_, i) => ({
    id: i + 1,
    position: { position_name: i === 2 ? "Team Lead" : "Customer Service Associate" },
    status: { status_name: [3, 4].includes(i) ? "Inactive" : "Active" },
    hire_date: i === 5 ? "2026-12-16" : null,
  }));
  const assignments = roster.map(({ id }) => ({
    employee_id: id,
    account_id: 1,
    effective_from: null,
    effective_to: id === 7 ? "2026-12-14" : null,
    role: { role_name: id === 8 ? "QA" : "Agent" },
  }));
  const input: Input = {
    accounts: [{ account_id: 1, account_code: "JS", is_active: true }],
    assignments: [...assignments, assignments[0], { ...assignments[0], account_id: 2 }],
    roster,
    history: [{ employee_id: 5, from_status: "Active", to_status: "Inactive", effective_date: "2026-12-15" }],
    qa: ["2026-12-14", "2026-12-21"].flatMap((evaluation_date) =>
      [1, 1, 2, 3, 4, 5, 6, 7, 8].map((agent_employee_id) => ({
        evaluation_date, agent_employee_id, account_id: agent_employee_id === 2 ? 2 : 1, qa_score: 95,
      })),
    ),
    attendance: [], traffic: [], events: [], schedule: [], batches: [],
    sessions: [], trainee: [], tests: [], enrollments: [], faults: [],
  };
  const metrics = configure().filter((m) => m.key === "coverage" && ["Organization", "JS"].includes(m.scope));
  const { evidence } = measure(input, metrics, "2026-12-22", "13:00", "Asia/Manila");
  assert.equal(evidence.length, 2);
  for (const { base, now } of evidence) {
    // Dec 14 includes employees 1, 2, 5, 7, 9. Dec 21 includes 1, 2, 6, 9.
    assert.deepEqual([base.n, base.value], [5, 60]);
    assert.deepEqual([now.n, now.value], [4, 50]);
  }
});

test("coverage explains both verified headcounts alongside the percentages", () => {
  const coverage = sample("coverage", 62.5, 71.01);
  coverage.base.n = 207;
  coverage.now.n = 208;
  assert.match(describeChange(coverage), /71\.01% \(147 of 207\) to 62\.5% \(130 of 208\)/);
});

test("coverage explains the size of the gap without reciting the metric cards", async () => {
  const e = sample("coverage", 62.5, 71.01);
  e.base.n = 207;
  e.now.n = 208;
  const result = await analyzeSample(
    { evidence: [e], warnings: [] },
    at(9),
    async (messages) => (await provider(messages, "test", 1500)).output,
  );
  const text = explainFinding(result.top[0]);
  assert.match(text, /78 of 208/);
  assert.match(text, /60 of 207/);
  assert.match(text, /18 more agents/);
  assert.doesNotMatch(text, /71\.01%|62\.5%/);
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { default: InsightMetrics } = await import("../app/insight-metrics");
  const html = renderToStaticMarkup(
    createElement(InsightMetrics, { lead: result.top[0] }),
  );
  assert.match(html.replace(/<[^>]*>/g, ""), /Agents evaluated.*130.*147/);
});

test("fresh source reads reuse the last decision until a material change or a new alert", async () => {
  const memory = {};
  const qa = sample("qa", 97.49, 98.27);
  qa.base.n = 510;
  qa.now.n = 378;
  const repeat = sample("low_repeat", 2, 1);
  const calls: string[][] = [];
  const run = (hour: number) =>
    analyzeSample(
      {
        evidence: [structuredClone(qa), structuredClone(repeat)],
        warnings: [],
      },
      at(hour),
      async (messages) => {
        const data = JSON.parse(messages[1].content);
        if (data.events) return (await provider(messages, "test", 1500)).output;
        const ids = data.comparisons.map((r: { id: string }) => r.id);
        calls.push(ids);
        return { primary: ids[0], context: null, action: "quality" };
      },
      memory,
    );
  const first = await run(8);
  qa.now.n++;
  const next = await run(9);
  assert.equal(next.checked, at(9));
  assert.equal(next.top[0].id, first.top[0].id);
  assert.equal(next.analyzed, first.analyzed);
  assert.equal(calls.length, 1);
  repeat.now.value = 2.3;
  await run(10);
  assert.equal(calls.length, 1);
  repeat.now.value = 2.6;
  await run(11);
  assert.deepEqual(calls[1], ["low_repeat/Organization"]);
  qa.now.value = 80;
  const alert = await run(12);
  assert.equal(alert.top[0].issue, "qa/Organization");
  repeat.now.n++;
  assert.equal((await run(13)).top[0].id, alert.top[0].id);
  qa.now.value = 72;
  assert.notEqual((await run(14)).top[0].id, alert.top[0].id);
});

test("QA narrative describes the score distribution separately from the average", async () => {
  const e = sample("qa", 97.49, 98.27);
  e.now.belowBenchmark = 15;
  e.base.belowBenchmark = 6;
  const memory = {};
  const run = (hour: number) =>
    analyzeSample(
      { evidence: [structuredClone(e)], warnings: [] },
      at(hour),
      async () => ({
        primary: "qa/Organization",
        context: null,
        action: "quality",
      }),
      memory,
    );
  const result = await run(9);
  const text = explainFinding(result.top[0]);
  assert.match(text, /15 of 150 \(10%\).*6 of 150 \(4%\)/);
  assert.doesNotMatch(text, /97.49%|98.27%|Each evaluation counts/);
  e.now.belowBenchmark++;
  assert.equal((await run(10)).top[0].id, result.top[0].id);
  e.now.belowBenchmark++;
  assert.notEqual((await run(11)).top[0].id, result.top[0].id);
  e.now.belowBenchmark = e.now.n + 1;
  assert.equal(limitation(e), "Invalid measurement");
});

test("expanded lead shows each rate and reporting window only once", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { default: LiveInsights } = await import("../app/live-insights");
  const qa = sample("qa", 97.49, 98.27);
  qa.base.n = 510;
  qa.now.n = 379;
  const coverage = sample("coverage", 41.53, 47.42);
  coverage.base.n = 310;
  coverage.now.n = 313;
  const data = await analyzeSample(
    { evidence: [qa, coverage], warnings: [] },
    at(9),
    async () => ({
      primary: "qa/Organization",
      context: "coverage/Organization",
      action: "quality",
    }),
  );
  const html = renderToStaticMarkup(
    createElement(LiveInsights, {
      discussionOpen: false,
      feed: {
        data,
        error: "",
        notice: "",
        loading: false,
        review: async () => {},
      },
    }),
  );
  for (const value of [
    "97.49%",
    "98.27%",
    "47.42%",
    "41.53%",
    "379 evaluations",
    "510 evaluations",
    period(qa.now),
    period(qa.base),
  ])
    assert.equal(
      html.replace(/<[^>]*>/g, "").split(value).length - 1,
      1,
      value,
    );
  assert.match(html, /Mean scored evaluations/);
  assert.match(html, /Distinct agents scored/);
  assert.match(html, /agents evaluated in both periods/);
  assert.doesNotMatch(html, /Review a sample of evaluations/);
});
