"use client";
import { useEffect, useEffectEvent, useState } from "react";
import InsightMetrics, { chartContext } from "./insight-metrics";
import {
  CalendarDays,
  ArrowRight,
  Activity,
  CircleAlert,
  ChevronDown,
  Clock3,
  Lightbulb,
  MessageCircle,
  RefreshCw,
  Sparkles,
  ScanLine,
} from "lucide-react";
import {
  describeChange,
  explainFinding,
  metricName,
  nextStep,
  sampleUnit,
  period,
} from "../insights/presentation";
import { coverageSummary } from "./insight-coverage";
import type { Briefing } from "../insights/api";
import type { Finding } from "../insights/engine";
import type { Evidence } from "../insights/metrics";

// Display both worker and publication timestamps in the dashboard's business time zone.
const fmt = new Intl.DateTimeFormat("en-PH", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Manila",
});
const stamp = (v?: string | null) => (v ? fmt.format(new Date(v)) : "—");
export function useBriefing() {
  const [data, setData] = useState<Briefing>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [sending, setSending] = useState(false);
  const onDemand = !!data?.onDemand;
  const [requested, setRequested] = useState("");
  const [priorPublication, setPriorPublication] = useState<string>();
  // Poll more frequently while the first analysis is pending and there is no briefing to show.
  const awaitingAnalysis =
    !data?.top.length && data?.status === "Analysis queued";

  // Clear temporary review feedback separately from persistent connection errors.
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // Serverless reviews return a result directly. Worker reviews return a queue timestamp.
  async function review(current = data) {
    if (sending || requested) return;
    setNotice("");
    setSending(true);
    try {
      const res = await fetch("/api/ai-insights/reanalyze", {
        method: "POST",
        headers: { "X-Insights-Review": "1" },
        signal: AbortSignal.timeout(current?.onDemand ? 115000 : 12000),
      });
      if (res.status === 401 || res.status === 403) {
        window.location.replace("/login");
        return;
      }
      if (res.status === 429) {
        setNotice("A review was requested within the last five minutes.");
        return;
      }
      if (!res.ok) throw Error();
      const result = await res.json();
      if (result.onDemand) {
        if (current?.checked && result.checked === current.checked)
          setNotice(
            "Showing the latest analysis. Reviews are reused for up to five minutes.",
          );
        else if (current?.top[0] && current.top[0].id === result.top[0]?.id)
          setNotice("No material change. Showing the last verified analysis.");
        setData(result);
        setError("");
        return;
      }
      if (!result.accepted || !result.requested) throw Error();
      setPriorPublication(current?.published ?? undefined);
      setRequested(result.requested);
    } catch {
      setNotice(
        current?.onDemand
          ? "Analysis could not finish. Please try again in a moment."
          : "Unable to request a review. Please try again.",
      );
    } finally {
      setSending(false);
    }
  }

  // Start the initial review from the authenticated availability response.
  // The on-demand mode then stops polling, including on tab and filter changes.
  const startReview = useEffectEvent((body: Briefing) => void review(body));

  // Each polling cycle owns its requests so a late response cannot replace a newer review.
  useEffect(() => {
    if (onDemand) return;
    let busy = false;
    const controller = new AbortController();
    async function load() {
      // Skip overlapping reads and resume when the tab becomes visible.
      if (controller.signal.aborted || busy || document.hidden) return;
      busy = true;
      try {
        const query = requested
          ? "?review=" + encodeURIComponent(requested)
          : "";
        const res = await fetch("/api/ai-insights/briefing" + query, {
          cache: "no-store",
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(12000),
          ]),
        });
        if (res.status === 401 || res.status === 403) {
          setData(undefined);
          window.location.replace("/login");
          return;
        }
        if (!res.ok) throw Error();
        const body: Briefing = await res.json();
        if (controller.signal.aborted) return;
        if (body.status === "Monitoring not configured") {
          setError(body.status);
          setRequested("");
          return;
        }
        setData(body);
        setError("");
        if (body.onDemand) {
          if (!body.checked) startReview(body);
          return;
        }
        // Stop the manual wait on a terminal result or when monitoring can no longer progress.
        if (requested) {
          const stopped = body.status === "Monitoring delayed" || !body.checked;
          if (body.review === "failed" || stopped) {
            setNotice(
              body.status === "AI budget paused"
                ? "The review reached the AI token limit."
                : "The review was interrupted. Showing the latest available results.",
            );
            setRequested("");
          } else if (body.review === "completed") {
            if (
              priorPublication &&
              body.published === priorPublication &&
              !body.pending &&
              !body.status.includes("interrupted") &&
              body.status !== "AI budget paused"
            )
              setNotice(
                "No material change. Showing the last verified analysis.",
              );
            setRequested("");
          }
        }
      } catch {
        if (!controller.signal.aborted) {
          setError("Updates interrupted");
          setRequested("");
        }
      } finally {
        busy = false;
      }
    }
    void load();
    // Background reads fetch published results without requesting another model run.
    const timer = setInterval(
      load,
      requested || awaitingAnalysis ? 2500 : 30000,
    );
    document.addEventListener("visibilitychange", load);
    window.addEventListener("online", load);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
      window.removeEventListener("online", load);
    };
  }, [requested, awaitingAnalysis, onDemand, priorPublication]);
  // A manual refresh hides the previous answer for both the submission and worker phases.
  const loading =
    sending || !!requested || (!error && (!data || awaitingAnalysis));
  return { data, error, notice, review, loading };
}

function HighlightNumbers({ text }: { text: string }) {
  return text.split(/(\b\d+(?:\.\d+)?%)/g).map((part, i) =>
    i % 2 ? (
      <strong className="font-semibold tabular-nums text-slate-900" key={i}>
        {part}
      </strong>
    ) : (
      part
    ),
  );
}

function Periods({ item }: { item: Finding }) {
  const { base, now } = item.evidence;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-slate-500">
      <CalendarDays size={14} aria-hidden="true" />
      <span>
        <span className="sr-only">Previous period </span>
        {period(base)}
      </span>
      <ArrowRight size={14} aria-hidden="true" />
      <span>
        <span className="sr-only">Current period </span>
        {period(now)}
      </span>
      {now.through && <span>Both through {now.through}</span>}
    </div>
  );
}

function Recommendation({ item }: { item: Finding }) {
  return (
    <div className="insight-recommendation">
      <h3 className="flex items-center gap-2 font-semibold text-slate-900">
        <Lightbulb
          className="shrink-0 text-amber-600"
          size={17}
          aria-hidden="true"
        />
        Next step for {item.owner}
      </h3>
      <p className="mt-1.5">
        <HighlightNumbers text={nextStep(item) + "."} />
      </p>
    </div>
  );
}

function FindingSummary({ item }: { item: Finding }) {
  return (
    <div className="mt-2 space-y-3">
      <Periods item={item} />
      <p>
        <HighlightNumbers text={describeChange(item.evidence)} />
      </p>
      <p>
        <HighlightNumbers text={explainFinding(item)} />
      </p>
      <Recommendation item={item} />
    </div>
  );
}

function LeadAnswer({ lead }: { lead: Finding }) {
  const { scope } = lead.evidence.metric;
  const title =
    scope === "Organization" && lead.title.startsWith(scope + " · ")
      ? lead.title.slice(scope.length + 3)
      : lead.title;
  const concern =
    lead.critical || (lead.favorable === false && lead.state !== "IMPROVING");
  const Icon = concern ? CircleAlert : Activity;
  return (
    <>
      <h3 className="flex items-center gap-2 font-semibold text-slate-900">
        <Icon
          size={17}
          aria-hidden="true"
          className={
            concern ? "shrink-0 text-rose-600" : "shrink-0 text-indigo-600"
          }
        />
        <span>
          {lead.critical && (
            <strong className="text-rose-700">Critical · </strong>
          )}
          {title}
        </span>
      </h3>
      <p className="mt-1.5">
        <HighlightNumbers text={explainFinding(lead)} />
      </p>
    </>
  );
}

function EvidenceLine({
  item,
  methodOnly = false,
}: {
  item: Evidence;
  methodOnly?: boolean;
}) {
  const { metric: m, now, base } = item;
  const unit = m.unit === "%" ? "%" : " " + m.unit;
  return (
    <div className="text-base leading-6">
      {!methodOnly && (
        <>
          <p>
            {metricName(item)} · {m.scope}{" "}
            <strong className="tabular-nums text-slate-900">
              {base.value}
              {unit} → {now.value}
              {unit}
            </strong>
          </p>
          <p className="text-sm text-slate-600">
            {period(base)} ({base.n} {sampleUnit(item)}) vs. {period(now)} (
            {now.n} {sampleUnit(item)})
            {now.through && " · Both through " + now.through}
          </p>
        </>
      )}
      {/* Expand the current reading into its supporting groups when available. */}
      {!!now.breakdown?.length && (
        <details>
          <summary className="cursor-pointer text-sm">
            Supporting groups
          </summary>
          {now.breakdown.map((g) => (
            <p key={g.label} className="text-sm">
              {g.label} · {g.value}
              {unit} (n={g.n})
            </p>
          ))}
        </details>
      )}
      <p className="break-words text-sm text-slate-500">
        {methodOnly && <strong className="text-slate-700">{m.label} · </strong>}
        {m.formula} · {m.source}
        {m.target != null && " · Target " + m.target + unit}
      </p>
    </div>
  );
}
export function FindingDetails({
  item: f,
  showSummary = true,
}: {
  item: Finding;
  showSummary?: boolean;
}) {
  return (
    <div className="space-y-2 py-2 text-base leading-6 text-slate-700">
      {showSummary && <FindingSummary item={f} />}
      <EvidenceLine item={f.evidence} methodOnly />
      {/* Account contributions and related metrics have separate evidence lists. */}
      {!!f.contributors?.length && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">
            Account comparisons ·{" "}
            {f.contributors.map((p) => p.metric.scope).join(", ")}
          </summary>
          {f.contributors.map((p) => (
            <EvidenceLine key={p.metric.scope} item={p} />
          ))}
        </details>
      )}
      {f.related.map((r) => (
        <EvidenceLine
          key={r.metric.key}
          item={r}
          methodOnly={!showSummary && r === chartContext(f)}
        />
      ))}
      {f.type !== "AI Observation" && (
        <>
          <p>
            <strong>Goal</strong> · {f.objective}.
          </p>
          <p className="text-sm text-slate-500">
            {f.reason} · {f.severity} severity · {f.confidence} confidence ·{" "}
            {f.state.toLowerCase()}
            {f.critical && " · Immediate review"}
          </p>
        </>
      )}
      <p className="text-sm">{f.limitation}</p>
    </div>
  );
}
// Data checks can finish without a new model call, so show their timestamps independently.
function MonitoringTimes({ data }: { data: Briefing }) {
  if (!data.checked && !data.analyzed) return null;
  return (
    <div className="mt-3 text-xs text-slate-500">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {data.checked && (
          <span className="inline-flex flex-wrap items-center gap-x-1.5">
            <Clock3 size={14} aria-hidden="true" />
            {data.analyzed && stamp(data.checked) === stamp(data.analyzed)
              ? "Checked and analyzed"
              : "Checked"}
            <time dateTime={data.checked}>{stamp(data.checked)} PHT</time>
          </span>
        )}
        {data.analyzed && stamp(data.checked) !== stamp(data.analyzed) && (
          <span className="inline-flex flex-wrap items-center gap-x-1.5">
            <ScanLine size={14} aria-hidden="true" /> AI analysis
            <time dateTime={data.analyzed}>{stamp(data.analyzed)} PHT</time>
          </span>
        )}
      </div>
    </div>
  );
}

export default function LiveInsights({
  feed,
  discussionOpen,
  onDiscuss,
}: {
  feed: ReturnType<typeof useBriefing>;
  discussionOpen: boolean;
  onDiscuss?: () => void;
}) {
  const { data, error, notice, review, loading } = feed;
  const [expanded, setExpanded] = useState(true);
  const firstReview = data?.onDemand && !data.checked;
  const [lead, ...others] = data?.top ?? [];
  // Leave findings already featured in the briefing out of the additional list.
  const extra =
    data?.active.filter((f) => !data.top.some((t) => t.id === f.id)) ?? [];
  const status = firstReview
    ? loading
      ? "Analyzing"
      : "Analysis interrupted"
    : error || data?.status || "Checking availability";
  const tone =
    error || ["Check failed", "Analysis interrupted"].includes(status)
      ? "problem"
      : status === "Monitoring delayed" || status === "AI budget paused"
        ? "limited"
        : status === "Monitoring"
          ? "ready"
          : "neutral";
  // Only describe a quiet period when at least one comparison passed validation.
  const stable =
    !!data?.eligible &&
    ["Monitoring", "Partial coverage", "Monitoring only"].includes(status);
  const coverage = coverageSummary(data?.warnings ?? []);
  return (
    <section className="panel insights" aria-labelledby="ai-insights-title">
      {/* Worker status and controls remain available across loading and result states. */}
      <header className="insight-header flex flex-wrap items-center gap-2 sm:gap-3">
        <h2 id="ai-insights-title">
          <button
            type="button"
            className="flex items-center gap-2 sm:gap-3 text-base font-bold tracking-tight rounded-xl"
            aria-expanded={expanded}
            aria-controls="insight-body"
            onClick={() => setExpanded(!expanded)}
          >
            <span className="insight-mark">
              <Sparkles size={20} aria-hidden="true" />
            </span>
            AI Insights
            {(loading || lead?.evidence.metric.days === 7) && (
              <span className="insight-status">
                {loading ? "Updating" : "Weekly"}
              </span>
            )}
            <ChevronDown
              aria-hidden="true"
              size={16}
              className={expanded ? "rotate-180" : ""}
            />
          </button>
        </h2>
        <div className="flex items-center empty:hidden max-sm:order-last max-sm:basis-full">
          {!loading && status !== "Partial coverage" && (
            <span role="status" className="insight-status" data-tone={tone}>
              {status}
            </span>
          )}
        </div>
        {/* Refresh repeats the review for either analysis mode. Discussion uses the report loaded by the parent. */}
        <div className="insight-actions flex shrink-0 gap-2 ml-auto">
          <button
            className="control compact disabled:cursor-not-allowed disabled:opacity-65"
            aria-label="Refresh AI insights"
            title="Refresh AI insights"
            disabled={
              (!data?.checked && !data?.onDemand) ||
              !!error ||
              loading ||
              status === "Monitoring delayed"
            }
            onClick={() => {
              setExpanded(true);
              void review();
            }}
          >
            <RefreshCw
              size={15}
              className={loading ? "motion-safe:animate-spin" : ""}
            />
          </button>
          {/* Keep Refresh in place while a filter change reloads the report. */}
          <button
            className="control compact discuss disabled:cursor-not-allowed disabled:opacity-65"
            aria-controls={onDiscuss ? "ai-discussion" : undefined}
            title="Discuss dashboard"
            aria-expanded={discussionOpen}
            disabled={!onDiscuss || loading}
            onClick={onDiscuss}
          >
            <MessageCircle size={15} />
            <span className="max-sm:sr-only">Discuss dashboard</span>
          </button>
        </div>
      </header>
      <div
        id="insight-body"
        hidden={!expanded}
        className={loading ? "insight-loader" : undefined}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 320 64"
          className="insight-circuit"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
        >
          {[false, true].map((mirror) => (
            <g
              key={String(mirror)}
              transform={mirror ? "translate(320 0) scale(-1 1)" : undefined}
            >
              {[
                "M44 12 H100 L114 26 H144",
                "M12 32 H144",
                "M68 52 H108 L122 38 H144",
              ].map((trace, index) => (
                <g key={trace}>
                  <path d={trace} opacity="0.25" />
                  <path
                    className="insight-signal"
                    d={trace}
                    pathLength="100"
                    strokeLinecap="round"
                    strokeWidth="2"
                    style={{
                      animationDelay: `-${index * 1.3 + (mirror ? 0.6 : 0)}s`,
                    }}
                  />
                </g>
              ))}
              <g fill="currentColor" stroke="none">
                <circle cx="44" cy="12" r="3" />
                <circle cx="12" cy="32" r="2.5" />
                <circle cx="68" cy="52" r="2.5" />
              </g>
            </g>
          ))}
          <rect
            x="144"
            y="16"
            width="32"
            height="32"
            rx="9"
            fill="currentColor"
            fillOpacity="0.1"
            strokeOpacity="0.45"
          />
          <path
            d="M160 21 Q161 31 171 32 Q161 33 160 43 Q159 33 149 32 Q159 31 160 21Z"
            fill="currentColor"
            stroke="none"
          />
        </svg>
        <span
          role="status"
          className={
            loading
              ? "block pb-3 text-center text-sm font-medium text-indigo-600"
              : "sr-only"
          }
        >
          {loading ? "Analyzing...." : ""}
        </span>
        {!loading && notice && (
          <p
            role="status"
            className="mt-2 w-fit rounded-lg border border-indigo-100 bg-white/90 px-3 py-2 text-sm text-slate-600"
          >
            {notice}
          </p>
        )}
        {!loading && (
          <div className="text-sm leading-relaxed text-slate-600">
            {/* The narrative and comparison panel share the same highest-ranked finding. */}
            <div className={lead ? "insight-layout" : undefined}>
              <div className="min-w-0">
                {/* A new finding starts a fresh animation. Polls with the same ID keep their progress. */}
                <div className="insight-copy" key={lead?.id ?? status}>
                  {lead ? (
                    <LeadAnswer lead={lead} />
                  ) : data?.onDemand ? (
                    <p>
                      {firstReview
                        ? "The analysis did not finish. Select Refresh to try again."
                        : data.eligible
                          ? "No findings could be verified for these periods."
                          : "There is not enough comparable data for an analysis yet."}
                    </p>
                  ) : (
                    <>
                      <h3 className="mb-1.5 text-[clamp(1.375rem,1.8vw,1.75rem)] leading-tight font-semibold tracking-[-.035em] text-slate-900">
                        {error || !data?.checked
                          ? "No verified briefing is available yet."
                          : status === "AI budget paused"
                            ? "AI review paused at the token limit."
                            : stable
                              ? `No alerts across ${data?.eligible} ${data?.eligible === 1 ? "comparison" : "comparisons"}`
                              : "No validated findings are available yet."}
                      </h3>
                      {error ? (
                        <p>Updates will resume automatically when connected.</p>
                      ) : status !== "AI budget paused" &&
                        !stable &&
                        !coverage ? (
                        <p>
                          Waiting for enough comparable data to publish a
                          briefing.
                        </p>
                      ) : null}
                    </>
                  )}
                  {status === "AI budget paused" && (
                    <p>
                      Monitoring continues. Eligible data will be reviewed again
                      after the budget resets.
                    </p>
                  )}
                  {coverage && !lead && <p id="insight-warnings">{coverage}</p>}
                </div>
              </div>
              {lead && (
                <>
                  <InsightMetrics lead={lead} />
                  <Recommendation item={lead} />
                  <footer className="insight-footer">
                    <Periods item={lead} />
                    {/* Keep supporting evidence collapsed by default except for critical findings. */}

                    <details
                      className="group insight-details"
                      open={lead.critical || undefined}
                    >
                      <summary className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-indigo-700">
                        <span className="group-open:hidden">View details</span>
                        <span className="hidden group-open:inline">
                          Hide details
                        </span>
                        <ChevronDown
                          size={15}
                          className="group-open:rotate-180"
                        />
                      </summary>
                      <p className="mt-3 text-sm font-semibold">
                        {lead.type} · {lead.evidence.metric.domain} ·{" "}
                        {lead.evidence.metric.scope}
                      </p>
                      {coverage && (
                        <p
                          id="insight-warnings"
                          className="mt-2 text-sm text-amber-800"
                        >
                          {coverage}
                        </p>
                      )}
                      <FindingDetails item={lead} showSummary={false} />
                      <p className="text-sm">
                        Reporting periods are independent of dashboard filters.
                      </p>
                      {data && <MonitoringTimes data={data} />}
                    </details>
                  </footer>
                </>
              )}
            </div>
            {/* Secondary findings open independently of the main observation. */}
            {others.map((item) => (
              <details
                className="mt-3 border-t border-indigo-100 pt-3"
                key={item.issue}
                open={item.critical || undefined}
              >
                <summary className="cursor-pointer text-sm font-medium text-slate-800">
                  {item.type} · {item.title}{" "}
                  <span className="whitespace-nowrap font-normal text-slate-500 max-sm:block max-sm:pl-4">
                    {period(item.evidence.now)}
                  </span>
                </summary>
                <FindingDetails item={item} />
              </details>
            ))}
            {extra.length > 0 && (
              <details className="mt-2">
                <summary className="cursor-pointer">
                  Other monitored developments ({extra.length})
                </summary>
                {extra.map((f) => (
                  <details key={f.issue}>
                    <summary className="mt-2 cursor-pointer">{f.title}</summary>
                    <FindingDetails item={f} />
                  </details>
                ))}
              </details>
            )}
          </div>
        )}
        {/* Show check times only alongside the response they describe. */}
        {!loading && !lead && data && <MonitoringTimes data={data} />}
      </div>
    </section>
  );
}
