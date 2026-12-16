#!/usr/bin/env bash
# Run after npm run build. Loopback fixtures only, including authentication.
set -euo pipefail
session="$(agent-browser session id --scope worktree --prefix insights)-$$"
browser() { agent-browser --session "$session" "$@"; }
log=$(mktemp -d)
pids=()
cleanup() {
  browser close >/dev/null 2>&1 || true
  for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
  rm -f "$log"/{mock,sandbox,web}
  rmdir "$log"
}
trap cleanup EXIT
export SUPABASE_URL=http://127.0.0.1:3198 SUPABASE_PUBLISHABLE_KEY=mock SUPABASE_SERVICE_ROLE_KEY=mock-server
export APP_ORIGIN=http://127.0.0.1:3199 INSIGHTS_READ_URL=postgresql://postgres@127.0.0.1:5498/postgres
export INSIGHTS_AI_ENABLED=false GROQ_API_KEY='' INSIGHTS_DATABASE_URL=''
node tests/insights-mock.mjs >"$log/mock" 2>&1 & pids+=("$!")
node --import tsx tests/insights-sandbox.ts >"$log/sandbox" 2>&1 & sandbox=$!
pids+=("$sandbox")
node_modules/.bin/next start --hostname 127.0.0.1 --port 3199 >"$log/web" 2>&1 & pids+=("$!")
for i in {1..60}; do
  for pid in "${pids[@]}"; do kill -0 "$pid"; done
  if grep -q Ready "$log/sandbox" && curl -fsS "$APP_ORIGIN/login" >/dev/null 2>&1; then break; fi
  sleep 0.5
done
grep -q Ready "$log/sandbox"
[[ "$(curl -sS -o /dev/null -w '%{http_code}' "$APP_ORIGIN/api/ai-insights/briefing")" = 401 ]]
browser open "$APP_ORIGIN/login"
browser wait '#dashboard-username'
browser fill '#dashboard-username' sales@example.test
browser fill '#dashboard-password' CTNP-0012
browser click 'button[type=submit]'
browser wait --text 'Attendance rate decreased'
browser wait --text 'Some data could not be verified.'
[[ "$(browser eval '!!document.querySelector("#insight-warnings") && !document.querySelector("#insight-warnings :is(details, button, [hidden])")')" = true ]]
browser eval 'window.insightsTest = true'
browser find role button click --name Yearly
browser wait --fn 'document.querySelector("button[aria-pressed=true]")?.innerText === "Yearly"'
browser wait --text 'Attendance rate decreased'
browser click '[aria-label="Refresh AI insights"]'
browser wait '.insight-loader'
# Hold the worker beyond the former fixed delay. The existing briefing stays readable.
sleep 6
[[ "$(browser eval '!!document.querySelector(".insight-loader svg") && document.querySelector(".insights").innerText.includes("Attendance rate decreased")')" = true ]]
kill -USR2 "$sandbox"
for i in {1..22}; do
  if [[ "$(browser eval 'document.querySelector(".insights").innerText.includes("returned to range")')" = true ]]; then break; fi
  sleep 2
done
[[ "$(browser eval 'window.insightsTest && document.querySelector(".insights").innerText.includes("returned to range") && document.querySelector("button[aria-pressed=true]")?.innerText === "Yearly"')" = true ]]
browser wait --fn '!document.querySelector(".insight-loader")'
browser click '[aria-label="Refresh AI insights"]'
browser wait --text 'A review was requested within the last five minutes.'
[[ "$(browser eval '!document.querySelector(".insight-loader")')" = true ]]
echo "Verified response-driven loader, review throttling, briefing refresh, session gate and independent dashboard filters."
