"use client";
import { useEffect, useEffectEvent, useState } from "react";
import InsightMetrics, { chartContext } from "./insight-metrics";
import TelenetAiLoader from "./graphs/telenet-ai-loader";
import {
  CalendarDays,
  ArrowRight,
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

function FindingSummary({
  item,
  compact = false,
}: {
  item: Finding;
  compact?: boolean;
}) {
  const action = nextStep(item);
  const { base, now } = item.evidence;
  return (
    <div className="mt-2 space-y-3">
      {/* Show both windows and any shared intraday cutoff before the comparison. */}
      <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-medium text-slate-500">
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
      {!compact && (
        <p>
          <HighlightNumbers text={describeChange(item.evidence)} />
        </p>
      )}
      <p>
        <HighlightNumbers text={explainFinding(item)} />
      </p>
      <div className="flex items-start gap-2.5 rounded-xl bg-indigo-50/60 px-3.5 py-3">
        <Lightbulb
          className="mt-0.5 shrink-0 text-indigo-600"
          size={18}
          aria-hidden="true"
        />
        <p>
          <strong className="block text-sm font-semibold text-indigo-800">
            Next step for {item.owner}
          </strong>
          <HighlightNumbers text={action + "."} />
        </p>
      </div>
    </div>
  );
}

function LeadAnswer({ lead }: { lead: Finding }) {
  const { scope, domain } = lead.evidence.metric;
  // The metadata row already identifies the scope, so omit that prefix from the headline.
  const title = lead.title.startsWith(scope + " · ")
    ? lead.title.slice(scope.length + 3)
    : lead.title;
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-[13px] font-medium text-slate-500">
        <strong
          className={
            lead.critical ||
            (lead.favorable === false && lead.state !== "IMPROVING")
              ? "text-rose-700"
              : lead.favorable || lead.state === "IMPROVING"
                ? "text-emerald-700"
                : "text-indigo-700"
          }
        >
          {lead.type}
        </strong>
        <span aria-hidden="true" className="text-slate-300">
          ·
        </span>
        <span>{domain}</span>
        <span aria-hidden="true" className="text-slate-300">
          ·
        </span>
        <span>{scope}</span>
      </div>
      <h3 className="text-[clamp(1.25rem,1.8vw,1.625rem)] leading-tight font-semibold tracking-[-.035em] text-slate-950">
        {title}
      </h3>
      <FindingSummary item={lead} compact />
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
function MonitoringFooter({ data }: { data: Briefing }) {
  if (!data.checked && !data.analyzed) return null;
  return (
    <footer className="insight-footer">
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
    </footer>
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
        <h2
          id="ai-insights-title"
          className="flex items-center gap-2.5 text-lg sm:text-xl font-semibold tracking-tight"
        >
          <span className="insight-mark">
            <Sparkles size={20} fill="currentColor" />
          </span>
          AI Insights
        </h2>
        <div className="flex flex-wrap items-center gap-2 empty:hidden max-sm:order-last max-sm:basis-full">
          {!loading && lead?.evidence.metric.days === 7 && (
            <span
              className="insight-status"
              title="Latest 7 days compared with the previous 7 days"
            >
              <CalendarDays size={14} aria-hidden="true" />
              Weekly
            </span>
          )}
          {status !== "Partial coverage" && (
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
            onClick={() => review()}
          >
            <RefreshCw
              size={15}
              className={loading ? "motion-safe:animate-spin" : ""}
            />
            <span className="max-sm:sr-only">Refresh</span>
          </button>
          {onDiscuss && (
            <button
              className="control compact discuss"
              aria-controls="ai-discussion"
              title="Discuss dashboard"
              aria-expanded={discussionOpen}
              onClick={onDiscuss}
            >
              <MessageCircle size={15} />
              <span className="max-sm:sr-only">Discuss dashboard</span>
            </button>
          )}
        </div>
      </header>
      {/* Replace the whole response during a review, including evidence, metrics and timestamps. */}
      {loading && (
        <div className="insight-loader">
          <TelenetAiLoader />
        </div>
      )}
      {!loading && notice && (
        <p
          role="status"
          className="mt-2 w-fit rounded-lg border border-indigo-100 bg-white/90 px-3 py-2 text-sm text-slate-600"
        >
          {notice}
        </p>
      )}
      {!loading && (
        <div className="mt-5 text-[15px] leading-6 text-slate-600">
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
              {/* Keep supporting evidence collapsed by default except for critical findings. */}
              {lead && (
                <details
                  className="group mt-3"
                  open={lead.critical || undefined}
                >
                  <summary className="inline-flex cursor-pointer items-center gap-1 text-sm font-semibold text-indigo-700">
                    <span className="group-open:hidden">View details</span>
                    <span className="hidden group-open:inline">
                      Hide details
                    </span>
                    <ChevronDown size={15} className="group-open:rotate-180" />
                  </summary>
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
                </details>
              )}
            </div>
            {/* Without a lead there is no validated metric to compare. */}
            {lead && <InsightMetrics lead={lead} />}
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
      {!loading && data && <MonitoringFooter data={data} />}
    </section>
  );
}
