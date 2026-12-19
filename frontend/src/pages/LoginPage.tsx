import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { homeForRole, useAuth } from "../context/AuthContext";
import { api, errorMessage } from "../lib/api";
import { useI18n } from "../lib/i18n";
import type { AuthResponse } from "../types";
import { ErrorBanner } from "../components/ui";

declare global {
  interface Window {
    google?: any;
  }
}

export default function LoginPage() {
  const { user, login, setSession } = useAuth();
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [googleClientId, setGoogleClientId] = useState<string | null>(null);
  const googleBtnRef = useRef<HTMLDivElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    if (user) navigate(from ?? homeForRole(user.role), { replace: true });
  }, [user, navigate, from]);

  useEffect(() => {
    api<{
      google_enabled: boolean;
      google_client_id: string | null;
    }>("/auth/providers")
      .then((p) => {
        if (p.google_enabled && p.google_client_id) setGoogleClientId(p.google_client_id);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!googleClientId || !googleBtnRef.current) return;
    const renderBtn = () => {
      if (!window.google?.accounts?.id || !googleBtnRef.current) return;
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: async (response: { credential?: string }) => {
          if (!response.credential) return;
          setBusy(true);
          setError("");
          try {
            const auth = await api<AuthResponse>("/auth/google", {
              method: "POST",
              body: { id_token: response.credential, role: "farmer" },
            });
            const u = setSession(auth);
            navigate(from ?? homeForRole(u.role), { replace: true });
          } catch (err) {
            setError(errorMessage(err));
          } finally {
            setBusy(false);
          }
        },
      });
      googleBtnRef.current.innerHTML = "";
      window.google.accounts.id.renderButton(googleBtnRef.current, { theme: "outline", size: "large", width: 320 });
    };
    if (window.google?.accounts?.id) {
      renderBtn();
      return;
    }
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = renderBtn;
    document.head.appendChild(script);
  }, [googleClientId, from, navigate, setSession]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const loggedIn = await login(email.trim(), password);
      navigate(from ?? homeForRole(loggedIn.role), { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative isolate overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-96 bg-[radial-gradient(ellipse_at_top_left,rgba(47,99,61,0.10),transparent_58%)]"
      />
      <div className="mx-auto grid max-w-7xl items-stretch gap-6 px-4 py-8 sm:px-6 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:gap-8 lg:px-8 lg:py-12">
        <section
          aria-labelledby="login-title"
          className="flex flex-col justify-between rounded-[1.75rem] border border-stone-200/80 bg-white/95 p-6 shadow-[0_20px_60px_-32px_rgba(13,28,18,0.28)] sm:p-8 lg:p-10"
        >
          <div>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-forest-100 text-forest-800 shadow-inner">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="h-5 w-5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M5 19c0-8 5-13 14-14 0 9-4 14-11 14H5Z" />
                  <path d="M5 19c3-4 6-7 10-9" />
                </svg>
              </span>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-forest-700">
                {t("Welcome back")}
              </p>
            </div>
            <span className="rounded-full border border-forest-200 bg-forest-50 px-3 py-1 text-[11px] font-semibold text-forest-800">
              {t("HarvestAI Workspace")}
            </span>
          </div>

          <h1 id="login-title" className="mt-6 text-3xl font-bold tracking-tight text-forest-950 sm:text-4xl">
            {t("Log in to HarvestAI")}
          </h1>
          <p className="mt-2.5 max-w-md text-sm leading-6 text-stone-600 sm:text-base">
            {t("Sign in to access your HarvestAI workspace.")}
          </p>

          {from && (
            <p className="mt-5 rounded-xl border border-forest-200 bg-forest-50 px-4 py-3 text-sm text-forest-800">
              {t("Please sign in to continue to")} {from}.
            </p>
          )}

          <form onSubmit={submit} className="mt-8 space-y-5" noValidate>
            <div>
              <label className="label" htmlFor="login-email">
                {t("Email or Phone")}
              </label>
              <div className="relative">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-stone-400"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
                  <path d="m4.5 7 7.5 5.5L19.5 7" />
                </svg>
                <input
                  id="login-email"
                  type="text"
                  required
                  autoComplete="username"
                  className="input !h-12 !pl-11"
                  placeholder="you@example.com or +919876543210"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <label className="label !mb-0" htmlFor="login-password">
                  {t("Password")}
                </label>
                <Link to="/forgot-password" className="text-xs font-semibold text-forest-700 transition hover:text-forest-950 hover:underline">
                  {t("Forgot password?")}
                </Link>
              </div>
              <div className="relative mt-1.5">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-stone-400"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="4" y="10" width="16" height="11" rx="2.5" />
                  <path d="M8 10V7a4 4 0 0 1 8 0v3" />
                  <path d="M12 14.5v2" />
                </svg>
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  className="input !h-12 !pl-11 !pr-12"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  aria-label={t(showPassword ? "Hide password" : "Show password")}
                  aria-pressed={showPassword}
                  className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-stone-500 transition hover:bg-stone-100 hover:text-forest-800 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-forest-500"
                  onClick={() => setShowPassword((visible) => !visible)}
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="h-5 w-5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    {showPassword ? (
                      <>
                        <path d="m3 3 18 18" />
                        <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
                        <path d="M9.9 5.2A10.8 10.8 0 0 1 12 5c5.5 0 9 7 9 7a15.7 15.7 0 0 1-3.1 3.8" />
                        <path d="M6.2 6.2C3.9 7.7 3 12 3 12s3.5 7 9 7c1 0 1.9-.2 2.7-.5" />
                      </>
                    ) : (
                      <>
                        <path d="M2.8 12s3.2-6.5 9.2-6.5 9.2 6.5 9.2 6.5-3.2 6.5-9.2 6.5S2.8 12 2.8 12Z" />
                        <circle cx="12" cy="12" r="2.6" />
                      </>
                    )}
                  </svg>
                </button>
              </div>
            </div>

            {error && <ErrorBanner message={error} />}
            <button type="submit" data-testid="login-submit" className="btn-primary min-h-12 w-full !rounded-xl" disabled={busy}>
              {busy ? t("Signing in…") : t("Log in")}
              {!busy && (
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              )}
            </button>
          </form>

          {googleClientId && (
            <div className="mt-6">
              <div className="relative flex items-center py-2">
                <div className="flex-grow border-t border-stone-200" />
                <span className="mx-3 shrink-0 text-xs font-medium text-stone-400">{t("Or continue with")}</span>
                <div className="flex-grow border-t border-stone-200" />
              </div>
              <div className="mt-3 flex justify-center">
                <div ref={googleBtnRef} />
              </div>
            </div>
          )}
          </div>

          <div className="mt-7 border-t border-stone-100 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-stone-600">
              <span>
                {t("New to HarvestAI?")}{" "}
                <Link
                  to="/register"
                  className="font-semibold text-forest-700 underline decoration-forest-300 underline-offset-4 transition hover:text-forest-950"
                >
                  {t("Create an account")}
                </Link>
              </span>
              <span className="text-xs text-stone-400">{t("Language preferences are saved on this device.")}</span>
            </div>
          </div>
        </section>

        <div className="flex flex-col gap-5">
          <section
            aria-labelledby="login-story-title"
            className="relative isolate flex flex-1 flex-col justify-between overflow-hidden rounded-[1.75rem] bg-forest-950 px-6 py-7 text-white shadow-[0_20px_60px_-32px_rgba(13,28,18,0.5)] sm:px-8 sm:py-9 lg:px-10"
            style={{
              backgroundImage:
                "radial-gradient(circle at 85% 12%, rgba(166, 199, 133, 0.24), transparent 42%), radial-gradient(circle at 12% 88%, rgba(74, 140, 92, 0.22), transparent 45%), linear-gradient(145deg, #0d2117 0%, #163826 52%, #1f4b33 100%)",
            }}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 720 280"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-48 w-full opacity-25 sm:h-56"
              preserveAspectRatio="xMidYMax slice"
            >
              <path d="M0 190c112-46 225-15 335 15s238-55 385-15v90H0Z" fill="#52824b" />
              <path d="M0 225c120-38 230 30 360 12s224-44 360-8v51H0Z" fill="#7ba664" />
              <path d="M-20 255c118-55 253-55 397-15s252 35 372-6" fill="none" stroke="#d7e5b3" strokeWidth="1.5" />
            </svg>

            <div className="relative">
              <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-forest-100 backdrop-blur-sm">
                <span className="h-1.5 w-1.5 rounded-full bg-lime-300" />
                {t("The rescue workflow")}
              </p>
              <h2 id="login-story-title" className="mt-5 max-w-lg text-3xl font-bold leading-tight tracking-tight text-white sm:text-4xl">
                {t("From farm surplus to profitable sales.")}
              </h2>
              <p className="mt-3 max-w-lg text-sm leading-6 text-forest-100/85">
                {t("A connected marketplace for growers, buyers and providers.")}
              </p>

              <ul className="mt-7 grid gap-2.5 sm:grid-cols-3">
                {["List the surplus lot", "See ranked, explained buyers", "Sell before it spoils"].map((item, index) => (
                  <li
                    key={item}
                    className="flex flex-col justify-between gap-2 rounded-2xl border border-white/12 bg-white/[0.08] p-3.5 text-xs font-medium leading-5 text-white/95 backdrop-blur-sm"
                  >
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-lime-300/20 text-[11px] font-bold text-lime-200">
                      0{index + 1}
                    </span>
                    <span>{t(item)}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="relative mt-8 space-y-4 border-t border-white/10 pt-6">
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  { title: "AI Price Intelligence", desc: "Agmarknet & eNAM trends with forecast ranges" },
                  { title: "Explainable Matching", desc: "Transparent buyer scoring by distance & price" },
                  { title: "Cold Storage & Fleet", desc: "Reserve nearby storage & track deliveries live" },
                  { title: "Strict Role Workspaces", desc: "Dedicated dashboards for every supply-chain role" },
                ].map((feat) => (
                  <div
                    key={feat.title}
                    className="rounded-xl border border-white/10 bg-black/15 px-3.5 py-3 backdrop-blur-sm"
                  >
                    <p className="text-xs font-semibold text-lime-200">{t(feat.title)}</p>
                    <p className="mt-0.5 text-[11px] leading-4 text-forest-100/80">{t(feat.desc)}</p>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-forest-200/80">
                <span>English · தமிழ் · हिन्दी</span>
                <span>Role-based access · Verified sessions</span>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
