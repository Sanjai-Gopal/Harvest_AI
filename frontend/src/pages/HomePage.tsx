import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { homeForRole, useAuth } from "../context/AuthContext";
import { api, errorMessage } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { DEMO_TOOLS_ENABLED } from "../lib/runtime";
import type { DemoAccount, Listing, MarketSummary, Paginated, SurplusAlert, SurplusAnalytics } from "../types";
import { DemoTag, ErrorBanner } from "../components/ui";

interface HomeStats {
  listings: number;
  alerts: number;
  markets: number;
  kgAtRisk: number;
}

const STEPS = [
  {
    n: "01",
    title: "List the surplus lot",
    text: "A farmer records crop, quantity, grade, harvest date, asking price and pickup location in under a minute.",
  },
  {
    n: "02",
    title: "See ranked, explained buyers",
    text: "A deterministic scoring engine filters incompatible buyers, then ranks the rest on crop, quantity, distance, price, quality, delivery and readiness — with every reason shown.",
  },
  {
    n: "03",
    title: "Sell before it spoils",
    text: "The buyer requests, the farmer accepts, and the order moves through a validated lifecycle with stock reserved and released transactionally.",
  },
];

export default function HomePage() {
  const { user, login } = useAuth();
  const { t } = useI18n();
  const navigate = useNavigate();
  const [stats, setStats] = useState<HomeStats | null>(null);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);
  const [demoNote, setDemoNote] = useState("");
  const [busyEmail, setBusyEmail] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [listings, alerts, markets, analytics, accounts] = await Promise.all([
          api<Paginated<Listing>>("/listings?page_size=1&status=available"),
          api<Paginated<SurplusAlert>>("/surplus?status=active&page_size=1"),
          api<MarketSummary[]>("/ai/markets"),
          api<SurplusAnalytics>("/surplus/analytics"),
          DEMO_TOOLS_ENABLED
            ? api<{ accounts: DemoAccount[]; note: string }>("/auth/demo-accounts")
            : Promise.resolve(null),
        ]);
        if (cancelled) return;
        setStats({
          listings: listings.total,
          alerts: alerts.total,
          markets: markets.length,
          kgAtRisk: analytics.summary.kg_at_risk,
        });
        if (accounts) {
          setDemoAccounts(accounts.accounts);
          setDemoNote(accounts.note);
        }
      } catch (err) {
        if (!cancelled) setError(errorMessage(err));
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleDemoLogin(account: DemoAccount) {
    setBusyEmail(account.email);
    setError("");
    try {
      const loggedIn = await login(account.email, account.password);
      navigate(homeForRole(loggedIn.role));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyEmail(null);
    }
  }

  return (
    <div>
      {/* Hero */}
      <section className="relative overflow-hidden">
        <img
          src="/images/farmer-paddy-walk.jpg"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-20 h-full w-full object-cover object-center opacity-[0.16]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-r from-cream-50/95 via-cream-50/80 to-cream-50/60"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-b from-cream-50/40 via-transparent to-cream-50"
        />
        <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60rem_30rem_at_85%_-10%,rgba(66,124,79,0.16),transparent),radial-gradient(40rem_24rem_at_-10%_110%,rgba(245,158,11,0.14),transparent)]" />
        <div className="mx-auto grid max-w-7xl gap-12 px-4 pb-16 pt-14 sm:px-6 lg:grid-cols-[1.15fr_0.85fr] lg:items-center lg:px-8 lg:pb-24 lg:pt-20">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-forest-200 bg-white/70 px-3 py-1 text-xs font-semibold text-forest-800">
              <span className="h-1.5 w-1.5 rounded-full bg-forest-500" />
              {DEMO_TOOLS_ENABLED ? t("Hackathon MVP · one connected rescue workflow") : t("Farm-to-Market Platform")}
            </p>
            <h1 className="mt-5 text-4xl leading-[1.08] text-forest-950 sm:text-5xl lg:text-6xl">
              {t("From farm surplus to")} <span className="text-forest-600">{t("profitable sales")}</span> {t("— before it spoils.")}
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-stone-600 sm:text-lg">
              {DEMO_TOOLS_ENABLED
                ? t("HarvestAI connects farmers with surplus perishable produce to the buyers most likely to purchase it, explains every recommendation, and moves the deal from request to paid order without spreadsheets or phone tag.")
                : t("HarvestAI helps farmers and buyers coordinate listings, requests and delivery through one transparent marketplace.")}
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/marketplace" className="btn-primary !px-5 !py-3">
                {t("Browse available produce")}
              </Link>
              {user ? (
                <Link to={homeForRole(user.role)} className="btn-secondary !px-5 !py-3">
                  {t("Open my dashboard")}
                </Link>
              ) : (
                <Link to="/register" className="btn-secondary !px-5 !py-3">
                  {t("List your surplus")}
                </Link>
              )}
            </div>

            <dl className="mt-10 grid max-w-xl grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: t("Available lots"), value: stats ? stats.listings : "…" },
                { label: t("Active rescue alerts"), value: stats ? stats.alerts : "…" },
                { label: t("Produce at risk"), value: stats ? `${Math.round(stats.kgAtRisk).toLocaleString("en-IN")} kg` : "…" },
                { label: t("Reference markets"), value: stats ? stats.markets : "…" },
              ].map((item) => (
                <div key={item.label} className="rounded-xl border border-stone-200/90 bg-white/85 px-3 py-3 shadow-xs backdrop-blur-sm">
                  <dt className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">{item.label}</dt>
                  <dd className="mt-1 font-display text-xl text-forest-950">{item.value}</dd>
                </div>
              ))}
            </dl>
            {DEMO_TOOLS_ENABLED && (
              <p className="mt-2 text-xs text-stone-500">{t("Live counts from this demo instance's database. Seeded lots are labelled as demo data.")}</p>
            )}
          </div>

          {DEMO_TOOLS_ENABLED ? (
            <div className="card overflow-hidden">
              <div className="border-b border-stone-100 bg-forest-950 px-5 py-4 text-cream-50">
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-forest-200">{t("Try the demo")}</p>
                <h2 className="mt-1 text-2xl text-cream-50">{t("One-click role sign-in")}</h2>
                <p className="mt-1 text-sm text-forest-100/80">{t("Jump straight into a role with seeded demo data.")}</p>
              </div>
              <div className="max-h-[420px] space-y-2 overflow-y-auto p-4">
                {demoAccounts.length === 0 && !error && <p className="px-1 py-6 text-center text-sm text-stone-500">{t("Loading demo accounts…")}</p>}
                {demoAccounts.map((account) => (
                  <button
                    key={account.email}
                    type="button"
                    disabled={busyEmail !== null}
                    onClick={() => void handleDemoLogin(account)}
                    className="flex w-full items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white px-3.5 py-2.5 text-left transition hover:border-forest-300 hover:bg-forest-50 disabled:opacity-60"
                  >
                    <span>
                      <span className="block text-sm font-semibold text-forest-950">{account.role_label}</span>
                      <span className="block text-xs text-stone-500">{account.email}</span>
                    </span>
                    <span className="shrink-0 text-xs font-semibold text-forest-700">
                      {busyEmail === account.email ? t("Signing in…") : t("Use account →")}
                    </span>
                  </button>
                ))}
              </div>
              {demoNote && (
                <p className="border-t border-stone-100 px-5 py-3 text-xs text-amber-800">
                  <DemoTag label={t("Demo credentials")} /> {t(demoNote)}
                </p>
              )}
            </div>
          ) : (
            <section aria-labelledby="home-network-title" className="relative isolate flex min-h-[420px] flex-col justify-end overflow-hidden rounded-[1.75rem] bg-forest-950 px-6 py-7 text-white shadow-[0_20px_60px_-32px_rgba(13,28,18,0.5)] sm:px-8 sm:py-9">
              <img
                src="/images/farm-field-tractor.jpg"
                alt="Farmers ploughing a green paddy field with bullocks and tractor"
                className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-t from-forest-950 via-forest-950/80 to-forest-950/30"
              />
              <div className="relative">
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-lime-200">{t("Farm-to-Market Platform")}</p>
                <h2 id="home-network-title" className="mt-2.5 text-3xl font-bold leading-tight text-white">
                  {t("From farm surplus to profitable sales.")}
                </h2>
                <p className="mt-2.5 text-sm leading-6 text-forest-100/90">
                  {t("A connected marketplace for growers, buyers and providers.")}
                </p>
                <div className="mt-5 grid grid-cols-2 gap-2">
                  {["Farmer", "Buyer", "Storage Provider", "Transport Provider"].map((role) => (
                    <span key={role} className="rounded-xl border border-white/20 bg-forest-950/55 px-3 py-2 text-sm font-medium text-white backdrop-blur-sm">
                      {t(role)}
                    </span>
                  ))}
                </div>
                <Link to="/register" className="btn-primary mt-5 !bg-cream-50 !text-forest-950 hover:!bg-white">
                  {t("Create an account")}
                </Link>
              </div>
            </section>
          )}
        </div>
      </section>

      {error && (
        <div className="mx-auto max-w-7xl px-4 pb-6 sm:px-6 lg:px-8">
          <ErrorBanner message={error} />
        </div>
      )}

      {/* How it works */}
      <section className="border-y border-stone-200 bg-white/60">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-forest-600">{t("Farm-to-Market Platform")}</p>
          <h2 className="mt-2 max-w-2xl text-3xl text-forest-950 sm:text-4xl">{t("One vertical slice, proven end to end")}</h2>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {STEPS.map((step, idx) => {
              const stepImages = [
                "/images/farmer-paddy-walk.jpg",
                "/images/market-mandi.jpg",
                "/images/transport-truck.jpg",
              ];
              return (
                <div key={step.n} className="card overflow-hidden">
                  <div className="h-44 overflow-hidden bg-forest-100">
                    <img
                      src={stepImages[idx % stepImages.length]}
                      alt={t(step.title)}
                      loading="lazy"
                      className="h-full w-full object-cover transition duration-500 hover:scale-105"
                    />
                  </div>
                  <div className="p-6">
                    <span className="font-display text-3xl text-forest-300">{step.n}</span>
                    <h3 className="mt-2 text-xl text-forest-950">{t(step.title)}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-stone-600">{t(step.text)}</p>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { title: "Fresh Harvest", subtitle: "Tomatoes, onions, mangoes & grains", img: "/images/crop-tomato.jpg", to: "/marketplace" },
              { title: "Surplus Rescue", subtitle: "Move perishable lots before spoilage", img: "/images/crop-mango.jpg", to: "/surplus" },
              { title: "Cold Storage", subtitle: "Book verified temperature-controlled hubs", img: "/images/cold-storage.jpg", to: "/storage" },
              { title: "Farm Logistics", subtitle: "Track reefer & mandi transport", img: "/images/transport-truck.jpg", to: "/transport" },
            ].map((item) => (
              <Link key={item.title} to={item.to} className="group relative isolate flex h-48 flex-col justify-end overflow-hidden rounded-2xl bg-forest-950 p-4 text-white shadow-sm">
                <img src={item.img} alt={item.title} loading="lazy" className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-105" />
                <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-forest-950/90 via-forest-950/35 to-transparent" />
                <div className="relative">
                  <p className="font-display text-lg font-semibold text-white">{item.title}</p>
                  <p className="mt-0.5 text-xs text-forest-100/90">{item.subtitle}</p>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {DEMO_TOOLS_ENABLED && (
        <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="grid gap-8 lg:grid-cols-[1fr_1fr]">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-forest-600">{t("Truthful by design")}</p>
            <h2 className="mt-2 text-3xl text-forest-950">{t("What this demo is — and is not")}</h2>
            <ul className="mt-6 space-y-3 text-sm leading-relaxed text-stone-700">
              <li className="flex gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-forest-500" />
                Matching is a transparent, deterministic scoring algorithm with published weights and human-readable reasons — not an
                opaque &ldquo;AI ranking&rdquo;.
              </li>
              <li className="flex gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-forest-500" />
                Seeded produce lots, buyers and orders are clearly labelled <span className="font-semibold">Demo data</span>.
              </li>
              <li className="flex gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-forest-500" />
                Price history and forecasts come from a <span className="font-semibold">synthetic demonstration dataset</span> until
                verified Agmarknet/eNAM data is imported. Forecasts are statistical estimates, never guaranteed prices.
              </li>
              <li className="flex gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-forest-500" />
                The payment step is a labelled mock gateway — no real money moves.
              </li>
            </ul>
          </div>
          <div className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-stone-100 px-5 py-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">{t("Sample reference price")}</p>
                <p className="font-display text-lg text-forest-950">{t("Synthetic market snapshot")}</p>
              </div>
              <DemoTag label={t("Synthetic demo")} />
            </div>
            <div className="space-y-3 p-5 text-sm">
              <p className="text-stone-600">
                Latest recorded modal price for <span className="font-semibold text-forest-950">Tomato</span> at Koyambedu Wholesale
                Market is shown in the Price Intelligence page with its source label, date and unit. It is seeded sample data — not a
                live mandi quote.
              </p>
              <div className="rounded-xl bg-forest-50 px-4 py-3 text-forest-900">
                <p className="text-xs font-semibold uppercase tracking-wide text-forest-600">{t("Try it")}</p>
                <p className="mt-1 text-sm">
                  {t("Open")} <Link to="/intelligence" className="font-semibold underline decoration-forest-300 underline-offset-4">{t("Price intelligence")}</Link>{" "}
                  {t("to see the source label and ask the grounded assistant in a supported language.")}
                </p>
              </div>
              <p className="text-xs text-stone-500">
                Reference values are stored per observation with crop, market, date, unit, source and status (historical / predicted /
                demo). No live prices are fabricated.
              </p>
            </div>
          </div>
        </div>
        </section>
      )}
    </div>
  );
}
