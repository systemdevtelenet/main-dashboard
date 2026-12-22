#!/usr/bin/env bash
# Use a local Next build or the release image. All fixture services use loopback.
set -euo pipefail
# Isolate browser state and temporary logs from other test runs in the same worktree.
session="$(agent-browser session id --scope worktree --prefix insights)-$$"
browser() { agent-browser --session "$session" "$@"; }
log=$(mktemp -d)
pids=()
cleanup() {
  browser close >/dev/null 2>&1 || true
  if [[ -s "$log/web.cid" ]]; then
    docker stop -t 5 "$(cat "$log/web.cid")" >/dev/null 2>&1 || true
  fi
  for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
  rm -f "$log"/{mock,sandbox,web,web.cid}
  rmdir "$log"
}
trap cleanup EXIT
# Point the built app at the local fixtures and disable external analysis.
export SUPABASE_URL=http://127.0.0.1:3198 SUPABASE_PUBLISHABLE_KEY=mock SUPABASE_SERVICE_ROLE_KEY=mock-server
export APP_ORIGIN=http://127.0.0.1:3199 INSIGHTS_READ_URL=postgresql://postgres@127.0.0.1:5498/postgres
export INSIGHTS_AI_ENABLED=false GROQ_API_KEY='' INSIGHTS_DATABASE_URL=''
node tests/insights-mock.mjs >"$log/mock" 2>&1 & pids+=("$!")
node --import tsx tests/insights-sandbox.ts >"$log/sandbox" 2>&1 & sandbox=$!
pids+=("$sandbox")
if [[ -n "${INSIGHTS_TEST_IMAGE:-}" ]]; then
  # Host networking lets the Linux container reach the two local fixture services.
  docker run --rm --cidfile "$log/web.cid" --network host \
    -e SUPABASE_URL -e SUPABASE_PUBLISHABLE_KEY -e SUPABASE_SERVICE_ROLE_KEY \
    -e APP_ORIGIN -e INSIGHTS_READ_URL -e INSIGHTS_AI_ENABLED \
    "$INSIGHTS_TEST_IMAGE" node node_modules/next/dist/bin/next start \
    --hostname 127.0.0.1 --port 3199 >"$log/web" 2>&1 &
else
  node_modules/.bin/next start --hostname 127.0.0.1 --port 3199 >"$log/web" 2>&1 &
fi
pids+=("$!")
# Wait for both the synthetic briefing and the login page before starting browser assertions.
for i in {1..60}; do
  for pid in "${pids[@]}"; do kill -0 "$pid"; done
  if grep -q Ready "$log/sandbox" && curl -fsS "$APP_ORIGIN/login" >/dev/null 2>&1; then break; fi
  sleep 0.5
done
grep -q Ready "$log/sandbox"
# Verify the API gate before the browser receives any session cookies.
[[ "$(curl -sS -o /dev/null -w '%{http_code}' "$APP_ORIGIN/api/ai-insights/briefing")" = 401 ]]
# Landing only routes the request. A cookie hint alone must never grant access.
[[ "$(curl -sS -o /dev/null -w '%{redirect_url}' "$APP_ORIGIN/")" = "$APP_ORIGIN/login" ]]
[[ "$(curl -sS -o /dev/null -w '%{redirect_url}' -b ctnp-dashboard-approval=invalid "$APP_ORIGIN/")" = "$APP_ORIGIN/dashboard" ]]
[[ "$(curl -sS -L -o /dev/null -w '%{url_effective}' -b ctnp-dashboard-approval=invalid "$APP_ORIGIN/")" = "$APP_ORIGIN/login" ]]
browser open "$APP_ORIGIN/login"
browser wait '#dashboard-username'
browser fill '#dashboard-username' sales@example.test
browser fill '#dashboard-password' CTNP-0012
browser click 'button[type=submit]'
browser wait --text 'Attendance rate decreased'
# Check the comparison panel and the coverage explanation inside the expandable evidence.
browser wait '[aria-label="Key metrics"]'
[[ "$(browser eval 'document.querySelector(".insight-layout aside dl").innerText.includes("97%") && document.querySelectorAll(".insight-layout aside [style*=width]").length === 2')" = true ]]
browser click '.insight-layout details > summary'
browser wait --text 'Some data could not be verified.'
[[ "$(browser eval '!!document.querySelector("#insight-warnings") && !document.querySelector("#insight-warnings :is(details, button, [hidden])")')" = true ]]
browser click '.insight-layout details > summary'
# Keep a page marker to distinguish a live update from a full navigation.
browser eval 'window.insightsTest = true'
browser find role button click --name Yearly
browser wait --fn 'document.querySelector("button[aria-pressed=true]")?.innerText === "Yearly"'
browser wait --text 'Attendance rate decreased'
browser click '[aria-label="Refresh AI insights"]'
browser wait '.insight-loader'
# The loader replaces the prior answer until the worker finishes.
assert_loading() {
  [[ "$(browser eval '!!document.querySelector(".insight-loader .insight-circuit .insight-signal") && document.querySelector(".insight-loader [role=status]")?.textContent === "Analyzing...." && !document.querySelector(".insights :is(.insight-copy, .insight-layout, aside, details, .insight-footer)") && !document.querySelector(".insights").innerText.includes("Attendance rate decreased")')" = true ]]
}
assert_loading
sleep 6
assert_loading
# Let the fixture publish a recovery and verify the selected dashboard interval survives it.
kill -USR2 "$sandbox"
for i in {1..22}; do
  if [[ "$(browser eval 'document.querySelector(".insights").innerText.includes("returned to range")')" = true ]]; then break; fi
  sleep 2
done
[[ "$(browser eval 'window.insightsTest && document.querySelector(".insights").innerText.includes("returned to range") && document.querySelector("button[aria-pressed=true]")?.innerText === "Yearly"')" = true ]]
browser wait --fn '!document.querySelector(".insight-loader")'
# A second manual request should show temporary feedback and restore the briefing.
browser click '[aria-label="Refresh AI insights"]'
browser wait --text 'A review was requested within the last five minutes.'
browser wait '.insight-layout aside'
browser wait '.insight-footer'
[[ "$(browser eval '!document.querySelector(".insight-loader")')" = true ]]
browser wait --fn '!document.body.innerText.includes("A review was requested within the last five minutes.")'
echo "Verified response-driven loader, review throttling, briefing refresh, session gate and independent dashboard filters."
