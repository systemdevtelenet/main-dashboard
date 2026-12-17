import http from "node:http";
// Build synthetic auth responses for the loopback browser fixture only.
const encode = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");
const user = (email) => ({
  email,
  id: "mock",
  aud: "authenticated",
  role: "authenticated",
  email_confirmed_at: new Date().toISOString(),
  user_metadata: { position: "CSO" },
  app_metadata: {},
});
http
  .createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    const url = new URL(req.url, "http://localhost");
    const send = (data) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(data));
    };
    // Return predictable session claims so the dashboard can exercise its approval flow.
    if (url.pathname === "/auth/v1/token") {
      const { email, password } = JSON.parse(raw);
      if (email !== "sales@example.test" || password !== "CTNP-0012") {
        res.statusCode = 400;
        return send({ message: "invalid_credentials" });
      }
      const exp = Math.floor(Date.now() / 1000) + 3600;
      return send({
        user: user(email),
        access_token: [
          encode({ alg: "HS256", typ: "JWT" }),
          encode({ email, exp, sub: "mock", session_id: "mock-session" }),
          encode("mock"),
        ].join("."),
        refresh_token: "fake",
        token_type: "bearer",
        expires_in: 3600,
        expires_at: exp,
      });
    }
    if (url.pathname === "/auth/v1/user") {
      const email = JSON.parse(
        Buffer.from(req.headers.authorization.split(".")[1], "base64url"),
      ).email;
      return send(user(email));
    }
    // Report queries use a small set of related rows dated in the current Manila month.
    if (url.pathname.startsWith("/rest/v1/") && !url.searchParams.get("or")) {
      const month = new Date(Date.now() + 8 * 3600000)
        .toISOString()
        .slice(0, 7);
      const date = month + "-01";
      const counts = {
        okay: 4,
        shaky: 1,
        accountRemoved: 0,
        terminated: 0,
        resigned: 0,
      };
      const data = {
        employee_separation_history: [],
        get_account_traffic_light_entries: [
          { employee_id: 1, assessment_date: date, value: "Okay" },
        ],
        accounts: [
          { account_id: 2, account_code: "RM", is_active: true },
          { account_id: 1, account_code: "JS", is_active: true },
        ],
        employees: Array.from({ length: 10 }, (_, id) => ({
          id,
          hire_date: date,
          status: { status_name: "Active" },
        })),
        employee_assignments: [
          {
            employee_id: 1,
            account_id: 1,
            effective_from: date,
            effective_to: null,
          },
        ],
        operation_system_attrition_events: [
          {
            from_account_id: 1,
            exit_scope: "company",
            separation_date: date,
            reason: "RESIGNED",
          },
        ],
        attendance_logs: [
          { workforce_employee_id: 1, attendance_date: date, status: "P" },
        ],
        trainee_enrollments: [
          {
            trainee_id: 1,
            archived_at: null,
            started_on: date,
            status: "ENDORSED",
          },
        ],
        evaluations: [
          { evaluation_date: month + "-09", account_id: 2, qa_score: 94 },
          { evaluation_date: date, account_id: 2, qa_score: 75 },
          { evaluation_date: month + "-09", account_id: 1, qa_score: 99 },
          { evaluation_date: date, account_id: 1, qa_score: 93 },
        ],
        get_dashboard_traffic_lights: {
          currentFriday: date,
          accounts: [{ accountId: 1, statusCounts: counts }],
          weeklyTrend: [{ friday: date, statusCounts: counts }],
        },
      }[url.pathname.split("/").at(-1)];
      // Include the exact row count expected by the application's pagination helper.
      if (Array.isArray(data))
        res.setHeader(
          "Content-Range",
          "0-" + (data.length - 1) + "/" + data.length,
        );
      return send(data);
    }
    // Directory lookups use the email filter to select a fixture role and position.
    if (url.pathname === "/rest/v1/employees") {
      const name = url.searchParams.get("or").match(/([a-z]+)@/)[1];
      return send([
        {
          employee_code: "0012",
          role: { role_name: name === "staff" ? "Staff" : "Admin" },
          status: { status_name: "Active" },
          employee_email: name + "@example.test",
          employee_name: "Test " + name,
          position: {
            position_name:
              name === "chief"
                ? " Chief Executive Officer "
                : name === "cso"
                  ? "CSO"
                  : "Chief Sales Officer",
          },
        },
      ]);
    }
    if (url.pathname === "/auth/v1/logout") {
      res.writeHead(204);
      return res.end();
    }
    res.statusCode = 404;
    send({});
  })
  .listen(3198, "127.0.0.1");
