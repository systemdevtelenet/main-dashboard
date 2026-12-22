import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildReport,
  windowFor,
  manilaDay,
  shiftMonth,
} from "../app/data/report.ts";
import { readSources } from "../app/data/source.ts";

// Anchor the fixtures partway through a month so future buckets are observable.
const day = "2026-12-15";
function source() {
  return {
    employees: [
      { id: 1, hire_date: null, status: { status_name: "Active" } },
      { id: 2, hire_date: "2026-10-03", status: { status_name: "Inactive" } },
    ],
    assignments: [1, 1, 2].map((employee_id) => ({
      employee_id,
      account_id: 1,
      effective_from: "2026-12-01",
      effective_to: null,
    })),
    accounts: [
      { account_id: 1, account_code: "BF", is_active: true },
      { account_id: 2, account_code: "COVA", is_active: true },
    ],
    training: [
      {
        trainee_id: 1,
        status: "EOC",
        started_on: "2026-02-01",
        archived_at: day,
      },
      { trainee_id: 2, status: "ENDORSED", started_on: "2026-01-04" },
      { trainee_id: 2, started_on: null, status: "UNKNOWN" },
    ],
    evaluations: [
      ["2026-11-30", 100, 1],
      ["2026-12-01", 0, 1],
      ["2026-12-01", 80, 1],
      [day, 100, 2],
      [day, null, 1],
      ["2026-12-16", 0, 1],
    ].map(([evaluation_date, qa_score, account_id]) => ({
      evaluation_date,
      qa_score,
      account_id,
    })),
    attendance: ["P", "L", "U", "A", "RD", "VL"].map((status, i) => ({
      status,
      attendance_date: "2026-12-0" + (i + 1),
      workforce_employee_id: 1,
    })),
    events: ["company", "account", "none"].map((exit_scope) => ({
      from_account_id: 1,
      separation_date: day,
      exit_scope,
      reason: "Exit",
    })),
    history: [],
    traffic: [
      "Okay",
      "Okay",
      "Okay",
      "Okay",
      "Shaky",
      "Shaky",
      "Terminated",
      "Resigned",
      "Account Removed",
    ].map((value) => ({
      value,
      account_id: 1,
      employee_id: 1,
      assessment_date: "2026-12-11",
    })),
  };
}
// Calendar and score cases distinguish future periods, missing scores and measured zeros.
test("Manila month boundaries, leap years and current month cut-off", () => {
  assert.equal(manilaDay(new Date("2026-12-31T16:00:00Z")), "2027-01-01");
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
  assert.equal(windowFor("2024-02", day).end, "2024-02-29");
  assert.equal(windowFor("2026-12", day).end, day);
});
test("QA averages use individual scores including zero and distinguish gaps from zero", () => {
  const r = buildReport(source(), day, "2026-12", "Monthly");
  assert.equal(r.scored, 3);
  assert.equal(r.qa, 60);
  assert.equal(r.qaChart.values[0], 40);
  assert.equal(r.qaChart.values[1], null);
  assert.equal(r.qaChart.values.length, 31);
  assert.equal(r.qaChart.values[15], null);
  assert.equal(
    buildReport(source(), day, "2026-12", "Yearly").qaChart.values[10],
    100,
  );
  assert.equal(
    buildReport(source(), day, "2026-12", "Weekly").qaChart.values[2],
    100,
  );
  assert.equal(
    buildReport(source(), day, "2026-12", "Quarterly").qaChart.values.at(-1),
    70,
  );
});
test("Monthly QA covers the entire calendar month while scores stop at today", () => {
  for (const [month, days] of [
    ["2026-02", 28],
    ["2024-02", 29],
    ["2026-04", 30],
    ["2026-12", 31],
  ]) {
    const src = source();
    const today = month + "-15";
    src.evaluations = [today, month + "-16"].map((evaluation_date) => ({
      evaluation_date,
      account_id: 1,
      qa_score: 90,
    }));
    const report = buildReport(src, today, month, "Monthly");
    const chart = report.qaChart;
    assert.equal(report.end, today);
    assert.deepEqual(
      chart.labels,
      Array.from({ length: days }, (_, i) => String(i + 1)),
    );
    for (const values of [chart.values, chart.series[0].values]) {
      assert.equal(values[14], 90);
      assert.deepEqual(values.slice(15), Array(days - 15).fill(null));
    }
  }
});
test("counts distinguish active employees, training history, workdays, account and company exits", () => {
  const r = buildReport(source(), day, "2026-12", "Monthly");
  assert.equal(r.total, 2);
  assert.equal(r.active, 1);
  assert.equal(r.missingHires, 1);
  assert.equal(r.movement[9].hires, 0);
  const ytd = buildReport(source(), day, "2026-12", "Yearly");
  const quarters = buildReport(source(), day, "2026-12", "Quarterly");
  assert.equal(ytd.movement[9].hires, 1);
  assert.equal(r.exitCount, 1);
  assert.equal(r.attrition, 50);
  assert.equal(r.trainees, 1);
  assert.equal(quarters.training.trend[0].rate, 66.67);
  assert.equal(quarters.training.trend[3].rate, null);
  const a = r.accounts[0];
  assert.equal(a.assigned, 1);
  assert.equal(a.attendance, 75);
  assert.equal(a.attrition, 66.67);
  assert.deepEqual(a.traffic, [4, 2, 3]);
  assert.equal(a.health, "Critical");
  assert.equal(r.accounts[1].health, "No check-ins");
  assert.equal(r.accounts[1].attendance, null);
  assert.equal(
    r.attendance.reduce((sum, r) => sum + r.count, 0),
    6,
  );
  assert.doesNotMatch(
    JSON.stringify(r),
    /employee_id|trainee_id|hire_date|employee_email/,
  );
});
test("no invented measurements with empty sources", () => {
  const s = source();
  for (const key of Object.keys(s)) if (Array.isArray(s[key])) s[key] = [];
  const r = buildReport(s, day, "2026-12", "Monthly");
  assert.equal(r.qa, null);
  assert.equal(r.attrition, null);
  assert.deepEqual(r.accounts, []);
});
// Model the paginated database interface and capture the account scopes passed to the traffic RPC.
function mockDatabase(values = [], accounts = []) {
  return {
    fail: false,
    schema() {
      return this;
    },
    from(table) {
      const fail = this.fail;
      let rows =
        table === "employees"
          ? values
          : table === "accounts"
            ? accounts
            : table === "employee_assignments"
              ? accounts.map((a) => ({
                  employee_id: 1,
                  account_id: a.account_id,
                }))
              : [];
      return {
        in(column, allowed) {
          rows = rows.filter((row) => allowed.includes(row[column]));
          return this;
        },
        select() {
          return this;
        },
        order() {
          return this;
        },
        gte() {
          return this;
        },
        lte() {
          return this;
        },
        not() {
          return this;
        },
        range(from, to) {
          if (fail && from > 0) return { error: true };
          return { data: rows.slice(from, to + 1), count: rows.length };
        },
      };
    },
    scopes: [],
    rpc(name, params) {
      assert.equal(name, "get_account_traffic_light_entries");
      assert.equal(params.p_month_start, day);
      assert.equal(params.p_month_end, "2026-12-16");
      this.scopes.push(
        accounts.find((a) => a.account_id === params.p_account_id),
      );
      return this.from("traffic");
    },
  };
}

test("only the seven clients reach account rows, QA series and traffic scopes", async () => {
  const clients = ["BF", "COVA", "DFT", "FLEET", "FLEXAR", "JS", "RM"];
  const accounts = ["HQ", ...clients]
    .reverse()
    .map((account_code, account_id) => ({
      account_code,
      account_id,
      is_active: true,
    }));
  const db = mockDatabase([], accounts);
  const src = await readSources(db, day, day, day);
  assert.deepEqual(db.scopes.map((s) => s.account_code).sort(), clients);
  src.evaluations = accounts
    .filter((a) => a.account_code !== "JS")
    .map(({ account_id }) => ({
      account_id,
      evaluation_date: day,
      qa_score: 80,
    }));
  const report = buildReport(src, day, "2026-12", "Monthly");
  assert.deepEqual(
    report.accounts.map((a) => a.name),
    clients,
  );
  assert.deepEqual(
    report.qaChart.series.map((a) => a.name),
    clients.filter((c) => c !== "JS"),
  );
});

test("independent report reads start before the accounts query resolves", async () => {
  const db = mockDatabase();
  const started = new Set();
  const from = db.from.bind(db);
  db.from = (table) => {
    started.add(table);
    return from(table);
  };
  const report = readSources(db, day, day, day);
  const concurrent = ["accounts", "employee_assignments", "employees", "evaluations"]
    .every((table) => started.has(table));
  await report;
  assert.ok(concurrent);
});

test("database reads page through the server limit and reject partial reports", async () => {
  // Cross two page boundaries so a later request can fail after earlier rows were received.
  const values = Array.from({ length: 2101 }, (_, id) => ({ id }));
  const db = mockDatabase(values);
  assert.deepEqual((await readSources(db, day, day, day)).employees, values);
  db.fail = true;
  await assert.rejects(readSources(db, day, day, day));
});

test("all rates, activity and trend totals use the dashboard window and stop at today", () => {
  const s = source();
  s.assignments.forEach((a) => (a.effective_from = "2020-01-01"));
  const dates = [
    "2021-12-31",
    "2022-01-01",
    "2026-01-01",
    "2026-12-01",
    "2026-12-16",
  ];
  s.evaluations = dates.map((evaluation_date, i) => ({
    evaluation_date,
    qa_score: i * 10,
    account_id: 1,
  }));
  s.events = dates.map((separation_date) => ({
    separation_date,
    exit_scope: "company",
    reason: "Exit",
    from_account_id: 1,
  }));
  s.traffic = dates.map((assessment_date) => ({
    assessment_date,
    account_id: 1,
    employee_id: 1,
    value: "Okay",
  }));
  s.attendance = dates.map((attendance_date) => ({
    attendance_date,
    workforce_employee_id: 1,
    status: attendance_date === "2026-12-01" ? "P" : "A",
  }));
  s.training = dates.map((started_on) => ({
    started_on,
    status: "ENDORSED",
    trainee_id: 1,
  }));
  for (const [period, start, n, qa, attendance] of [
    ["Monthly", "2026-12-01", 1, 30, 100],
    ["Weekly", "2026-12-01", 1, 30, 100],
    ["Quarterly", "2026-01-01", 2, 25, 50],
    ["Yearly", "2026-01-01", 2, 25, 50],
  ]) {
    const r = buildReport(s, day, "2026-12", period);
    assert.equal(r.start, start);
    assert.equal(r.end, day);
    assert.equal(r.estimated, false);
    assert.equal(r.scored, n);
    assert.equal(r.qa, qa);
    assert.equal(r.accounts[0].qa, qa);
    assert.equal(r.accounts[0].attendance, attendance);
    assert.equal(r.accounts[0].checks, n);
    assert.equal(
      r.accounts[0].attrition,
      Number(((100 * n) / (1 + n)).toFixed(2)),
    );
    assert.equal(r.attrition, r.accounts[0].attrition);
    assert.equal(r.exitCount, n);
    assert.equal(r.reasons[0].count, n);
    assert.equal(
      r.movement.reduce((sum, b) => sum + b.exits, 0),
      n,
    );
    assert.equal(
      r.trafficTrend.reduce((sum, b) => sum + b.values[0], 0),
      n,
    );
    assert.equal(r.training.trend.filter((b) => b.rate !== null).length, n);
    assert.equal(r.trainees, 1);
  }
});
// Historical fixtures exercise changes on both sides of the selected cutoff.
test("historical rosters reverse later changes, respect Manila boundaries and flag estimates", () => {
  const s = source();
  s.employees.push({
    id: 3,
    hire_date: "2026-12-01",
    status: { status_name: "Active" },
  });
  s.events.push({
    employee_id: 2,
    exit_scope: "company",
    separation_date: "2026-12-02",
  });
  s.history = [
    {
      employee_id: 1,
      effective_date: "2026-12-10",
      from_status: "Inactive",
      to_status: "Active",
    },
  ];
  s.assignments = [
    {
      employee_id: 2,
      account_id: 1,
      effective_from: "2026-10-01",
      effective_to: "2026-12-01",
    },
  ];
  s.training = [
    {
      trainee_id: 1,
      enrolled_at: "2026-11-30T15:59:00Z",
      archived_at: "2026-11-30T16:00:00Z",
    },
    { trainee_id: 1, started_on: "2026-10-10" },
    { trainee_id: 2, started_on: "2026-12-01" },
    { trainee_id: 3, started_on: "2026-10-01", archived_at: "2026-11-30" },
    { trainee_id: 4, enrolled_at: "2026-11-30T16:00:00Z" },
    { trainee_id: 5, batch: { starts_on: "2026-11-30" } },
  ];
  for (const period of ["Weekly", "Monthly"]) {
    const r = buildReport(s, day, "2026-11", period);
    assert.equal(r.estimated, true);
    assert.equal(r.end, "2026-11-30");
    assert.equal(r.total, 2);
    assert.equal(r.active, 1);
    assert.equal(r.accounts[0].assigned, 1);
    assert.equal(r.trainees, 2);
    assert.equal(r.exitCount, 0);
    assert.equal(r.accounts[0].checks, 0);
  }
});

// Check that the fixed four-week display covers every day of longer months.
test("four weeks include days 29–31 and every day is counted exactly once", () => {
  for (const [month, days] of [
    ["2025-02", 28],
    ["2024-02", 29],
    ["2026-04", 30],
    ["2026-07", 31],
  ]) {
    const s = source();
    s.evaluations = Array.from({ length: days }, (_, i) => ({
      evaluation_date: month + "-" + String(i + 1).padStart(2, "0"),
      qa_score: i + 1,
      account_id: 1,
    }));
    s.events = s.evaluations.map((e) => ({
      exit_scope: "company",
      separation_date: e.evaluation_date,
    }));
    const r = buildReport(s, day, month, "Weekly");
    assert.deepEqual(r.qaChart.labels, [
      "Week 1",
      "Week 2",
      "Week 3",
      "Week 4",
    ]);
    assert.deepEqual(r.qaChart.values, [4, 11, 18, (22 + days) / 2]);
    assert.deepEqual(
      r.movement.map((b) => b.exits),
      [7, 7, 7, days - 21],
    );
    assert.equal(r.exitCount, days);
  }
});
test("annual views cover the selected calendar year, keeping future intervals blank", () => {
  const s = source();
  s.evaluations = [
    "2024-12-31",
    "2025-01-01",
    "2025-03-31",
    "2025-04-01",
    "2025-07-01",
    "2025-12-31",
    "2026-01-01",
  ].map((evaluation_date, i) => ({
    evaluation_date,
    account_id: 1,
    qa_score: i * 10,
  }));
  for (const period of ["Quarterly", "Yearly"]) {
    const r = buildReport(s, day, "2025-02", period);
    assert.equal(r.start, "2025-01-01");
    assert.equal(r.end, "2025-12-31");
    assert.equal(r.estimated, true);
    assert.equal(r.qa, 30);
    assert.equal(r.scored, 5);
    assert.deepEqual(
      r.qaChart.labels,
      period === "Quarterly"
        ? ["Q1", "Q2", "Q3", "Q4"]
        : [
            "Jan",
            "Feb",
            "Mar",
            "Apr",
            "May",
            "Jun",
            "Jul",
            "Aug",
            "Sep",
            "Oct",
            "Nov",
            "Dec",
          ],
    );
    assert.deepEqual(
      r.qaChart.values,
      period === "Quarterly"
        ? [15, 30, 40, 50]
        : [10, null, 20, 30, null, null, 40, null, null, null, null, 50],
    );
    const partial = buildReport(s, "2025-04-01", "2025-01", period);
    assert.equal(partial.end, "2025-04-01");
    assert.equal(partial.qa, 20);
    assert.equal(partial.qaChart.values.at(-1), null);
    assert.equal(partial.movement.at(-1).hires, null);
    assert.equal(partial.trafficTrend.at(-1).values[0], null);
  }
});

test("traffic lines split each interval by account and status without counting future days", () => {
  const s = source();
  s.assignments.push({ ...s.assignments[0], account_id: 2 });
  s.traffic.push({
    account_id: 2,
    employee_id: 1,
    assessment_date: "2026-12-11",
    value: "Shaky",
  });
  for (const period of ["Weekly", "Monthly", "Quarterly", "Yearly"]) {
    const report = buildReport(s, day, "2026-12", period);
    const bucket = report.trafficTrend.find((b) => b.values[0] === 4);
    assert.deepEqual(bucket.accounts, [
      { name: "BF", counts: [4, 2, 3] },
      { name: "COVA", counts: [0, 1, 0] },
    ]);
    assert.deepEqual(bucket.values, [4, 3, 3]);
    assert.deepEqual(
      report.trafficTrend.map((b) => b.label),
      report.qaChart.labels,
    );
    if (period === "Monthly" || period === "Weekly") {
      assert.equal(report.trafficTrend.at(-1).accounts[0].counts, null);
    }
  }
});
