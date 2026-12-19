import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { homeForRole, useAuth } from "../context/AuthContext";
import { LANGUAGES, useI18n } from "../lib/i18n";
import { DEMO_TOOLS_ENABLED } from "../lib/runtime";
import NotificationBell from "./NotificationBell";
import VoiceAgentWidget from "./VoiceAgentWidget";

function BrandLogo() {
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-forest-950 shadow-xs">
        <svg viewBox="0 0 32 32" className="h-6 w-6" fill="none" aria-hidden="true">
          <path d="M8.5 9v14M23.5 9v14M8.5 16h15" stroke="#fbf9f4" strokeWidth="2.6" strokeLinecap="round" />
          <path d="M7.5 24.5c4.8 3.2 12.2 3.2 17-0.5" stroke="#f59e0b" strokeWidth="2.3" strokeLinecap="round" />
          <path d="M21.8 22.8l3.2 0.8-0.8 3.1" stroke="#f59e0b" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <span className="relative inline-flex flex-col leading-none">
        <span className="font-display text-[19px] font-extrabold tracking-[-0.03em] text-forest-950">
          Harvest<span className="text-forest-600">AI</span>
        </span>
        <svg viewBox="0 0 96 10" className="mt-0.5 h-2 w-full overflow-visible" fill="none" aria-hidden="true">
          <path d="M3 2.5c26 7 60 7 86-0.5" stroke="#d97706" strokeWidth="2.1" strokeLinecap="round" />
          <path d="M84.5 0.6l5.2 1.2-1.8 4.8" stroke="#d97706" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    </span>
  );
}

const PRIMARY_LINKS: Array<{ to: string; label: string; roles?: string[]; public?: boolean }> = [
  { to: "/marketplace", label: "Marketplace", roles: ["buyer", "wholesaler", "retailer", "processor", "admin"], public: true },
  { to: "/farmer/listings/new", label: "Add Listing", roles: ["farmer", "fpo_admin"] },
  { to: "/surplus", label: "Surplus board", roles: ["farmer", "fpo_admin", "buyer", "wholesaler", "retailer", "processor", "admin"], public: true },
  { to: "/storage", label: "Storage", roles: ["farmer", "fpo_admin", "buyer", "wholesaler", "retailer", "processor", "storage_provider", "admin"], public: true },
  { to: "/transport", label: "Transport", roles: ["farmer", "fpo_admin", "buyer", "wholesaler", "retailer", "processor", "transport_provider", "admin"], public: true },
];

const AI_TOOL_LINKS: Array<{ to: string; label: string; roles?: string[]; public?: boolean; authOnly?: boolean }> = [
  { to: "/intelligence", label: "Price intelligence", roles: ["farmer", "fpo_admin", "buyer", "wholesaler", "retailer", "processor", "admin"], public: true },
  { to: "/ai/crop-recommendation", label: "Crop & Weather", roles: ["farmer", "fpo_admin"] },
  { to: "/ai/profit-calculator", label: "Profit Calc", roles: ["farmer", "fpo_admin"] },
  { to: "/ai/crop-health", label: "Spoilage Guard", roles: ["farmer", "fpo_admin", "storage_provider"] },
  { to: "/ai/npk-advisor", label: "NPK & Schemes / MSP", roles: ["farmer", "fpo_admin"] },
];

export default function Layout() {
  const { user, logout } = useAuth();
  const { language, setLanguage, t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setToolsOpen(false);
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (toolsRef.current && !toolsRef.current.contains(e.target as Node)) {
        setToolsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const visiblePrimaryLinks = PRIMARY_LINKS.filter((link) =>
    user ? !link.roles || link.roles.includes(user.role) : Boolean(link.public),
  );
  const visibleToolLinks = AI_TOOL_LINKS.filter((link) =>
    user ? (!link.roles || link.roles.includes(user.role)) : Boolean(link.public) && !link.authOnly,
  );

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
    `whitespace-nowrap shrink-0 rounded-lg px-2.5 py-1.5 text-[13px] font-medium transition ${
      isActive ? "bg-forest-100 text-forest-900" : "text-stone-600 hover:bg-forest-50 hover:text-forest-900"
    }`;

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b border-stone-200/70 bg-cream-50/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6">
          <Link to="/" className="flex shrink-0 items-center" onClick={() => setMenuOpen(false)}>
            <BrandLogo />
          </Link>

          <nav className="hidden min-w-0 items-center gap-0.5 lg:flex" aria-label="Primary">
            {user && (
              <NavLink to={dashboardPath} className={linkClass}>
                {dashboardLabel}
              </NavLink>
            )}
            {visiblePrimaryLinks.map((link) => (
              <NavLink key={link.to} to={link.to} className={linkClass}>
                {t(link.label)}
              </NavLink>
            ))}
            {visibleToolLinks.length > 0 && (
              <div className="relative" ref={toolsRef}>
                <button
                  type="button"
                  aria-expanded={toolsOpen}
                  aria-haspopup="menu"
                  onClick={() => setToolsOpen((v) => !v)}
                  className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[13px] font-medium transition ${
                    toolsOpen ? "bg-forest-100 text-forest-900" : "text-stone-600 hover:bg-forest-50 hover:text-forest-900"
                  }`}
                >
                  {t("AI & Tools")}
                  <svg viewBox="0 0 20 20" className={`h-4 w-4 transition ${toolsOpen ? "rotate-180" : ""}`} fill="currentColor" aria-hidden>
                    <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
                  </svg>
                </button>
                {toolsOpen && (
                  <div
                    role="menu"
                    className="absolute left-0 top-full z-50 mt-1.5 w-56 rounded-2xl border border-stone-200/90 bg-white p-1.5 shadow-lg"
                  >
                    {visibleToolLinks.map((tool) => (
                      <NavLink
                        key={tool.to}
                        to={tool.to}
                        role="menuitem"
                        className={({ isActive }) =>
                          `block rounded-xl px-3 py-2 text-sm font-medium transition ${
                            isActive ? "bg-forest-100 text-forest-900" : "text-stone-700 hover:bg-forest-50 hover:text-forest-900"
                          }`
                        }
                      >
                        {t(tool.label)}
                      </NavLink>
                    ))}
                  </div>
                )}
              </div>
            )}
          </nav>

          <div className="hidden shrink-0 items-center gap-2.5 lg:flex">
            {user && <NotificationBell />}
            <label className="sr-only" htmlFor="language-select">
              {t("Language")}
            </label>
            <select
              id="language-select"
              aria-label={t("Language")}
              className="h-9 rounded-full border border-stone-200 bg-white px-3 text-xs font-medium text-forest-950 shadow-xs transition hover:border-forest-300 focus:border-forest-600 focus:outline-none"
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
                <span className="h-5 w-px bg-stone-200" aria-hidden />
                <div className="max-w-[136px] text-right leading-tight">
                  <p className="truncate text-[13px] font-semibold text-forest-950" data-no-translate="true">{user.full_name}</p>
                  <p className="truncate text-[10px] font-medium uppercase tracking-wider text-stone-500">{t(user.role_label)}</p>
                </div>
                <button
                  type="button"
                  data-testid="sign-out"
                  className="inline-flex h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-full border border-stone-200 bg-white px-3.5 text-xs font-semibold text-forest-950 shadow-xs transition hover:border-forest-300 hover:bg-forest-50"
                  onClick={handleSignOut}
                >
                  {t("Sign out")}
                </button>
              </>
            ) : (
              <>
                <Link to="/login" className="btn-ghost whitespace-nowrap">
                  {t("Log in")}
                </Link>
                <Link to="/register" className="btn-primary whitespace-nowrap">
                  {t("Get started")}
                </Link>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 lg:hidden">
            {user && <NotificationBell />}
            <button
              type="button"
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-stone-300 text-forest-900"
              aria-label={t("Toggle navigation menu")}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                {menuOpen ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
              </svg>
            </button>
          </div>
        </div>

        {menuOpen && (
          <div className="border-t border-stone-200 bg-cream-50 px-4 py-3 lg:hidden">
            <nav className="flex flex-col gap-1" aria-label="Mobile">
              {user && (
                <NavLink to={dashboardPath} className={linkClass} onClick={() => setMenuOpen(false)}>
                  {dashboardLabel}
                </NavLink>
              )}
              {visiblePrimaryLinks.map((link) => (
                <NavLink key={link.to} to={link.to} className={linkClass} onClick={() => setMenuOpen(false)}>
                  {t(link.label)}
                </NavLink>
              ))}
              {visibleToolLinks.map((tool) => (
                <NavLink key={tool.to} to={tool.to} className={linkClass} onClick={() => setMenuOpen(false)}>
                  {t(tool.label)}
                </NavLink>
              ))}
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
                    {t("Signed in as")} <span className="font-semibold text-forest-950" data-no-translate="true">{user.full_name}</span> ({t(user.role_label)})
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

      <main className={`flex-1 ${user ? "pb-20" : ""}`}>
        <Outlet />
      </main>
      {user && <VoiceAgentWidget />}

      <footer className="mt-16 border-t border-stone-200 bg-white/70">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-8 text-sm text-stone-500 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <BrandLogo />
            <p className="hidden text-xs text-stone-500 sm:block">· {t("From farm surplus to profitable sales.")}</p>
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
