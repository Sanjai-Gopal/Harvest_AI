import { useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { homeForRole, useAuth } from "../context/AuthContext";
import { LANGUAGES, useI18n } from "../lib/i18n";
import { DEMO_TOOLS_ENABLED } from "../lib/runtime";
import NotificationBell from "./NotificationBell";
import VoiceAgentWidget from "./VoiceAgentWidget";

function LeafLogo() {
  return (
    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-forest-700 text-cream-50 shadow-sm">
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M5 19c0-8 5-13 14-14 0 9-4 14-11 14H5Z" />
        <path d="M5 19c3-4 6-7 10-9" />
      </svg>
    </span>
  );
}

const NAV_LINKS: Array<{ to: string; label: string; roles?: string[]; public?: boolean }> = [
  { to: "/marketplace", label: "Marketplace", roles: ["buyer", "wholesaler", "retailer", "processor", "admin"], public: true },
  { to: "/farmer/listings/new", label: "Add Listing", roles: ["farmer", "fpo_admin"] },
  { to: "/ai/crop-recommendation", label: "Crop & Weather", roles: ["farmer", "fpo_admin"] },
  { to: "/ai/profit-calculator", label: "Profit Calc", roles: ["farmer", "fpo_admin"] },
  { to: "/ai/crop-health", label: "Spoilage Guard", roles: ["farmer", "fpo_admin", "storage_provider"] },
  { to: "/surplus", label: "Surplus board", roles: ["farmer", "fpo_admin", "buyer", "wholesaler", "retailer", "processor", "admin"], public: true },
  { to: "/storage", label: "Storage", roles: ["farmer", "fpo_admin", "buyer", "wholesaler", "retailer", "processor", "storage_provider", "admin"], public: true },
  { to: "/transport", label: "Transport", roles: ["farmer", "fpo_admin", "buyer", "wholesaler", "retailer", "processor", "transport_provider", "admin"], public: true },
  { to: "/intelligence", label: "Price intelligence", roles: ["farmer", "fpo_admin", "buyer", "wholesaler", "retailer", "processor", "admin"], public: true },
];

export default function Layout() {
  const { user, logout } = useAuth();
  const { language, setLanguage, t } = useI18n();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  const dashboardPath = user ? homeForRole(user.role) : "/login";
  const dashboardLabel =
    user && (user.role === "farmer" || user.role === "fpo_admin")
      ? t("Farmer dashboard")
      : user && user.role === "admin"
        ? t("Admin overview")
        : user && user.role === "storage_provider"
          ? t("Storage dashboard")
          : user && user.role === "transport_provider"
            ? t("Transport dashboard")
            : t("Buyer dashboard");

  // Navigate away from any protected route before clearing the session so a
  // role guard does not race the logout and redirect to /login.
  function handleSignOut() {
    setMenuOpen(false);
    navigate("/", { replace: true });
    logout();
  }

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `rounded-lg px-3 py-2 text-sm font-medium transition ${
      isActive ? "bg-forest-100 text-forest-900" : "text-stone-600 hover:bg-forest-50 hover:text-forest-900"
    }`;

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b border-stone-200/70 bg-cream-50/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link to="/" className="flex items-center gap-2.5" onClick={() => setMenuOpen(false)}>
            <LeafLogo />
            <span className="font-display text-xl font-semibold tracking-tight text-forest-950">HarvestAI</span>
          </Link>

          <nav className="hidden items-center gap-1 md:flex" aria-label="Primary">
            {NAV_LINKS.filter((link) => (user ? !link.roles || link.roles.includes(user.role) : Boolean(link.public))).map((link) => (
              <NavLink key={link.to} to={link.to} className={linkClass}>
                {t(link.label)}
              </NavLink>
            ))}
            {user && (
              <NavLink to={dashboardPath} className={linkClass}>
                {dashboardLabel}
              </NavLink>
            )}
            {user && <NavLink to="/elevenlabs" className={linkClass}>{t("ElevenLabs Studio")}</NavLink>}
          </nav>

          {user && <NotificationBell />}

          <div className="hidden items-center gap-2 md:flex">
            <label className="sr-only" htmlFor="language-select">
              {t("Language")}
            </label>
            <select
              id="language-select"
              aria-label={t("Language")}
              className="input !w-auto !px-2.5 !py-2 text-xs"
              value={language}
              onChange={(event) => setLanguage(event.target.value as typeof language)}
            >
              {LANGUAGES.map((option) => (
                <option key={option.code} value={option.code}>
                  {option.label}
                </option>
              ))}
            </select>
            {user ? (
              <>
                <div className="mr-1 text-right">
                  <p className="text-sm font-semibold leading-tight text-forest-950">{user.full_name}</p>
                  <p className="text-[11px] uppercase tracking-wide text-stone-500">{t(user.role_label)}</p>
                </div>
                <button
                  type="button"
                  data-testid="sign-out"
                  className="btn-secondary !px-3 !py-2 text-xs"
                  onClick={handleSignOut}
                >
                  {t("Sign out")}
                </button>
              </>
            ) : (
              <>
                <Link to="/login" className="btn-ghost">
                  {t("Log in")}
                </Link>
                <Link to="/register" className="btn-primary">
                  {t("Get started")}
                </Link>
              </>
            )}
          </div>

          <button
            type="button"
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-stone-300 text-forest-900 md:hidden"
            aria-label={t("Toggle navigation menu")}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              {menuOpen ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
            </svg>
          </button>
        </div>

        {menuOpen && (
          <div className="border-t border-stone-200 bg-cream-50 px-4 py-3 md:hidden">
            <nav className="flex flex-col gap-1" aria-label="Mobile">
              {NAV_LINKS.filter((link) => (user ? !link.roles || link.roles.includes(user.role) : Boolean(link.public))).map((link) => (
                <NavLink key={link.to} to={link.to} className={linkClass} onClick={() => setMenuOpen(false)}>
                  {t(link.label)}
                </NavLink>
              ))}
              {user && (
                <NavLink to={dashboardPath} className={linkClass} onClick={() => setMenuOpen(false)}>
                  {dashboardLabel}
                </NavLink>
              )}
              {user && <NavLink to="/elevenlabs" className={linkClass} onClick={() => setMenuOpen(false)}>{t("ElevenLabs Studio")}</NavLink>}
            </nav>
            <div className="mt-3 flex flex-col gap-2 border-t border-stone-200 pt-3">
              <label className="label" htmlFor="mobile-language-select">
                {t("Language")}
              </label>
              <select
                id="mobile-language-select"
                className="input"
                value={language}
                onChange={(event) => setLanguage(event.target.value as typeof language)}
              >
                {LANGUAGES.map((option) => (
                  <option key={option.code} value={option.code}>
                    {option.label}
                  </option>
                ))}
              </select>
              {user ? (
                <>
                  <p className="text-sm text-stone-600">
                    {t("Signed in as")} <span className="font-semibold text-forest-950">{user.full_name}</span> ({t(user.role_label)})
                  </p>
                  <button
                    type="button"
                    data-testid="sign-out"
                    className="btn-secondary"
                    onClick={handleSignOut}
                  >
                    {t("Sign out")}
                  </button>
                </>
              ) : (
                <>
                  <Link to="/login" className="btn-secondary" onClick={() => setMenuOpen(false)}>
                    {t("Log in")}
                  </Link>
                  <Link to="/register" className="btn-primary" onClick={() => setMenuOpen(false)}>
                    {t("Get started")}
                  </Link>
                </>
              )}
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">
        <Outlet />
      </main>
      {user && <VoiceAgentWidget />}

      <footer className="mt-16 border-t border-stone-200 bg-white/70">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-8 text-sm text-stone-500 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div className="flex items-center gap-2">
            <LeafLogo />
            <div>
              <p className="font-display text-base text-forest-950">HarvestAI</p>
              <p className="text-xs">{t("From farm surplus to profitable sales.")}</p>
            </div>
          </div>
          <p className="max-w-xl text-xs leading-relaxed">
            {DEMO_TOOLS_ENABLED ? (
              <>
                Hackathon MVP. Records marked <span className="font-semibold text-amber-700">Demo data</span> are seeded examples.
                Market prices marked <span className="font-semibold text-amber-700">synthetic</span> are for demonstration only and are
                not live mandi quotes. Order payments use a mock gateway — no real money moves.
              </>
            ) : (
              t("A connected marketplace for growers, buyers and providers.")
            )}
          </p>
        </div>
      </footer>
    </div>
  );
}
