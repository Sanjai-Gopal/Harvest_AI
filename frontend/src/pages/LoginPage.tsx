import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { initializeApp, getApps } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  getAuth,
  RecaptchaVerifier,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  type ConfirmationResult,
} from "firebase/auth";
import { homeForRole, useAuth } from "../context/AuthContext";
import { api, errorMessage } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { DEMO_TOOLS_ENABLED } from "../lib/runtime";
import type { AuthResponse, DemoAccount } from "../types";
import { DemoTag, ErrorBanner } from "../components/ui";

declare global {
  interface Window {
    google?: any;
  }
}

interface FirebaseCfg {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
}

export default function LoginPage() {
  const { user, login, setSession } = useAuth();
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;

  const [mode, setMode] = useState<"password" | "otp" | "firebase_email">("password");
  const [fbEmailMode, setFbEmailMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState("");
  const [role, setRole] = useState("farmer");
  const [googleClientId, setGoogleClientId] = useState<string | null>(null);
  const [cognitoCfg, setCognitoCfg] = useState<{ domain: string; clientId: string } | null>(null);
  const [firebaseCfg, setFirebaseCfg] = useState<FirebaseCfg | null>(null);
  const [smsProvider, setSmsProvider] = useState<string>("dev_local");
  const fbConfirmRef = useRef<ConfirmationResult | null>(null);
  const recaptchaRef = useRef<RecaptchaVerifier | null>(null);
  const googleBtnRef = useRef<HTMLDivElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);
  const [demoAccountsLoading, setDemoAccountsLoading] = useState(DEMO_TOOLS_ENABLED);
  const [demoAccountsError, setDemoAccountsError] = useState("");

  useEffect(() => {
    if (user) navigate(from ?? homeForRole(user.role), { replace: true });
  }, [user, navigate, from]);

  useEffect(() => {
    if (!DEMO_TOOLS_ENABLED) return;
    api<{ accounts: DemoAccount[] }>("/auth/demo-accounts")
      .then((res) => setDemoAccounts(res.accounts))
      .catch((err) => setDemoAccountsError(errorMessage(err)))
      .finally(() => setDemoAccountsLoading(false));
  }, []);

  useEffect(() => {
    api<{
      google_enabled: boolean;
      google_client_id: string | null;
      cognito_enabled?: boolean;
      cognito_domain?: string | null;
      cognito_client_id?: string | null;
      firebase_enabled?: boolean;
      firebase_config?: FirebaseCfg | null;
      sms_provider?: string;
    }>("/auth/providers")
      .then((p) => {
        if (p.sms_provider) setSmsProvider(p.sms_provider);
        if (p.google_enabled && p.google_client_id) setGoogleClientId(p.google_client_id);
        if (p.cognito_enabled && p.cognito_domain && p.cognito_client_id) {
          setCognitoCfg({ domain: p.cognito_domain, clientId: p.cognito_client_id });
        }
        if (p.firebase_enabled && p.firebase_config) {
          setFirebaseCfg(p.firebase_config);
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const code = params.get("code");
    if (!code) return;
    const savedRole = sessionStorage.getItem("harvestai_cognito_role") || role;
    const redirectUri = `${window.location.origin}/login`;
    setBusy(true);
    setError("");
    api<AuthResponse>("/auth/cognito/exchange", {
      method: "POST",
      body: { code, redirect_uri: redirectUri, role: savedRole },
    })
      .then((auth) => {
        sessionStorage.removeItem("harvestai_cognito_role");
        const u = setSession(auth);
        navigate(from ?? homeForRole(u.role), { replace: true });
      })
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setBusy(false));
  }, [location.search, from, navigate, role, setSession]);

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
              body: { id_token: response.credential, role },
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
  }, [googleClientId, role, from, navigate, setSession]);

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

  function formatE164(raw: string): string {
    const cleaned = raw.trim().replace(/[\s-]/g, "");
    if (cleaned.startsWith("+")) return cleaned;
    if (/^\d{10}$/.test(cleaned)) return `+91${cleaned}`;
    return `+${cleaned}`;
  }

  async function sendOtp() {
    setBusy(true);
    setError("");
    setOtpSent("");
    try {
      if (firebaseCfg && smsProvider !== "twilio") {
        const fbApp = getApps().length ? getApps()[0] : initializeApp(firebaseCfg);
        const fbAuth = getAuth(fbApp);
        if (recaptchaRef.current) {
          try { recaptchaRef.current.clear(); } catch { /* ignore */ }
          recaptchaRef.current = null;
        }
        const recaptchaEl = document.getElementById("firebase-recaptcha-container");
        if (recaptchaEl) recaptchaEl.innerHTML = "";
        const slot = document.createElement("div");
        recaptchaEl?.appendChild(slot);
        recaptchaRef.current = new RecaptchaVerifier(fbAuth, slot, { size: "invisible" });
        const targetPhone = formatE164(phone);
        try {
          const confirmation = await signInWithPhoneNumber(fbAuth, targetPhone, recaptchaRef.current);
          fbConfirmRef.current = confirmation;
          setOtpSent(`SMS OTP sent via Firebase to ${targetPhone}.`);
        } catch (fbErr: any) {
          if (String(fbErr?.code || fbErr?.message || "").includes("billing-not-enabled")) {
            fbConfirmRef.current = null;
            const res = await api<{ message: string; dev_otp?: string }>("/auth/phone/send-otp", {
              method: "POST",
              body: { phone: targetPhone },
            });
            setOtpSent(`${res.message} (Firebase live SMS requires Blaze; using free local OTP)`);
            if (res.dev_otp) setOtp(res.dev_otp);
          } else {
            throw fbErr;
          }
        }
      } else {
        const res = await api<{ message: string; dev_otp?: string }>("/auth/phone/send-otp", {
          method: "POST",
          body: { phone: formatE164(phone) },
        });
        setOtpSent(res.message);
        if (res.dev_otp) setOtp(res.dev_otp);
      }
    } catch (err: any) {
      if (recaptchaRef.current) {
        recaptchaRef.current.clear();
        recaptchaRef.current = null;
      }
      setError(err?.message || errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function verifyOtp(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (firebaseCfg && fbConfirmRef.current) {
        const cred = await fbConfirmRef.current.confirm(otp.trim());
        const idToken = await cred.user.getIdToken();
        const res = await api<AuthResponse>("/auth/firebase-phone", {
          method: "POST",
          body: { id_token: idToken, role },
        });
        const loggedIn = setSession(res);
        navigate(from ?? homeForRole(loggedIn.role), { replace: true });
      } else {
        const res = await api<AuthResponse>("/auth/phone/verify-otp", {
          method: "POST",
          body: { phone: formatE164(phone), otp, role },
        });
        const loggedIn = setSession(res);
        navigate(from ?? homeForRole(loggedIn.role), { replace: true });
      }
    } catch (err: any) {
      setError(err?.message || errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function submitFirebaseEmail(e: FormEvent) {
    e.preventDefault();
    if (!firebaseCfg) return;
    setBusy(true);
    setError("");
    try {
      const fbApp = getApps().length ? getApps()[0] : initializeApp(firebaseCfg);
      const fbAuth = getAuth(fbApp);
      const cred =
        fbEmailMode === "signup"
          ? await createUserWithEmailAndPassword(fbAuth, email.trim(), password)
          : await signInWithEmailAndPassword(fbAuth, email.trim(), password);
      if (fbEmailMode === "signup" && cred.user && !cred.user.emailVerified) {
        await sendEmailVerification(cred.user).catch(() => undefined);
      }
      const idToken = await cred.user.getIdToken();
      const res = await api<AuthResponse>("/auth/firebase-email", {
        method: "POST",
        body: { id_token: idToken, role },
      });
      const loggedIn = setSession(res);
      navigate(from ?? homeForRole(loggedIn.role), { replace: true });
    } catch (err: any) {
      setError(err?.message || errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function quickLogin(account: DemoAccount) {
    setBusy(true);
    setError("");
    try {
      const loggedIn = await login(account.email, account.password);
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
      <div className="mx-auto grid max-w-7xl items-start gap-5 px-4 py-7 sm:px-6 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:gap-7 lg:px-8 lg:py-10">
        <section
          aria-labelledby="login-title"
          className="rounded-[1.75rem] border border-stone-200/80 bg-white/95 p-6 shadow-[0_20px_60px_-32px_rgba(13,28,18,0.28)] sm:p-8 lg:p-10"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-forest-100 text-forest-800">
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

          <h1 id="login-title" className="mt-7 text-3xl font-bold tracking-tight text-forest-950 sm:text-4xl">
            {t("Log in to HarvestAI")}
          </h1>
          <p className="mt-3 max-w-md text-sm leading-6 text-stone-600 sm:text-base">
            {DEMO_TOOLS_ENABLED
              ? t("Use your account, or pick a demo role to explore the workflow.")
              : t("Sign in to access your HarvestAI workspace.")}
          </p>

          <div className="mt-5 flex flex-wrap gap-2">
            <button type="button" onClick={() => setMode("password")} className={mode === "password" ? "btn-primary !py-1.5 text-xs" : "btn-secondary !py-1.5 text-xs"}>
              {t("Email / Phone")}
            </button>
            <button type="button" onClick={() => setMode("otp")} className={mode === "otp" ? "btn-primary !py-1.5 text-xs" : "btn-secondary !py-1.5 text-xs"}>
              {smsProvider === "twilio" ? "Phone OTP (Twilio SMS)" : firebaseCfg ? "Phone OTP (Firebase)" : "Phone OTP"}
            </button>
            {firebaseCfg && (
              <button type="button" onClick={() => setMode("firebase_email")} className={mode === "firebase_email" ? "btn-primary !py-1.5 text-xs" : "btn-secondary !py-1.5 text-xs"}>
                Firebase Email
              </button>
            )}
          </div>

          {from && (
            <p className="mt-5 rounded-xl border border-forest-200 bg-forest-50 px-4 py-3 text-sm text-forest-800">
              {t("Please sign in to continue to")} {from}.
            </p>
          )}

          {mode === "firebase_email" ? (
          <form onSubmit={submitFirebaseEmail} className="mt-6 space-y-4">
            <div className="flex gap-2">
              <button type="button" onClick={() => setFbEmailMode("signin")} className={fbEmailMode === "signin" ? "btn-primary !py-1 text-xs" : "btn-secondary !py-1 text-xs"}>
                Sign In
              </button>
              <button type="button" onClick={() => setFbEmailMode("signup")} className={fbEmailMode === "signup" ? "btn-primary !py-1 text-xs" : "btn-secondary !py-1 text-xs"}>
                Register with Verification Email
              </button>
            </div>
            <div>
              <label className="label" htmlFor="fb-email">Email</label>
              <input id="fb-email" type="email" required className="input" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="fb-password">Password (min 6 chars)</label>
              <input id="fb-password" type="password" required className="input" placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="fb-email-role">Role (for new account)</label>
              <select id="fb-email-role" className="input" value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="farmer">Farmer</option>
                <option value="buyer">Buyer</option>
                <option value="wholesaler">Wholesaler</option>
                <option value="retailer">Retailer</option>
                <option value="processor">Food Processor</option>
                <option value="fpo_admin">FPO Admin</option>
                <option value="storage_provider">Storage Provider</option>
                <option value="transport_provider">Transport Provider</option>
              </select>
            </div>
            {error && <ErrorBanner message={error} />}
            <button type="submit" className="btn-primary w-full" disabled={busy}>
              {busy ? "Authenticating…" : fbEmailMode === "signup" ? "Create Firebase Account & Verify" : "Sign In with Firebase Email"}
            </button>
          </form>
          ) : mode === "otp" ? (
          <form onSubmit={verifyOtp} className="mt-6 space-y-4">
            <div>
              <label className="label" htmlFor="login-phone">Phone Number</label>
              <div className="flex gap-2">
                <input id="login-phone" type="tel" required className="input flex-1" placeholder="+919876543210" value={phone} onChange={(e) => setPhone(e.target.value)} />
                <button type="button" onClick={() => void sendOtp()} disabled={busy || !phone.trim()} className="btn-secondary shrink-0">Send OTP</button>
              </div>
              {otpSent && <p className="mt-1.5 text-xs text-forest-700">{otpSent}</p>}
            </div>
            <div>
              <label className="label" htmlFor="login-otp">6-Digit OTP</label>
              <input id="login-otp" type="text" required className="input" placeholder="123456" value={otp} onChange={(e) => setOtp(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="login-role">Role (for new account)</label>
              <select id="login-role" className="input" value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="farmer">Farmer</option>
                <option value="buyer">Buyer</option>
                <option value="wholesaler">Wholesaler</option>
                <option value="retailer">Retailer</option>
                <option value="processor">Food Processor</option>
                <option value="fpo_admin">FPO Admin</option>
                <option value="storage_provider">Storage Provider</option>
                <option value="transport_provider">Transport Provider</option>
              </select>
            </div>
            <div id="firebase-recaptcha-container" />
            {error && <ErrorBanner message={error} />}
            <button type="submit" className="btn-primary w-full" disabled={busy}>
              {busy ? "Verifying…" : "Verify OTP & Continue"}
            </button>
          </form>
          ) : (
          <form onSubmit={submit} className="mt-8 space-y-5" noValidate>
            <div>
              <label className="label" htmlFor="login-email">
                {t("Email")}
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
                  type="email"
                  required
                  autoComplete="email"
                  className="input !h-12 !pl-11"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="label" htmlFor="login-password">
                {t("Password")}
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
          )}

          {(googleClientId || cognitoCfg) && (
            <div className="mt-5 space-y-3 border-t border-stone-100 pt-4">
              {cognitoCfg && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    sessionStorage.setItem("harvestai_cognito_role", role);
                    const redirectUri = encodeURIComponent(`${window.location.origin}/login`);
                    window.location.href = `${cognitoCfg.domain.replace(/\/$/, "")}/login?client_id=${encodeURIComponent(cognitoCfg.clientId)}&response_type=code&scope=email+openid+phone&redirect_uri=${redirectUri}`;
                  }}
                  className="btn-secondary w-full"
                >
                  Continue with AWS Cognito (Phone / Email OTP)
                </button>
              )}
              {googleClientId && (
                <div>
                  <p className="mb-2 text-xs text-stone-500">Or continue with Google:</p>
                  <div ref={googleBtnRef} />
                </div>
              )}
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-between gap-2 text-sm text-stone-600">
            <span>
              {t("New to HarvestAI?")}{" "}
              <Link
                to="/register"
                className="font-semibold text-forest-700 underline decoration-forest-300 underline-offset-4 transition hover:text-forest-950"
              >
                {t("Create an account")}
              </Link>
            </span>
            <Link to="/forgot-password" className="text-xs font-medium text-stone-500 hover:text-forest-700">
              Forgot password?
            </Link>
          </div>
          <p className="mt-5 border-t border-stone-100 pt-4 text-xs leading-5 text-stone-500">
            {t("Language preferences are saved on this device.")}
          </p>
        </section>

        <div className="grid gap-5">
          <section
            aria-labelledby="login-story-title"
            className="relative isolate overflow-hidden rounded-[1.75rem] bg-forest-950 px-6 py-7 text-white shadow-[0_20px_60px_-32px_rgba(13,28,18,0.5)] sm:px-8 sm:py-8 lg:px-9"
            style={{
              backgroundImage:
                "radial-gradient(circle at 82% 10%, rgba(166, 199, 133, 0.3), transparent 34%), linear-gradient(135deg, #10251a 0%, #173b28 54%, #244b34 100%)",
            }}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 720 320"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-56 w-full opacity-35 sm:h-64"
              preserveAspectRatio="xMidYMax slice"
            >
              <circle cx="585" cy="60" r="35" fill="#d8e6ad" />
              <path d="M0 227c112-52 225-19 335 13s238-61 385-17v97H0Z" fill="#6b9b61" />
              <path d="M0 257c120-42 230 36 360 15s224-51 360-10v58H0Z" fill="#91b676" />
              <path d="M-20 312c118-70 253-71 397-21s252 42 372-8" fill="none" stroke="#d7e5b3" strokeWidth="2" />
              <path d="M-20 287c118-70 253-71 397-21s252 42 372-8" fill="none" stroke="#d7e5b3" strokeWidth="2" />
              <path d="M-20 262c118-70 253-71 397-21s252 42 372-8" fill="none" stroke="#d7e5b3" strokeWidth="2" />
            </svg>

            <div className="relative">
              <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-forest-100">
                <span className="h-1.5 w-1.5 rounded-full bg-lime-300" />
                {t("The rescue workflow")}
              </p>
              <h2 id="login-story-title" className="mt-5 max-w-lg text-3xl font-bold leading-tight tracking-tight text-white sm:text-4xl">
                {t("From farm surplus to profitable sales.")}
              </h2>
              <p className="mt-3 max-w-lg text-sm leading-6 text-forest-100/85">
                {t("A connected marketplace for growers, buyers and providers.")}
              </p>

              <ul className="mt-7 grid gap-2 sm:grid-cols-3">
                {["List the surplus lot", "See ranked, explained buyers", "Sell before it spoils"].map((item, index) => (
                  <li
                    key={item}
                    className="flex items-start gap-2 rounded-xl border border-white/10 bg-white/[0.07] px-3 py-3 text-xs font-medium leading-5 text-white/95 backdrop-blur-sm"
                  >
                    <span className="mt-0.5 font-bold text-lime-200">0{index + 1}</span>
                    <span>{t(item)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {DEMO_TOOLS_ENABLED && (
          <section aria-labelledby="demo-accounts-title" className="card overflow-hidden p-5 sm:p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-forest-700">{t("Demo data")}</p>
                <h2 id="demo-accounts-title" className="mt-1 text-xl font-bold tracking-tight text-forest-950">
                  {t("Sign in with a demo account")}
                </h2>
                <p className="mt-1 text-xs text-stone-500">{t("One-click role sign-in")}</p>
              </div>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-forest-50 text-forest-700">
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
                  <path d="M4 19.5h16M6.5 16V9m5.5 7V5m5.5 11v-4" />
                  <path d="m4 8 6-3 5.5 4 4.5-3" />
                </svg>
              </span>
            </div>

            <div className="mt-4">
              {demoAccountsLoading ? (
                <div className="flex items-center gap-3 rounded-xl bg-cream-50 px-4 py-5 text-sm text-stone-600" role="status">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-forest-200 border-t-forest-700" aria-hidden="true" />
                  {t("Loading demo accounts…")}
                </div>
              ) : demoAccountsError ? (
                <ErrorBanner message={demoAccountsError} />
              ) : demoAccounts.length > 0 ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  {demoAccounts.map((account) => {
                    const roleLabel = t(account.role_label);
                    return (
                      <button
                        key={account.email}
                        type="button"
                        disabled={busy}
                        onClick={() => void quickLogin(account)}
                        className="group flex min-w-0 items-center gap-3 rounded-xl border border-stone-200/80 bg-white p-3 text-left transition hover:-translate-y-0.5 hover:border-forest-300 hover:bg-forest-50 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest-500 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <span
                          aria-hidden="true"
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-forest-50 text-sm font-bold text-forest-700 transition group-hover:bg-white"
                        >
                          {roleLabel.slice(0, 1)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-bold text-forest-950">{roleLabel}</span>
                          <span className="mt-0.5 block truncate text-[11px] text-stone-500">{account.email}</span>
                        </span>
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          className="h-4 w-4 shrink-0 text-forest-700 transition group-hover:translate-x-0.5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M5 12h14M13 6l6 6-6 6" />
                        </svg>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="rounded-xl bg-cream-50 px-4 py-5 text-sm text-stone-600">
                  {t("Demo accounts are not available on this instance.")}
                </p>
              )}
            </div>

            <p className="mt-4 flex flex-wrap items-start gap-2 border-t border-stone-100 pt-4 text-xs leading-5 text-stone-500">
              <DemoTag label={t("Demo only")} />
              <span>{t("These seeded credentials exist for evaluation and are disabled in production.")}</span>
            </p>
          </section>
          )}
        </div>
      </div>
    </div>
  );
}
