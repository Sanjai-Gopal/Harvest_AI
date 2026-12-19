import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { homeForRole, useAuth } from "../context/AuthContext";
import { api, errorMessage } from "../lib/api";
import { useI18n } from "../lib/i18n";
import type { DemoAccount } from "../types";
import { DemoTag, ErrorBanner } from "../components/ui";

export default function LoginPage() {
  const { user, login } = useAuth();
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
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
  }, []);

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
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-forest-600">{t("Welcome back")}</p>
        <h1 className="mt-2 text-3xl text-forest-950">{t("Log in to HarvestAI")}</h1>
        <p className="mt-2 text-sm text-stone-600">{t("Use your account, or pick a demo role to explore the workflow.")}</p>

        {from && (
          <p className="mt-4 rounded-xl border border-forest-200 bg-forest-50 px-3 py-2 text-xs text-forest-800">
            {t("Please sign in to continue to")} {from}.
          </p>
        )}

        <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
          <div>
            <label className="label" htmlFor="login-email">
              {t("Email")}
            </label>
            <input
              id="login-email"
              type="email"
              required
              autoComplete="email"
              className="input"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="login-password">
              {t("Password")}
            </label>
            <input
              id="login-password"
              type="password"
              required
              autoComplete="current-password"
              className="input"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          {error && <ErrorBanner message={error} />}
          <button type="submit" className="btn-primary w-full" disabled={busy}>
            {busy ? t("Signing in…") : t("Log in")}
          </button>
        </form>

        <p className="mt-6 text-sm text-stone-600">
          {t("New to HarvestAI?")}{" "}
          <Link to="/register" className="font-semibold text-forest-700 underline decoration-forest-300 underline-offset-4">
            {t("Create an account")}
          </Link>
        </p>
      </div>

      <div className="card h-fit overflow-hidden">
        <div className="border-b border-stone-100 bg-forest-950 px-5 py-4">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-forest-200">{t("Demo data")}</p>
          <h2 className="mt-1 text-xl text-cream-50">{t("Sign in with a demo account")}</h2>
        </div>
        <div className="space-y-2 p-4">
          {demoAccounts.length === 0 && <p className="px-1 py-4 text-sm text-stone-500">{t("Demo accounts are not available on this instance.")}</p>}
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
              <span className="text-xs font-semibold text-forest-700">{t("Sign in →")}</span>
            </button>
          ))}
        </div>
        <p className="border-t border-stone-100 px-5 py-3 text-xs text-amber-800">
          <DemoTag label={t("Demo only")} /> {t("These seeded credentials exist for evaluation and are disabled in production.")}
        </p>
      </div>
    </div>
  );
}
