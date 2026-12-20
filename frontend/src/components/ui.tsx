import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { statusMeta } from "../lib/format";
import { useI18n } from "../lib/i18n";

export function Spinner({ label = "Loading…" }: { label?: string }) {
  const { t } = useI18n();
  return (
    <div className="flex items-center justify-center gap-3 py-14 text-sm text-stone-500" role="status">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-forest-200 border-t-forest-700" aria-hidden />
      {t(label)}
    </div>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useI18n();
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
      <span>{t(message)}</span>
      {onRetry && (
        <button type="button" className="btn-secondary !px-3 !py-1.5 text-xs" onClick={onRetry}>
          {t("Try again")}
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-stone-300 bg-white/60 px-6 py-12 text-center">
      <p className="font-display text-lg text-forest-900">{title}</p>
      {hint && <p className="mt-1 max-w-md text-sm text-stone-500">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const { t } = useI18n();
  const meta = statusMeta(status);
  return <span className={`chip ${meta.className}`}>{t(meta.label)}</span>;
}

export function DemoTag(_props: { label?: string }) {
  return null;
}

export function GradeBadge({ grade }: { grade: string }) {
  const { t } = useI18n();
  const tone =
    grade === "A"
      ? "bg-forest-100 text-forest-800"
      : grade === "B"
        ? "bg-amber-100 text-amber-800"
        : "bg-stone-200 text-stone-700";
  return <span className={`chip ${tone}`}>{t("Grade")} {grade}</span>;
}

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow && <p className="mb-1 text-xs font-bold uppercase tracking-[0.18em] text-forest-600">{eyebrow}</p>}
        <h1 className="text-3xl text-forest-950 sm:text-4xl">{title}</h1>
        {subtitle && <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-600">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function StatCard({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="card px-5 py-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">{label}</p>
      <p className="mt-1 font-display text-2xl text-forest-950">{value}</p>
      {hint && <p className="mt-1 text-xs text-stone-500">{hint}</p>}
    </div>
  );
}

export function AadhaarGateBanner() {
  return (
    <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-4 text-amber-950 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="text-sm font-semibold">Aadhaar verification required to buy, sell, or organize</p>
        <p className="mt-0.5 text-xs text-amber-800">
          One Aadhaar is linked to one account to prevent duplicate profiles. Your raw 12-digit number is never stored.
        </p>
      </div>
      <Link to="/verify-profile" className="btn-primary shrink-0 !py-2 text-xs">
        Verify Aadhaar
      </Link>
    </div>
  );
}
