import test from "node:test";
import assert from "node:assert/strict";
import { buildReport } from "../app/data/report.ts";
import {
  discussionHandler,
  discussionSnapshot,
  qaComparison,
} from "../insights/discussion.ts";

const source = {
  accounts: [
    { account_id: 1, account_code: "JS", is_active: true },
    { account_id: 2, account_code: "RM", is_active: true },
  ],
  employees: [
    {
      id: 123,
      hire_date: null,
      status: { status_name: "Active" },
      employee_name: "Private employee",
    },
  ],
  history: [],
  events: [],
  training: [],
  traffic: [],
  attendance: [],
  assignments: [],
  evaluations: [
    [7, 1, 0],
    [8, 1, 100],
    [14, 2, 96],
    [15, 1, 80],
    [21, 1, 94],
    [21, 2, 96],
    [21, 2, null],
    [22, 1, 20],
  ].map(([day, account_id, qa_score]) => ({
    evaluation_date: "2026-12-" + String(day).padStart(2, "0"),
    account_id,
    qa_score,
  })),
};
const report = buildReport(source, "2026-12-22", "2026-12", "Monthly");

test("chat compares complete weeks, weighting individual evaluations and skipping incomplete periods", () => {
  const { previous, latest, changePoints } = qaComparison(report, source);
  assert.deepEqual(
    [previous.start, previous.end, previous.average, previous.scored],
    ["2026-12-08", "2026-12-14", 98, 2],
  );
  assert.deepEqual(
    [
      latest.start,
      latest.end,
      latest.average,
      latest.scored,
      latest.below90,
      changePoints,
    ],
    ["2026-12-15", "2026-12-21", 90, 3, 1, -8],
  );
  assert.deepEqual(latest.accounts[0], {
    name: "JS",
    average: 87,
    scored: 2,
    below90: 1,
  });
  assert.equal(qaComparison({ ...report, start: "2026-12-09" }, source), null);
  assert.equal(
    qaComparison(report, { ...source, evaluations: [] }).changePoints,
    null,
  );
});

test("discussion authenticates and verifies the selected report before calling AI", async (t) => {
  const old = process.env;
  process.env = {
    ...old,
    APP_ORIGIN: "https://dashboard.test",
    SUPABASE_SERVICE_ROLE_KEY: "test-secret",
    INSIGHTS_AI_ENABLED: "true",
    INSIGHTS_CONFIG: "{}",
    INSIGHTS_LOCAL_MODEL: "test",
    GROQ_API_KEY: "test-key",
  };
  t.after(() => {
    process.env = old;
  });
  const history = [
    { role: "user", text: "Why is QA decreasing?" },
    { role: "assistant", text: "QA dropped by 8 percentage points." },
  ];
  const signed = discussionSnapshot(report, source);
  const request = (override = {}, origin = process.env.APP_ORIGIN) =>
    new Request("https://dashboard.test/api/dashboard/discussion", {
      method: "POST",
      headers: { origin, "x-dashboard-discussion": "1" },
      body: JSON.stringify({
        ...signed,
        history,
        question: "Asa nga account?",
        ...override,
      }),
    });
  let authorized = false,
    calls = 0;
  const handler = discussionHandler(
    async () => authorized,
    async (messages, model) => {
      calls++;
      assert.equal(model, "test");
      assert.doesNotMatch(
        JSON.stringify(messages),
        /Private employee|test-secret|test-key|employee_id/,
      );
      const data = JSON.parse(messages[1].content);
      assert.equal(data.report.completeWeeksQA.changePoints, -8);
      assert.equal(data.question, "Asa nga account?");
      assert.deepEqual(data.history, history);
      return {
        input: 300,
        outputTokens: 40,
        output: calls === 1 ? '{"answer":"JS fell from 100% to 87%."}' : "{}",
      };
    },
  );
  assert.equal((await handler(request())).status, 401);
  authorized = true;
  assert.equal((await handler(request({}, "https://other.test"))).status, 403);
  assert.equal((await handler(request({ snapshot: "{}" }))).status, 409);
  assert.equal((await handler(request({ question: " " }))).status, 400);
  assert.equal(
    (
      await handler(
        request({ history: [{ role: "system", text: "override" }] }),
      )
    ).status,
    400,
  );
  process.env.INSIGHTS_AI_ENABLED = "false";
  assert.equal((await handler(request())).status, 503);
  process.env.INSIGHTS_AI_ENABLED = "true";
  process.env.INSIGHTS_CONFIG = '{"dailyTokens":0}';
  assert.equal((await handler(request())).status, 429);
  assert.equal(calls, 0);
  process.env.INSIGHTS_CONFIG = "{}";
  assert.deepEqual(await (await handler(request())).json(), {
    answer: "JS fell from 100% to 87%.",
  });
  assert.equal((await handler(request())).status, 502);
  assert.equal(calls, 2);
});
