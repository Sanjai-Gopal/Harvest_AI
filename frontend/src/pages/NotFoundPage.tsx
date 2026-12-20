import { Link } from "react-router-dom";
import { useI18n } from "../lib/i18n";

export default function NotFoundPage() {
  const { t } = useI18n();
  return (
    <div className="mx-auto max-w-xl px-4 py-20 text-center sm:px-6">
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-forest-600">404 — {t("page not found")}</p>
      <h1 className="mt-2 text-4xl text-forest-950">{t("This page is not available")}</h1>
      <p className="mt-3 text-sm leading-relaxed text-stone-600">
        {t("The route you opened does not exist. Use the navigation above to return to the marketplace or your dashboard.")}
      </p>
      <div className="mt-7 flex flex-wrap justify-center gap-2">
        <Link to="/" className="btn-primary">
          {t("Go to homepage")}
        </Link>
        <Link to="/marketplace" className="btn-secondary">
          {t("Browse marketplace")}
        </Link>
      </div>
    </div>
  );
}
