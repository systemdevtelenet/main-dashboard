# AI Insights

## Deployment status

The web UI can run with monitoring unconfigured. The organization must approve a database change, the downstream processing of aggregates, model choice, policy thresholds and hosting before enabling the corresponding services. An API key alone does not enable analysis. No production credentials or test fixtures belong in application artifacts.

## On-demand analysis on Vercel

Use the dashboard's existing Supabase authentication and service credentials. Set server-side `INSIGHTS_AI_ENABLED=true`, `INSIGHTS_LOCAL_MODEL` (the Groq model ID) and `GROQ_API_KEY` in Production. Leave both `INSIGHTS_READ_URL` and `INSIGHTS_DATABASE_URL` unset and redeploy. Disable analysis by setting the flag to `false` and redeploying.

Opening the dashboard as an authorized executive starts one same-origin review automatically. **Refresh** requests another review. The server reads the latest Supabase records, checks comparable periods and sends validated aggregates to Groq. If data is insufficient, it skips the provider. Changing filters or returning to an open tab does not start another review. The result is independent of dashboard filters.

Each warm function instance shares a review for up to five minutes across authorized executives. After that, it checks the sources again and can reuse the last successful analysis when the evidence has not materially changed. The check time advances independently of the analysis time. Cold starts or concurrent instances can trigger additional requests. Configure provider spending limits since this mode has no shared budget ledger. It has no scheduled checks, durable history or archived roster comparisons. The separate worker and SQL setup below apply to continuous monitoring only.

## Discuss dashboard

Opening the chat makes no provider call. Sending a question posts it to `/api/dashboard/discussion`, which verifies the executive session, same-origin header and server signature on the selected report snapshot. Groq receives the question, up to six prior messages and report aggregates. Users should leave personal details out of the chat. The app keeps the conversation in component memory until a new chat, filter change or page reload. It does not save chat to the worker database.

QA comparisons use two adjacent seven-day windows ending on the latest completed day in the selected report. The server calculates per-account averages, counts, scores below 90 and the overall percentage-point change. Missing weeks stay unavailable. Replies are model-generated interpretations, so verify claims against the report. The worker’s validated publication workflow remains separate.

Use `GROQ_API_KEY`, `INSIGHTS_LOCAL_MODEL` (or the configured model) and `INSIGHTS_AI_ENABLED=true` on the web server. Local development with a local model and no remote database URLs follows the local worker opt-in. Explicit false disables chat. The chat route allows ten requests per minute per web instance and applies the configured input, output, daily and monthly token limits in memory, separately from worker usage. Restarts reset these counters and replicas have independent allowances. Set provider spending limits for shared deployments.

## Local development on Linux

The briefing endpoint reads stored results. Groq only processes queued events. A valid provider key alone cannot supply the briefing store.

On a single-user Linux machine without direct database URLs, `npm run dev` starts the worker when `.env.local` exists and `INSIGHTS_LOCAL_MODEL` is set. An existing worker keeps running independently. With an empty model setting, run `npm run insights:local` separately for monitoring only. The local worker reads `.env.local` and requires the existing Supabase URL and service role key. It does not install triggers or change the Supabase project. It polls every five minutes independently of the browser. The dev launcher watches imported worker modules and checks the sources at worker startup so code changes take effect alongside the UI. Restart the process that launched the worker after changing environment settings.

- For monitoring only, leave `INSIGHTS_LOCAL_MODEL` empty or set `INSIGHTS_AI_ENABLED=false`. After approval for local aggregate processing, set `INSIGHTS_LOCAL_MODEL=openai/gpt-oss-20b` and supply `GROQ_API_KEY`. Setting the local model opts into Groq for validated events on this worker only. Model settings in the production deployment section are separate.
- A private PGlite data directory at `~/.ctnp-insights-<hash>/state` stores analytics between restarts. The hash isolates each project path and source URL. A Linux socket in the same user-only directory serves development reads. No TCP port opens. Treat that directory and all processes running under the same OS identity as privileged. Never sync the directory to a public location. Local mode requires the dev dependencies and refuses explicit production connection settings.
- If no store is configured, the authenticated briefing endpoint returns an empty initialization state. The UI disables review until a store is available. A configured database that fails a query still returns HTTP 503. Check worker logs and the authenticated status route for source failures or pending analyses. The model does not run on browser polls.
- Production builds ignore this local socket. Use the separate PostgreSQL roles and supervised worker below for a deployment. Do not use the local store for shared hosting.

## Components and trust boundaries

- The existing Next.js application authenticates an active admin with the CSO or Chief Sales Officer position through the existing Supabase session and dashboard proof. The API rechecks authorization on every call. This is an organization-wide role. Account views are limited to BF, COVA, DFT, FLEET, FLEXAR, JS and RM. Do not extend access to account-only users without adding server-side per-principal scoping for aggregates and history.
- A separate supervised Node process runs `insights/worker.ts`. It reads Supabase through server-only credentials, uses existing report helpers and the Traffic Lights RPC, and writes aggregates to a private schema on the same PostgreSQL database. Service-role credentials are privileged. The collector only issues reads, but the credential itself is not read-only. Restrict the runtime, secrets and egress accordingly.
- `insights/sources.ts` paginates selected columns and checks counts and row keys. Dated sources load up to 98 calendar days. Normal checks replace the last eight days in a process-local cache. Hourly, scheduled, manual and source-triggered reviews reload history. Undated directories, schedules, enrollments, trainee attendance and traffic reads still need full relevant reads. Check query plans, indexes on source date and join columns and API load in staging before scaling. REST reads do not share a single cross-table transaction.
- `insights/metrics.ts` defines formulas, units, scopes, validation and tuning. `insights/engine.ts` detects changes and orders findings. `insights/service.ts` handles monitoring, event deduplication, queue leases, budget reservations, versioning and transactional publication. Evidence is embedded in immutable event and history versions. Daily snapshots hold the latest observation per metric and scope. The settings row records the registry and overrides for inspection.
- `insights/reasoning.ts` passes only aggregate evidence to an explicitly enabled Groq JSON model. Historical snapshots from 7, 30 and 90 days ago, related metrics, targets and account comparisons are available via one additional scoped request. There is no SQL tool. A strict parser accepts only event IDs, scoped evidence references and controlled analytical choices. It rejects arbitrary text, numerical claims and incompatible interpretations. The backend renders dates, metrics, attribution, possible implications and recommendations. This constrains the range of possible narratives. The model can abstain. It cannot change business data, assign work or make personnel decisions.
- The dashboard polls published results every 30 seconds while visible and on reconnection. Polling never submits analysis. A network failure keeps the previous briefing visible with a warning. The account table retains the dashboard's original Traffic Light precedence and period. AI observations use their own labeled periods and do not set health classifications.

## Deploy in stages

1. Use a staging copy with synthetic or authorized data. Install with `npm ci`, then run `npm test`, `npm run lint` and `npm run build`. Use the same supported Node runtime for web and worker. Local verification used Node 26. The worker requires the source tree and production dependencies including tsx.
2. Have a DBA provision separate login roles named `ctnp_ai_worker` and `ctnp_ai_reader` with secure credentials, no ownership, superuser, BYPASSRLS or inherited business roles. Review inherited PUBLIC privileges. Keep the new schema out of PostgREST exposed schemas. Use verified TLS, a trusted CA and a direct or session-pooled connection. Allow up to four connections per process.
3. As the schema owner, review and apply the following scripts in order. The last one adds small statement triggers on existing source tables and requires separate approval. It only queues a coalesced change notification. Monitoring still runs every five minutes without triggers. Check the table list against the deployed schemas since unavailable tables are skipped. The scripts use short lock timeouts. Retry during a maintenance window if contended.

```sh
psql -X -v ON_ERROR_STOP=1 -f database/ai-insights.sql
psql -X -v ON_ERROR_STOP=1 -f database/ai-access.sql
psql -X -v ON_ERROR_STOP=1 -f database/ai-events.sql
```

4. Supply environment values through the hosting secret manager. Keep the owner connection out of both services. Supply no public browser environment variables for this feature.

| Variable | Process | Value |
| --- | --- | --- |
| SUPABASE_URL | both | Existing project URL |
| SUPABASE_PUBLISHABLE_KEY | web | Existing publishable key or existing SUPABASE_ANON_KEY fallback |
| SUPABASE_SERVICE_ROLE_KEY | both | Server-only directory and source access |
| APP_ORIGIN | web | Canonical HTTPS origin without trailing slash for POST checks |
| INSIGHTS_READ_URL | web | PostgreSQL URI for ctnp_ai_reader |
| INSIGHTS_DATABASE_URL | worker | PostgreSQL URI for ctnp_ai_worker |
| INSIGHTS_CONFIG | worker | Strict JSON configuration, defaults to an empty object |
| INSIGHTS_AI_ENABLED | worker | Only the literal true enables external processing |
| GROQ_API_KEY | worker | Approved secret required for external processing |

5. Start the web application normally. Start `npm run insights` as a persistent service with restart on failure and graceful shutdown, independently of Next.js and browser sessions. Begin with external processing disabled. For one staging iteration use `node --env-file=/secure/path/worker.env --import tsx insights/worker.ts --once`. This still writes analytics records and can process a batch if enabled. The worker does not automatically load Next.js environment files.
6. Inspect coverage, source load, job counts, trigger latency and permissions in staging. Confirm that the reader cannot modify business or analytics tables and that anonymous requests fail. Approve the selected Groq model, data processing terms, token budget, model context size and rate limits. Test JSON compatibility with synthetic data. Only then set the model and provider secret, enable processing, restart and check publication and audit records. Recheck pending events before enabling external processing.
7. To pause, disable the provider and restart for monitoring only. For full rollback stop the worker, unset the web read URL, restart the web process and run `database/ai-pause.sql` as owner. This removes these invalidation triggers and revokes schema usage while retaining history. To resume, reapply access and approved event scripts. No source records need changing.

## Configuration and calibration

Example worker configuration for staging. Replace the model placeholder only after approval. No numeric threshold in this guide is an approved policy.

```json
{
  "zone": "Asia/Manila",
  "daily": "08:00",
  "close": "23:59",
  "weekly": 1,
  "debounce": 120,
  "cooldown": 900,
  "attempts": 3,
  "model": "<approved-json-model>",
  "strongModel": "",
  "prices": {},
  "input": 24000,
  "output": 1500,
  "dailyTokens": 50000,
  "monthlyTokens": 500000,
  "weights": {"impact":35,"urgency":25,"magnitude":20,"cross":10,"novelty":10},
  "tuning": {"qa":{"threshold":3},"qa/RM":{"minimum":30}}
}
```

- The loop checks for work every 15 seconds when idle. Five-minute monitoring, hourly reviews, daily and close times, weekly review on the configured weekday (Sunday is 0), and the first check after a month boundary use the configured timezone. A startup run initializes the registry. Reviews refresh rolling windows and reevaluate the briefing. Weekly and monthly reviews do not produce separate calendar reports. A slow cycle can delay the next check. The UI displays management timestamps in Philippine time.
- Debounce and cooldown are in seconds. Changes within the trigger window coalesce. Critical or materially worsening events bypass the analysis cooldown. A PostgreSQL advisory lock serializes claims. There is one in-flight batch of up to three events, a 120-second job lease and a four-minute monitoring lease. A budget block ends the current attempt immediately. The dashboard shows “AI budget paused” and monitoring can submit unchanged, still eligible evidence again after the daily or monthly reset in the configured time zone. Transient failures retry with exponentially increasing minute delays up to the configured attempt limit. Old evidence expires after 24 hours in the queue. A failed batch may be reconsidered after a material change or manual review.
- Each request reserves one token per UTF-8 byte of its serialized messages plus the full output allowance against both budgets. The input ceiling limits message size in bytes. The output limit is in model tokens. Allow room for a possible second request. A failed or interrupted request retains its reservation. Provider usage reconciles successful reservations. Set prices by exact model ID to a pair of input and output prices per million tokens in the same currency. Unconfigured cost stays null. Critical or cross-system analysis can use strongModel. Timeout is 25 seconds per request.
- Use registry keys and optional /ACCOUNT suffixes. Per-account values take precedence. Overrides include enabled, threshold in percentage points or native units, minimum observations, age in days since the last record relative to the period end, importance from 0 to 100, frequency in minutes, target and critical. Only use directionally meaningful, approved target and critical values. They default to null. The registry is code-controlled. Restart the worker to pick up environment changes.
- Review false positives and missed changes against multiple closed periods and human review before approving thresholds. For seven-day metrics with nine valid preceding non-overlapping weeks, twice the upper median absolute weekly change sets a lower bound on the configured change threshold. A seven-day consistently directional movement can trigger at 75% of threshold. A target or critical breach is checked separately. A recovery without a target uses the original baseline with a quarter-threshold tolerance.
- Priority weights sum to 100. Severity overrides can place critical issues first. The current leader keeps its place for differences under four points except when a critical finding takes precedence. Related contemporaneous changes must overlap in scope and time and come from distinct domains and sources. They are associations only. The briefing groups repeated views, normally shows five developments and includes every critical finding. Older active items remain inspectable. Resolved and favorable or neutral active items age out of the displayed set after seven days. Unresolved concerns persist with dated evidence.
- To add a metric, register the definition, add its scoped calculation and source projection to the collector, provide warnings and baseline handling, review permissions and trigger coverage, and add fixture tests. The detector, queue and provider use the common evidence type.

## Coverage and interpretation

| Domain | Calculation and withholding rules |
| --- | --- |
| Quality | Mean of valid scored evaluations, coverage of active Customer Service Associates with an Agent assignment at cutoff, repeated scores below the existing 90 reporting benchmark, and intraday scores by submission time on the evaluation date against the same weekday and minute last week. The benchmark is not a configured target. Repeated low results cannot identify specific rubric defects. |
| Attendance | P, L and U count as attended against P, L, U and A. Other codes including rest and leave are excluded. Duplicate employee-days invalidate the window. Compare seven days ending two days before the business date with the preceding seven days. Shift breakdowns require one applicable schedule and enough observations. This is a conservative delay, not a verified live shift-close signal. |
| Operations | Preserve the existing Okay, Shaky and Exit statuses through the dashboard RPC and helper. Compare saved check-in shares and matched Okay to Shaky changes seven days apart. Account and LOB movements are separate from company exits. |
| Workforce and staffing | Use current employee and Active records, hire dates, tenure bands, documented company exit reasons, account movements and departures divided by active plus departures. No inferred departures from inactive counts. Current roster measures require a stored snapshot from seven or thirty days earlier. More than 10% missing hire dates suppresses hire and tenure comparisons. |
| Training | Use dated completions and endorsements for batches past their end date, mapped session attendance and explicit percentage assessments. Missing outcome dates, unsupported assessment scales or insufficient samples can block publication. There is no verified trainee-to-employee linkage for post-endorsement QA. |

Evaluation coverage counts each eligible employee once per scope, even across multiple assignments. A scored evaluation must match both the employee and an account assigned at the period end. The calculation uses the directory position, dated assignment role, hire date when known, and employment status reconstructed from recorded changes and company exits. The directory supplies current positions, so historical promotions may affect earlier comparisons. QA score averages and attrition retain their own populations.

Except for intraday QA, lagged attendance and current roster metrics, the registry compares closed seven- or thirty-day windows through yesterday against equal preceding windows. No missing source is automatically scored as zero. Recency checks use available record dates and read errors. There is no authoritative synchronization watermark. Confirm the attendance code mapping, shift timing, batch closure semantics and assignment completeness with system owners. Before enabling a metric with incomplete mappings, reconcile with source reports or disable it.

The read-only December 15, 2026 Manila check had stale attendance, no work schedules, 250 missing hire dates, no completion dates and no usable mapped assessment results. Six of 188 metric and scope combinations passed the initial comparisons, all in Quality. These observations describe that check only. No production baseline history was seeded.

## Operations and testing

Authenticated GET routes under `/api/ai-insights` include the root or `/briefing`, `/status`, `/{eventId}`, `/{eventId}/evidence` and `/{eventId}/history`. History returns up to 100 versions for the issue. POST `/reanalyze` with the same origin and `X-Insights-Review: 1` requests an asynchronous review, globally limited to one per five minutes. When AI is enabled and there are no active findings or queued alerts, a routine review sends up to 24 valid aggregate comparisons to Groq, ordered by absolute change relative to each threshold. Groq selects a primary comparison, optional context from the same domain, scope and periods, and a follow-up action. It may abstain. The server validates the selection and renders verified values. Routine observations are separate from metric alerts and expire when the evidence changes or alerts take precedence. Routine observations compare against the last reviewed shortlist, so small corrections accumulate. A new reporting window, formula, direction reversal, change of at least one tenth of the metric threshold, sample change of at least 5%, or shift of at least one percentage point in the share of QA scores below 90% warrants review. When only some comparisons change, only those go to the model. Removed comparisons invalidate the prior shortlist. Ordinary polling still stores fresh snapshots, while the displayed observation retains the readings and time of its analysis. Alert detection runs first and is independent of these routine review rules. Manual review can retry failed or withheld results. During a manual review the centered loader temporarily replaces the response, key metrics and timestamps. The latest available briefing returns when the review ends.

Inspect status for runs, validation limits, durations from start and finish, recent jobs, request errors, usage and event counts. Correlate worker JSON logs with run and lease IDs. Alert on failed runs, no successful check for ten minutes, persistent backlogs, repeated rejected output or budget exhaustion. A request can succeed at the provider but fail validation in the job. Resolve the source, policy, credentials, context size or budget issue before requesting another review. No raw prompts need logging.

The close cycle prunes daily snapshots, request accounting and manual audit rows older than 400 days and unreferenced runs older than 401 days. Event evidence, job records, analytical history, linked runs and published briefings remain for audit. Approve a long-term retention and backup policy before launch. Review database storage growth and restore procedures separately.

- `npm test` uses isolated fixtures, an in-memory PostgreSQL implementation and a fake model. It tests the adaptive priority timeline, lifecycle, thresholds, validation, idempotence, stale jobs, permissions, migration triggers, queues, provider errors, budgets, dashboard calculations and authentication.
- After building, run `bash tests/insights-browser.sh` with agent-browser and its browser installed. Use a disposable local environment with loopback ports 3198, 3199 and 5498 free. The script starts a mock Supabase API, a synthetic database and the built app, verifies rejection before login, signs in with a test account, switches to Yearly and waits for a simulated recovery without page reload. It never starts the real worker or calls an AI provider.
- Staging still needs a real managed PostgreSQL concurrency and load test, source reconciliation, approved model compatibility and failure drills. The local suite cannot establish production availability, model quality, or approval of business policies.
