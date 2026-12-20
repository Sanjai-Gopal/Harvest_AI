import { useRef, type ReactNode } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useI18n } from "../lib/i18n";
import { Spinner } from "./ui";

export default function Protected({ roles, children }: { roles?: string[]; children: ReactNode }) {
  const { user, loading } = useAuth();
  const { t } = useI18n();
  const location = useLocation();
  // Tracks whether this guard rendered while a session was active, so an
  // explicit sign-out returns to the public home page instead of racing the
  // guard's redirect to /login.
  const hadUser = useRef(false);
  if (user) hadUser.current = true;

  if (loading) return <Spinner label="Checking your session…" />;
  if (!user) {
    return hadUser.current ? (
      <Navigate to="/" replace />
    ) : (
      <Navigate to="/login" replace state={{ from: location.pathname }} />
    );
  }

  if (roles && !roles.includes(user.role)) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-forest-600">{t("Access restricted")}</p>
        <h1 className="mt-2 text-3xl text-forest-950">{t("This page is not available for your role")}</h1>
        <p className="mt-3 text-sm text-stone-600">
          {t("You are signed in as")} <span className="font-semibold">{user.full_name}</span> ({t(user.role_label)}). {t("This workspace is limited to")} {roles.map((r) => t(r)).join(", ")}.
        </p>
        <Link to="/marketplace" className="btn-primary mt-6">
          {t("Browse the marketplace")}
        </Link>
      </div>
    );
  }
  return <>{children}</>;
}
