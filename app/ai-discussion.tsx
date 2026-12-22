"use client";

import { FormEvent, RefObject, useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  CalendarDays,
  ChartNoAxesCombined,
  ClipboardCheck,
  MessageCircle,
  Send,
  Sparkles,
  UserMinus,
  Users,
  X,
} from "lucide-react";

import { useTypewriter } from "./use-typewriter";
import InsightWaves from "./insight-waves";

import type { Report } from "./data/report";

type Message = { id: number; role: "assistant" | "user"; text: string };

const starters = [
  { text: "Summarize the workforce", label: "Workforce", icon: Users },
  {
    text: "What changed in QA and which accounts contributed?",
    label: "QA",
    icon: ChartNoAxesCombined,
  },
  { text: "Show attendance", label: "Attendance", icon: ClipboardCheck },
  { text: "Show attrition", label: "Attrition", icon: UserMinus },
];

const dates = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

function TypedReply({
  text,
  active,
  scrollRef,
}: {
  text: string;
  active: boolean;
  scrollRef: RefObject<HTMLDivElement | null>;
}) {
  const visibleCharacters = useTypewriter(text.length, active);

  // Follow the typing cursor only while the reader is near the bottom of the conversation.
  useEffect(() => {
    const log = scrollRef.current;
    if (
      active &&
      log &&
      log.scrollHeight - log.scrollTop - log.clientHeight < 80
    ) {
      log.scrollTop = log.scrollHeight;
    }
  }, [active, scrollRef, visibleCharacters]);

  return (
    <>
      {/* Announce the full reply once while the visible copy appears progressively. */}
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {text.slice(0, visibleCharacters)}
        {active && visibleCharacters < text.length && (
          <span className="animate-pulse text-indigo-600 motion-reduce:hidden">
            ▍
          </span>
        )}
      </span>
    </>
  );
}

export default function AiDiscussion({
  open,
  onClose,
  report,
}: {
  report: Report & { discussion: { snapshot: string; signature: string } };
  open: boolean;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const pending = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  useEffect(() => () => pending.current?.abort(), []);
  const hasMessages = messages.length > 0;

  useEffect(() => {
    const log = logRef.current;
    if (open && log) log.scrollTop = log.scrollHeight;
  }, [messages, open, busy, failure]);

  // Synchronize React state with the native dialog's focus and dismissal behavior.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  async function ask(text: string) {
    const trimmed = text.trim();
    if (!trimmed || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setFailure("");
    setQuestion("");
    setMessages([
      ...messages,
      { id: messages.length, role: "user", text: trimmed },
    ]);
    try {
      const response = await fetch("/api/dashboard/discussion", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dashboard-Discussion": "1",
        },
        body: JSON.stringify({
          ...report.discussion,
          question: trimmed,
          history: messages.slice(-6).map(({ role, text }) => ({ role, text })),
        }),
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(45000),
        ]),
      });
      if (response.status === 401) {
        window.location.replace("/login");
        return;
      }
      if (!response.ok) {
        const reason =
          response.status === 429
            ? "AI request limit reached. Try again later."
            : response.status === 503
              ? "AI discussion is disabled or not configured."
              : response.status === 413
                ? "This conversation is too long. Start a new chat."
                : response.status === 409 || response.status === 400
                  ? "Reload the dashboard to refresh the report."
                  : "AI could not answer. Try sending your question again.";
        setFailure(reason);
        throw Error();
      }
      const { answer } = await response.json();
      if (!answer) throw Error();
      setMessages((current) => [
        ...current,
        { id: current.length, role: "assistant", text: answer },
      ]);
    } catch {
      if (!controller.signal.aborted) {
        setFailure(
          (current) =>
            current || "Could not reach AI. Try sending your question again.",
        );
        setMessages(messages);
        setQuestion(trimmed);
      }
    } finally {
      pending.current = null;
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    ask(question);
  }

  return (
    <dialog
      ref={dialogRef}
      id="ai-discussion"
      aria-labelledby="ai-discussion-title"
      aria-describedby="ai-discussion-description"
      onClose={onClose}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        // A backdrop click lands on the dialog element but outside the panel edges.
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right)
          dialogRef.current?.close();
      }}
      className="discussion fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-dvh w-full max-w-[560px] flex-col overflow-hidden border-l border-indigo-100 bg-[#f8f9fe] p-0 text-inherit shadow-2xl backdrop:bg-slate-950/40 open:flex"
    >
      {/* Identify the reporting window before presenting any answers. */}
      <header className="discussion-header relative isolate flex shrink-0 items-center gap-3 overflow-hidden border-b border-indigo-100 p-4 sm:px-6 sm:py-5">
        <InsightWaves />
        <span className="insight-mark shrink-0">
          <MessageCircle size={19} aria-hidden="true" />
        </span>
        <div className="flex-1">
          <h2 id="ai-discussion-title" className="text-lg font-semibold">
            Discuss dashboard
          </h2>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-600">
            <CalendarDays size={13} aria-hidden="true" />
            {dates.formatRange(new Date(report.start), new Date(report.end))}
          </p>
        </div>
        <button
          type="button"
          autoFocus
          onClick={() => dialogRef.current?.close()}
          aria-label="Close dashboard discussion"
          className="grid size-9 shrink-0 place-items-center rounded-[10px] border border-indigo-100 bg-white text-slate-600 shadow-xs hover:bg-indigo-50 hover:text-indigo-700"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      {/* Offer starter questions until the first exchange. */}
      {!hasMessages && (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-5 py-7 [@media(max-height:700px)]:py-3">
          <div className="mx-auto my-auto w-full max-w-[400px]">
            <div className="mx-auto mb-5 grid size-16 place-items-center rounded-full border border-indigo-100 bg-indigo-50 ring-8 ring-indigo-50/50 [@media(max-height:700px)]:hidden">
              <span className="insight-mark">
                <Sparkles
                  size={21}
                  fill="currentColor"
                  className="insight-sparkle"
                  aria-hidden="true"
                />
              </span>
            </div>
            <h3 className="text-center text-[22px] font-semibold tracking-[-.035em]">
              Explore your report
            </h3>
            <p className="mx-auto mt-1 max-w-[310px] text-center text-sm leading-relaxed text-slate-600">
              Ask about trends, compare accounts or follow up on an answer.
            </p>
            <div
              className="mt-6 grid gap-2.5 [@media(max-height:700px)]:mt-3"
              aria-label="Suggested questions"
            >
              {starters.map(({ text, icon: Icon }) => (
                <button
                  key={text}
                  type="button"
                  disabled={busy}
                  onClick={() => ask(text)}
                  className="panel group flex items-center gap-3 p-3 pr-4 text-left text-sm font-medium hover:border-indigo-300 hover:text-indigo-700 [@media(max-height:700px)]:py-2"
                >
                  <span className="grid size-8 shrink-0 place-items-center rounded-[9px] bg-indigo-50 text-[#5547d9]">
                    <Icon size={17} aria-hidden="true" />
                  </span>
                  {text}
                  <ArrowUpRight
                    className="ml-auto shrink-0 text-slate-400 group-hover:text-indigo-600"
                    size={16}
                    aria-hidden="true"
                  />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {/* Keep the message log mounted when empty so it can announce incoming replies. */}
      <div
        ref={logRef}
        role="log"
        aria-label="Dashboard discussion"
        aria-live="polite"
        className={
          hasMessages
            ? "min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 sm:p-6"
            : "sr-only"
        }
      >
        {messages.map((message) => (
          <div
            key={message.id}
            className={`w-fit whitespace-pre-line max-w-[90%] rounded-2xl px-4 py-3 text-sm leading-relaxed wrap-anywhere ${message.role === "user" ? "ml-auto rounded-br-sm bg-[#5547d9] text-white" : "rounded-bl-sm border border-indigo-100 bg-white shadow-xs"}`}
          >
            {message.role === "assistant" ? (
              <>
                <strong className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#5547d9]">
                  <Sparkles size={14} fill="currentColor" aria-hidden="true" />{" "}
                  Dashboard AI
                </strong>
                <TypedReply
                  text={message.text}
                  active={open}
                  scrollRef={logRef}
                />
              </>
            ) : (
              message.text
            )}
          </div>
        ))}
        {busy && (
          <p role="status" className="animate-pulse text-sm text-indigo-700">
            Analyzing the selected report…
          </p>
        )}
      </div>
      {/* Keep the composer reachable while the conversation scrolls. */}
      <footer className="shrink-0 border-t border-indigo-100 bg-white p-4 sm:px-6">
        {hasMessages && (
          <div
            className="mb-3 flex flex-wrap gap-2"
            aria-label="Suggested questions"
          >
            {starters.map(({ text, label }) => (
              <button
                key={text}
                type="button"
                disabled={busy}
                onClick={() => ask(text)}
                title={text}
                className="rounded-full border border-indigo-100 bg-indigo-50/60 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {failure && (
          <p role="alert" className="mb-2 text-sm text-amber-900">
            {failure}
          </p>
        )}
        {/* Typed questions and starter buttons share the same submission path. */}
        <form
          onSubmit={submit}
          className="flex gap-2 rounded-[15px] border border-slate-200 bg-white p-1.5 shadow-xs focus-within:border-indigo-400 focus-within:ring-3 focus-within:ring-indigo-50"
        >
          <input
            disabled={busy}
            maxLength={800}
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            aria-label="Ask about the dashboard"
            placeholder="Ask about the dashboard…"
            className="min-w-0 flex-1 px-2 text-base outline-none placeholder:text-slate-500 sm:text-sm"
          />
          <button
            type="submit"
            disabled={busy || !question.trim()}
            aria-label="Send"
            className="control discuss disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send size={16} aria-hidden="true" />
            <span className="max-sm:hidden">Send</span>
          </button>
        </form>
        <p
          id="ai-discussion-description"
          className="mt-2.5 text-center text-xs text-slate-500"
        >
          Groq receives your question, recent chat and report aggregates. Leave
          out personal details. Verify AI answers.
          {hasMessages && (
            <button
              type="button"
              disabled={busy}
              className="ml-2 underline"
              onClick={() => {
                setMessages([]);
                setFailure("");
              }}
            >
              New chat
            </button>
          )}
        </p>
      </footer>
    </dialog>
  );
}
