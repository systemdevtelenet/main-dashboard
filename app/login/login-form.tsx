"use client";
import { FormEvent, useEffect, useState } from "react";
import Image from "next/image";
import { signIn } from "../auth/actions";
const TYPEWRITER_WORDS = ["workforce", "operations", "QA scores", "training"];

export default function LoginForm({ enabled }: { enabled: boolean }) {
  const [message, setMessage] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [typewriterText, setTypewriterText] = useState("");
  const [typewriterIndex, setTypewriterIndex] = useState(0);
  const [typewriterDeleting, setTypewriterDeleting] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);

  // Follow changes to the operating system's motion preference while the form is open.
  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updateMotionPreference = () => setReduceMotion(mediaQuery.matches);

    updateMotionPreference();
    mediaQuery.addEventListener("change", updateMotionPreference);
    return () =>
      mediaQuery.removeEventListener("change", updateMotionPreference);
  }, []);

  // Schedule a single typing or deletion step and cancel it when the word or preference changes.
  useEffect(() => {
    if (reduceMotion) {
      return;
    }

    const current = TYPEWRITER_WORDS[typewriterIndex % TYPEWRITER_WORDS.length];
    let timeout: ReturnType<typeof setTimeout>;

    if (!typewriterDeleting) {
      if (typewriterText !== current) {
        timeout = setTimeout(
          () => setTypewriterText(current.slice(0, typewriterText.length + 1)),
          90,
        );
      } else {
        timeout = setTimeout(() => setTypewriterDeleting(true), 1700);
      }
    } else if (typewriterText.length > 0) {
      timeout = setTimeout(
        () => setTypewriterText(current.slice(0, typewriterText.length - 1)),
        55,
      );
    } else {
      timeout = setTimeout(() => {
        setTypewriterDeleting(false);
        setTypewriterIndex((index) => index + 1);
      }, 300);
    }

    return () => clearTimeout(timeout);
  }, [reduceMotion, typewriterDeleting, typewriterIndex, typewriterText]);

  // Prevent duplicate submissions and replace the login history entry after approval.
  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!enabled || submitting) return;
    setSubmitting(true);
    setMessage("");
    try {
      const error = await signIn(username, password);
      if (!error) {
        window.location.replace("/dashboard");
        return;
      }
      setMessage(error);
    } catch {
      setMessage("Unable to sign in. Please try again.");
    }
    setSubmitting(false);
  }

  return (
    <main className="flex min-h-[100dvh] w-full flex-col overflow-x-hidden bg-[#F8F8F6] text-[#17283B] lg:grid lg:grid-cols-[minmax(0,1.35fr)_minmax(360px,1fr)]">
      {/* Desktop introduction. Small screens use the shorter headline above the form. */}
      <section className="relative hidden min-h-[100dvh] overflow-hidden bg-[#132B43] text-white lg:flex lg:flex-col lg:justify-between">
        {/* Layer the image, contrast overlay and decorative rings behind the copy. */}
        <div className="absolute inset-y-0 right-0 flex items-center">
          <Image
            src="/login-hero.png"
            alt=""
            width={1971}
            height={2560}
            priority
            className="h-full w-auto object-contain opacity-[0.7]"
            sizes="58vw"
          />
        </div>
        <div className="absolute inset-0 bg-gradient-to-b from-[#132B43]/70 via-[#132B43]/35 to-[#132B43]/85" />
        <div className="absolute right-0 bottom-0 hidden lg:block">
          <div className="absolute -bottom-40 -left-44 h-[520px] w-[520px] rounded-full border-[80px] border-[#2F6798]/40" />
          <div className="absolute -bottom-28 -left-32 h-[380px] w-[380px] rounded-full border-[55px] border-[#C8A54B]/30" />
        </div>

        {/* The rotating subject uses the same animation state on both layouts. */}
        <div className="relative z-10 flex flex-1 flex-col justify-center px-[clamp(2rem,5vw,4rem)] py-12">
          <div className="max-w-2xl">
            <h1 className="text-[clamp(2.75rem,5vw,4.5rem)] font-semibold leading-[0.98] tracking-[-0.035em]">
              One view
              <br />
              of your
              <br />
              <span className="inline-block text-[#C8A54B]">
                {reduceMotion ? TYPEWRITER_WORDS[0] : typewriterText}
                <span className="motion-safe:animate-pulse motion-reduce:hidden ml-1">
                  |
                </span>
              </span>
            </h1>
            <div className="my-8 h-px w-16 bg-[#C8A54B]" />
            <p className="max-w-lg text-[clamp(1rem,1.4vw,1.25rem)] leading-8 text-white/72">
              Compare attendance, attrition, QA scores, and training results
              across accounts in one dashboard.
            </p>
          </div>
        </div>

        {/* Overview of the reporting areas available after sign-in. */}
        <div className="relative z-10 px-[clamp(2rem,5vw,4rem)] pb-[clamp(2rem,4vw,3rem)]">
          <div className="mb-[clamp(2rem,5vh,3rem)] grid max-w-3xl grid-cols-3 gap-[clamp(1rem,2.5vw,2rem)]">
            <div className="border-l border-white/20 pl-4">
              <p className="mb-1 text-[10px] uppercase tracking-[0.22em] text-white/55">
                Workforce
              </p>
              <p className="text-sm font-medium">Staffing and retention</p>
            </div>
            <div className="border-l border-white/20 pl-4">
              <p className="mb-1 text-[10px] uppercase tracking-[0.22em] text-white/55">
                Quality
              </p>
              <p className="text-sm font-medium">QA scores by account</p>
            </div>
            <div className="border-l border-[#C8A54B] pl-4">
              <p className="mb-1 text-[10px] uppercase tracking-[0.22em] text-[#C8A54B]">
                Training
              </p>
              <p className="text-sm font-medium">Trainee progress</p>
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-white/10 pt-5 text-[10px] uppercase tracking-[0.3em] text-white/45">
            <span>Central Admin</span>
            <span>CTNP | Philippines</span>
          </div>
        </div>
      </section>

      {/* The form can scroll independently on short desktop screens. */}
      <section className="flex min-h-[100dvh] w-full overflow-y-auto px-4 py-8 sm:px-8 sm:py-10 lg:px-[clamp(2rem,5vw,5rem)] lg:py-12">
        <div className="relative z-10 mx-auto flex h-auto min-h-full w-full max-w-[34rem] flex-col justify-center">
          <div className="mb-2 flex justify-center">
            <Image
              src="/logo.png"
              alt="Telenet"
              width={300}
              height={138}
              unoptimized
              priority
              className="h-auto w-[220px] max-w-full -translate-y-6"
            />
          </div>

          {/* Compact introduction for layouts without the side panel. */}
          <div className="mb-4 min-h-14 text-center lg:hidden">
            <p className="mt-2 text-xl font-semibold tracking-[-0.03em] text-[#17283B]">
              One view of your
              <br />
              <span className="inline-block text-[#C8A54B]">
                {reduceMotion ? TYPEWRITER_WORDS[0] : typewriterText}
                <span className="motion-safe:animate-pulse motion-reduce:hidden ml-0.5">
                  |
                </span>
              </span>
            </p>
          </div>

          <div className="mb-7 text-center sm:mb-8">
            <h2 className="text-[clamp(2rem,4vw,2.25rem)] font-semibold tracking-[-0.035em] text-[#17283B]">
              Welcome back
            </h2>
            <p className="mt-3 text-base text-[#6A7583]">
              Sign in to Central Admin.
            </p>
          </div>

          {/* The server action decides whether this session may enter the dashboard. */}
          <form className="space-y-5" onSubmit={handleLogin}>
            {/* Email field and its leading icon. */}
            <div>
              <label
                htmlFor="dashboard-username"
                className="mb-2 block text-xs font-semibold uppercase tracking-[0.12em] text-[#536172]"
              >
                Email
              </label>
              <div className="relative">
                <svg
                  className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#8190A0]"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="8" r="3.5" />
                  <path d="M5 20c.6-3.4 2.9-5.5 7-5.5s6.4 2.1 7 5.5" />
                </svg>
                <input
                  id="dashboard-username"
                  name="username"
                  required
                  type="email"
                  autoComplete="username"
                  value={username}
                  disabled={submitting || !enabled}
                  placeholder="Enter your email"
                  onChange={(event) => {
                    setUsername(event.target.value);
                  }}
                  className="h-14 w-full rounded-xl border border-[#D7DDE3] bg-white pl-12 pr-4 text-[15px] text-[#17283B] outline-none transition placeholder:text-[#9AA4AF] focus:border-[#2F6798] focus:ring-4 focus:ring-[#2F6798]/10 disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>
            </div>

            {/* Password field, visibility control and sign-in feedback. */}
            <div>
              <label
                htmlFor="dashboard-password"
                className="mb-2 block text-xs font-semibold uppercase tracking-[0.12em] text-[#536172]"
              >
                Password
              </label>
              <div className="relative">
                <svg
                  className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#8190A0]"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  aria-hidden="true"
                >
                  <rect x="5" y="10" width="14" height="10" rx="2" />
                  <path d="M8 10V7a4 4 0 018 0v3" />
                </svg>
                <input
                  id="dashboard-password"
                  name="password"
                  required
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  disabled={submitting || !enabled}
                  placeholder="Enter your password"
                  onChange={(event) => {
                    setPassword(event.target.value);
                  }}
                  className="h-14 w-full rounded-xl border border-[#D7DDE3] bg-white pl-12 pr-12 text-[15px] text-[#17283B] outline-none transition placeholder:text-[#9AA4AF] focus:border-[#2F6798] focus:ring-4 focus:ring-[#2F6798]/10 disabled:cursor-not-allowed disabled:opacity-60"
                />
                {/* Changing visibility preserves the entered password and does not submit the form. */}
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  disabled={submitting || !enabled}
                  onClick={() => setShowPassword((visible) => !visible)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-[#8190A0] transition hover:text-[#2F6798] disabled:opacity-50"
                >
                  {showPassword ? (
                    <svg
                      className="h-5 w-5"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      aria-hidden="true"
                    >
                      <path d="M3 3l18 18" />
                      <path d="M10.6 10.6a3 3 0 004.2 4.2" />
                      <path d="M9.9 4.7A10.7 10.7 0 0112 4.5c5 0 8.5 4.5 9.5 7.5a12.4 12.4 0 01-3.1 4.9" />
                      <path d="M6.1 6.1C4.4 7.4 3.2 9.2 2.5 12c1 3 4.5 7.5 9.5 7.5 1.4 0 2.7-.3 3.8-.8" />
                    </svg>
                  ) : (
                    <svg
                      className="h-5 w-5"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      aria-hidden="true"
                    >
                      <path d="M2.5 12S6 4.5 12 4.5 21.5 12 21.5 12 18 19.5 12 19.5 2.5 12 2.5 12z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  )}
                </button>
              </div>
              {message && (
                <p role="alert" className="mt-3 text-sm text-[#963e22]">
                  {message}
                </p>
              )}
              {!enabled && (
                <p role="status" className="mt-3 text-sm text-[#8c531e]">
                  Sign-in is temporarily unavailable. Please contact your administrator.
                </p>
              )}
            </div>

            {/* Help stays on this page so the user can resume entering credentials. */}
            <div className="flex items-center justify-end gap-4 pt-1 text-sm">
              <button
                type="button"
                onClick={() =>
                  setMessage(
                    "Contact your administrator for help signing in.",
                  )
                }
                className="font-medium text-[#244F78] transition hover:text-[#C8A54B]"
              >
                Need help?
              </button>
            </div>

            <button
              type="submit"
              disabled={submitting || !enabled || !username.trim() || !password}
              className="group flex h-14 w-full items-center justify-center gap-3 rounded-xl bg-[#244F78] px-5 text-[15px] font-semibold text-white shadow-[0_10px_25px_rgba(36,79,120,0.18)] transition hover:bg-[#173B5D] focus:outline-none focus:ring-4 focus:ring-[#2F6798]/20 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span>{submitting ? "Signing in…" : "Sign In"}</span>
            </button>
          </form>

          <p className="mt-8 text-center text-[9px] uppercase tracking-[0.34em] text-[#65717e]">
            Central Admin &nbsp;|&nbsp; Internal Use Only
          </p>
        </div>
      </section>
    </main>
  );
}
