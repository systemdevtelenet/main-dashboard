"use client";
import { useEffect, useState } from "react";
import InsightWaves from "./insight-waves";
import TelenetAiLoader from "./graphs/telenet-ai-loader";
import {
  ChevronDown,
  Clock3,
  MessageCircle,
  RefreshCw,
  Sparkles,
  ArrowRight,
  ScanLine,
} from "lucide-react";
import { coverageSummary } from "./insight-coverage";
import type { Briefing } from "../insights/api";
import type { Finding } from "../insights/engine";
import type { Evidence } from "../insights/metrics";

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
  const [requested, setRequested] = useState("");
  const awaitingAnalysis =
    !data?.top.length && data?.status === "Analysis queued";

  async function review() {
    if (sending || requested) return;
    setNotice("");
    setSending(true);
    try {
      const res = await fetch("/api/ai-insights/reanalyze", {
        method: "POST",
        headers: { "X-Insights-Review": "1" },
        signal: AbortSignal.timeout(12000),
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
      if (!result.accepted || !result.requested) throw Error();
      setRequested(result.requested);
    } catch {
      setNotice("Unable to request a review. Please try again.");
    } finally {
      setSending(false);
    }
  }

  useEffect(() => {
    let busy = false;
    const controller = new AbortController();
    async function load() {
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
        if (requested) {
          const stopped = body.status === "Monitoring delayed" || !body.checked;
          if (body.review === "failed" || stopped) {
            setNotice(
              "The review was interrupted. Showing the latest available results.",
            );
            setRequested("");
          } else if (body.review === "completed") {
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
  }, [requested, awaitingAnalysis]);
  const loading =
    sending || !!requested || (!error && (!data || awaitingAnalysis));
  return { data, error, notice, review, loading };
}
function EvidenceLine({ item }: { item: Evidence }) {
  const { metric: m, now, base } = item;
  const unit = m.unit === "%" ? "%" : " " + m.unit;
  return (
    <div className="text-sm leading-6">
      <p>
        {m.label} · {m.scope}{" "}
        <strong className="tabular-nums text-slate-900">
          {base.value}
          {unit} → {now.value}
          {unit}
        </strong>
      </p>
      <p className="text-xs text-slate-600">
        Compared {base.start} – {base.end} (n={base.n}) with {now.start} –{" "}
        {now.end} (n={now.n}){now.through && " · Both through " + now.through}
      </p>
      {!!now.breakdown?.length && (
        <details>
          <summary className="cursor-pointer text-xs">
            Supporting groups
          </summary>
          {now.breakdown.map((g) => (
            <p key={g.label} className="text-xs">
              {g.label} · {g.value}
              {unit} (n={g.n})
            </p>
          ))}
        </details>
      )}
      <p className="break-words text-xs text-slate-500">
        {m.source} · {m.formula}
        {m.target != null && " · Target " + m.target + unit}
      </p>
    </div>
  );
}
export function FindingDetails({ item: f }: { item: Finding }) {
  return (
    <div className="space-y-2 py-2 text-sm leading-6 text-slate-700">
      <EvidenceLine item={f.evidence} />
      {!!f.contributors?.length && (
        <details>
          <summary className="cursor-pointer text-xs font-medium">
            Account comparisons ·{" "}
            {f.contributors.map((p) => p.metric.scope).join(", ")}
          </summary>
          {f.contributors.map((p) => (
            <EvidenceLine key={p.metric.scope} item={p} />
          ))}
        </details>
      )}
      {f.related.map((r) => (
        <EvidenceLine key={r.metric.key} item={r} />
      ))}
      <p>{f.impact}. </p>
      <p>
        <strong>Suggested for {f.owner}</strong> · {f.action}. {f.objective}.
      </p>
      <p className="text-xs text-slate-500">
        {f.reason} · {f.severity} severity · {f.confidence} confidence ·{" "}
        {f.critical
          ? "Immediate review"
          : f.priority >= 75
            ? "Prompt review"
            : "Next management review"}{" "}
        · {f.state.toLowerCase()} · {stamp(f.analyzed)} PHT
      </p>
      <p className="text-xs">{f.limitation}</p>
    </div>
  );
}
function MonitoringFooter({ data }: { data: Briefing }) {
  if (!data.checked && !data.analyzed) return null;
  return (
    <footer className="insight-footer">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {data.checked && (
          <span className="inline-flex flex-wrap items-center gap-x-1.5">
            <Clock3 size={14} aria-hidden="true" /> Checked
            <time dateTime={data.checked}>{stamp(data.checked)} PHT</time>
          </span>
        )}
        {data.analyzed && (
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
  const [lead, ...others] = data?.top ?? [];
  const extra =
    data?.active.filter((f) => !data.top.some((t) => t.id === f.id)) ?? [];
  const status = error || data?.status || "Checking availability";
  const tone =
    error || ["Check failed", "Analysis interrupted"].includes(status)
      ? "problem"
      : ["Partial coverage", "Monitoring delayed"].includes(status)
        ? "limited"
        : status === "Monitoring"
          ? "ready"
          : "neutral";
  const stable =
    !!data?.eligible &&
    ["Monitoring", "Partial coverage", "Monitoring only"].includes(status);
  const coverage = coverageSummary(data?.warnings ?? []);
  const unit =
    lead?.evidence.metric.unit === "%" ? "%" : " " + lead?.evidence.metric.unit;
  return (
    <section className="panel insights" aria-labelledby="ai-insights-title">
      <InsightWaves />
      <header className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h2
            id="ai-insights-title"
            className="flex items-center gap-2.5 text-[18px] font-semibold tracking-tight"
          >
            <span className="insight-mark">
              <Sparkles
                className="insight-sparkle"
                size={20}
                fill="currentColor"
              />
            </span>
            AI Insights
          </h2>
          <span role="status" className="insight-status" data-tone={tone}>
            {status}
          </span>
        </div>
        <div className="insight-actions flex shrink-0 gap-2">
          <button
            className="control compact disabled:cursor-not-allowed disabled:opacity-65"
            aria-label="Refresh AI insights"
            title="Refresh AI insights"
            disabled={
              !data?.checked ||
              !!error ||
              loading ||
              status === "Monitoring delayed"
            }
            onClick={review}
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
      {loading && (
        <div
          className={lead ? "insight-loader compact-loader" : "insight-loader"}
        >
          <TelenetAiLoader />
        </div>
      )}
      {notice && (
        <p role="status" className="mt-2 text-xs text-slate-600">
          {notice}
        </p>
      )}
      {(!loading || lead) && (
        <div className="mt-4 text-sm leading-relaxed text-slate-600">
          <div className="insight-copy" key={lead?.id ?? status}>
            <h3 className="mb-1.5 text-[clamp(1.2rem,1.6vw,1.45rem)] leading-tight font-semibold tracking-[-.035em] text-slate-900">
              {lead?.title ??
                (error || !data?.checked
                  ? "No verified briefing is available yet."
                  : stable
                    ? `No significant changes in ${data?.eligible} ${data?.eligible === 1 ? "comparison" : "comparisons"}`
                    : "No validated findings are available yet.")}
            </h3>
            {lead ? (
              <>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px]">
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
                  <span>
                    {lead.evidence.metric.domain} · {lead.evidence.now.start} –{" "}
                    {lead.evidence.now.end}
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-semibold tabular-nums text-slate-800">
                    {lead.evidence.base.value}
                    {unit}
                    <ArrowRight
                      size={14}
                      className="text-indigo-500"
                      aria-hidden="true"
                    />
                    <span className="sr-only">to</span>
                    {lead.evidence.now.value}
                    {unit}
                  </span>
                </div>
                <p className="mt-2">
                  {lead.impact}.{" "}
                  <strong className="font-semibold text-slate-800">
                    {lead.owner}
                  </strong>{" "}
                  · {lead.action}.
                </p>
              </>
            ) : error ? (
              <p>Updates will resume automatically when connected.</p>
            ) : !stable && !coverage ? (
              <p>Waiting for enough comparable data to publish a briefing.</p>
            ) : null}
            {coverage && (
              <p
                id="insight-warnings"
                className={lead ? "mt-1 text-xs" : undefined}
              >
                {coverage}
              </p>
            )}
          </div>
          {lead && (
            <details className="group mt-2" open={lead.critical || undefined}>
              <summary className="inline-flex cursor-pointer items-center gap-1 text-[13px] font-semibold text-indigo-700">
                <span className="group-open:hidden">View details</span>
                <span className="hidden group-open:inline">Hide details</span>
                <ChevronDown size={15} className="group-open:rotate-180" />
              </summary>
              <FindingDetails item={lead} />
              {data?.published && (
                <p className="text-xs">
                  Briefing published · {stamp(data.published)} PHT · Independent
                  of dashboard filters
                </p>
              )}
            </details>
          )}
          {others.map((item) => (
            <details
              className="mt-3 border-t border-indigo-100 pt-3"
              key={item.issue}
              open={item.critical || undefined}
            >
              <summary className="cursor-pointer text-sm font-medium text-slate-800">
                {item.type} · {item.title} · {item.evidence.now.start} –{" "}
                {item.evidence.now.end}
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
      {data && <MonitoringFooter data={data} />}
    </section>
  );
}
