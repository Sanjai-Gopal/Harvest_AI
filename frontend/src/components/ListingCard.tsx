import { Link } from "react-router-dom";
import { photoForCrop } from "../lib/cropPhotos";
import { formatDate, inr, num, relativeDays } from "../lib/format";
import { useI18n } from "../lib/i18n";
import type { Listing } from "../types";
import { DemoTag, GradeBadge, StatusBadge } from "./ui";

function CropArt({ name }: { name: string }) {
  return (
    <img
      src={photoForCrop(name)}
      alt={name}
      loading="lazy"
      className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]"
    />
  );
}

export default function ListingCard({ listing }: { listing: Listing }) {
  const { language, t } = useI18n();
  const localName =
    language === "ta"
      ? listing.crop?.local_names?.ta || ""
      : language === "hi"
        ? listing.crop?.local_names?.hi || ""
        : listing.crop?.local_names?.ta || listing.crop?.local_names?.hi || "";
  return (
    <article className="card group flex flex-col overflow-hidden transition hover:-translate-y-0.5 hover:shadow-[0_2px_4px_rgba(27,52,35,0.05),0_18px_40px_-18px_rgba(27,52,35,0.28)]">
      <Link to={`/marketplace/${listing.id}`} className="relative block h-44 overflow-hidden bg-forest-100">
        {listing.primary_image_url ? (
          <img
            src={listing.primary_image_url}
            alt={listing.title}
            loading="lazy"
            className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]"
            onError={(e) => {
              const img = e.currentTarget;
              img.style.display = "none";
            }}
          />
        ) : (
          <CropArt name={listing.crop?.name ?? listing.title} />
        )}
        <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
          <GradeBadge grade={listing.quality_grade} />
          {listing.is_organic === "yes" && <span className="chip bg-white/90 text-forest-800">{t("Organic")}</span>}
          {listing.is_surplus && <span className="chip bg-amber-400 text-forest-950">{t("Surplus · rescue")}</span>}
        </div>
        <div className="absolute right-3 top-3">
          {listing.is_demo && <DemoTag />}
        </div>
      </Link>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div>
          <div className="flex items-start justify-between gap-3">
            <Link to={`/marketplace/${listing.id}`} className="font-display text-lg leading-snug text-forest-950 hover:text-forest-700">
              {listing.title}
            </Link>
          </div>
          <p className="mt-0.5 text-sm text-stone-500">
            {listing.crop?.name ? t(listing.crop.name) : ""}
            {localName ? ` · ${localName}` : ""} · {listing.crop?.category ? t(listing.crop.category) : ""}
          </p>
        </div>

        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="font-display text-2xl text-forest-900">
              {inr(listing.expected_price)}
              <span className="font-sans text-sm font-medium text-stone-500">/{t(listing.unit)}</span>
            </p>
            <p className="text-xs text-stone-500">
              {num(listing.quantity_remaining)} {t(listing.unit)} {t("available")} · {t("min")} {num(listing.min_order_quantity)} {t(listing.unit)}
            </p>
          </div>
          <StatusBadge status={listing.availability_status} />
        </div>

        <div className="mt-auto flex items-center justify-between gap-2 border-t border-stone-100 pt-3 text-xs text-stone-500">
          <span className="inline-flex items-center gap-1">
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <path d="M12 21s7-5.1 7-11a7 7 0 1 0-14 0c0 5.9 7 11 7 11Z" />
              <circle cx="12" cy="10" r="2.5" />
            </svg>
            {listing.village ? `${listing.village}, ` : ""}
            {listing.district || listing.state || t("Location not stated")}
          </span>
          {listing.harvest_date && (
            <span title={`${t("Harvested")} ${formatDate(listing.harvest_date)}`}>{t("Harvested")} {relativeDays(listing.harvest_date)}</span>
          )}
        </div>
      </div>
    </article>
  );
}
