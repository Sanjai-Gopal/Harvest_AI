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
  const fbConfirmRef = useRef<ConfirmationResult | null>(null);
  const recaptchaRef = useRef<RecaptchaVerifier | null>(null);
  const googleBtnRef = useRef<HTMLDivElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);

  useEffect(() => {
    if (user) navigate(from ?? homeForRole(user.role), { replace: true });
  }, [user, navigate, from]);

  useEffect(() => {
    api<{ accounts: DemoAccount[] }>("/auth/demo-accounts")
      .then((res) => setDemoAccounts(res.accounts))
      .catch(() => undefined);
    api<{
      google_enabled: boolean;
      google_client_id: string | null;
      cognito_enabled?: boolean;
      cognito_domain?: string | null;
      cognito_client_id?: string | null;
      firebase_enabled?: boolean;
      firebase_config?: FirebaseCfg | null;
    }>("/auth/providers")
      .then((p) => {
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
      if (firebaseCfg) {
        const fbApp = getApps().length ? getApps()[0] : initializeApp(firebaseCfg);
        const fbAuth = getAuth(fbApp);
        if (!recaptchaRef.current) {
          recaptchaRef.current = new RecaptchaVerifier(fbAuth, "firebase-recaptcha-container", { size: "invisible" });
        }
        const targetPhone = formatE164(phone);
        const confirmation = await signInWithPhoneNumber(fbAuth, targetPhone, recaptchaRef.current);
        fbConfirmRef.current = confirmation;
        setOtpSent(`SMS OTP sent via Firebase to ${targetPhone}.`);
      } else {
        const res = await api<{ message: string; dev_otp?: string }>("/auth/phone/send-otp", {
          method: "POST",
          body: { phone },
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
          body: { phone, otp, role },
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
    <div className="mx-auto grid max-w-5xl gap-8 px-4 py-12 sm:px-6 lg:grid-cols-[1fr_0.9fr] lg:py-16">
      <div className="card p-6 sm:p-8">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-forest-600">Welcome back</p>
        <h1 className="mt-2 text-3xl text-forest-950">Log in to HarvestAI</h1>
        <p className="mt-2 text-sm text-stone-600">Use email, phone number, OTP, or Google. One role per account.</p>

        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => setMode("password")} className={mode === "password" ? "btn-primary !py-1.5 text-xs" : "btn-secondary !py-1.5 text-xs"}>
            Email / Phone
          </button>
          <button type="button" onClick={() => setMode("otp")} className={mode === "otp" ? "btn-primary !py-1.5 text-xs" : "btn-secondary !py-1.5 text-xs"}>
            {firebaseCfg ? "Phone OTP (Firebase)" : "Phone OTP"}
          </button>
          {firebaseCfg && (
            <button type="button" onClick={() => setMode("firebase_email")} className={mode === "firebase_email" ? "btn-primary !py-1.5 text-xs" : "btn-secondary !py-1.5 text-xs"}>
              Firebase Email
            </button>
          )}
        </div>

        {from && (
          <p className="mt-4 rounded-xl border border-forest-200 bg-forest-50 px-3 py-2 text-xs text-forest-800">
            Please sign in to continue to {from}.
          </p>
        )}

        {mode === "password" ? (
          <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
            <div>
              <label className="label" htmlFor="login-email">Email or Phone Number</label>
              <input id="login-email" type="text" required autoComplete="username" className="input" placeholder="you@example.com or +919876543210" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="login-password">Password</label>
              <input id="login-password" type="password" required autoComplete="current-password" className="input" placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            {error && <ErrorBanner message={error} />}
            <button type="submit" className="btn-primary w-full" disabled={busy}>
              {busy ? "Signing in…" : "Log in"}
            </button>
          </form>
        ) : mode === "firebase_email" ? (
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
        ) : (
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
            New to HarvestAI?{" "}
            <Link to="/register" className="font-semibold text-forest-700 underline decoration-forest-300 underline-offset-4">
              Create an account
            </Link>
          </span>
          <Link to="/forgot-password" className="text-xs font-medium text-stone-500 hover:text-forest-700">
            Forgot password?
          </Link>
        </div>
      </div>

      <div className="card h-fit overflow-hidden">
        <div className="border-b border-stone-100 bg-forest-950 px-5 py-4">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-forest-200">Demo data</p>
          <h2 className="mt-1 text-xl text-cream-50">Sign in with a demo account</h2>
        </div>
        <div className="space-y-2 p-4">
          {demoAccounts.length === 0 && <p className="px-1 py-4 text-sm text-stone-500">Demo accounts are not available on this instance.</p>}
          {demoAccounts.map((account) => (
            <button
              key={account.email}
              type="button"
              disabled={busy}
              onClick={() => void quickLogin(account)}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-stone-200 px-3.5 py-2.5 text-left transition hover:border-forest-300 hover:bg-forest-50 disabled:opacity-60"
            >
              <span>
                <span className="block text-sm font-semibold text-forest-950">{account.role_label}</span>
                <span className="block text-xs text-stone-500">{account.email}</span>
              </span>
              <span className="text-xs font-semibold text-forest-700">Sign in →</span>
            </button>
          ))}
        </div>
        <p className="border-t border-stone-100 px-5 py-3 text-xs text-amber-800">
          <DemoTag label="Demo only" /> These seeded credentials exist for evaluation and are disabled in production.
        </p>
      </div>
    </div>
  );
}
