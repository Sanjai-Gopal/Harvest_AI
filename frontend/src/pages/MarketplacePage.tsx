import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { MapPin } from "lucide-react";
import ListingCard from "../components/ListingCard";
import { EmptyState, ErrorBanner, Spinner } from "../components/ui";
import { api, errorMessage, qs } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { detectCurrentLocation, loadSavedLocation, saveLocation } from "../lib/location";
import type { Crop, Listing, Paginated } from "../types";

export default function MarketplacePage() {
  const { t } = useI18n();
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  const [cropId, setCropId] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [district, setDistrict] = useState(() => loadSavedLocation()?.district ?? "");
  const [locBusy, setLocBusy] = useState(false);
  const [locError, setLocError] = useState("");
  const [surplusOnly, setSurplusOnly] = useState(false);
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);

  const [crops, setCrops] = useState<Crop[]>([]);
  const [data, setData] = useState<Paginated<Listing> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    api<Crop[]>("/catalog/crops")
      .then(setCrops)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQ(qInput.trim());
      setPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [qInput]);

  const isSearchingWithoutLocation = Boolean((q || cropId || maxPrice || surplusOnly) && !district.trim());

  useEffect(() => {
    if (isSearchingWithoutLocation) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    api<Paginated<Listing>>(
      `/listings${qs({
        q,
        crop_id: cropId || undefined,
        max_price: maxPrice || undefined,
        district,
        surplus: surplusOnly ? "true" : undefined,
        sort,
        page,
        page_size: 12,
        status: "available",
      })}`,
    )
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [q, cropId, maxPrice, district, surplusOnly, sort, page, reloadKey, isSearchingWithoutLocation]);

  const activeFilters = useMemo(
    () => [q, cropId, maxPrice, district, surplusOnly ? "surplus" : ""].filter(Boolean).length,
    [q, cropId, maxPrice, district, surplusOnly],
  );

  function clearFilters() {
    setQInput("");
    setQ("");
    setCropId("");
    setMaxPrice("");
    setDistrict("");
    setSurplusOnly(false);
    setSort("newest");
    setPage(1);
  }

  function changePage(next: number) {
    setPage(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-forest-600">{t("Marketplace")}</p>
          <h1 className="mt-1 text-3xl text-forest-950 sm:text-4xl">{t("Fresh produce, ready to move")}</h1>
          <p className="mt-2 max-w-2xl text-sm text-stone-600">
            {t("Browse available lots from farmers. Filter by crop, price, location or surplus status, then send a purchase request.")}
          </p>
        </div>
        <Link to="/surplus" className="btn-amber w-fit">
          {t("View urgent surplus board →")}
        </Link>
      </div>

      {/* Filters */}
      <div className="card mt-8 p-4 sm:p-5">
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <label className="label" htmlFor="f-q">
              {t("Search")}
            </label>
            <input
              id="f-q"
              className="input"
              placeholder={t("Crop, title, village or district…")}
              value={qInput}
              onChange={(e) => setQInput(e.target.value)}
            />
          </div>
          <div className="lg:col-span-2">
            <label className="label" htmlFor="f-crop">
              {t("Crop")}
            </label>
            <select
              id="f-crop"
              className="input"
              value={cropId}
              onChange={(e) => {
                setCropId(e.target.value);
                setPage(1);
              }}
            >
              <option value="">{t("All crops")}</option>
              {crops.map((c) => (
                <option key={c.id} value={c.id}>
                  {t(c.name)}
                </option>
              ))}
            </select>
          </div>
          <div className="lg:col-span-2">
            <label className="label" htmlFor="f-price">
              {t("Max price (₹/unit)")}
            </label>
            <input
              id="f-price"
              type="number"
              min={0}
              className="input"
              placeholder={t("Any")}
              value={maxPrice}
              onChange={(e) => {
                setMaxPrice(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="lg:col-span-2">
            <div className="flex items-center justify-between gap-1">
              <label className="label !mb-0" htmlFor="f-district">
                {t("Location (District)")} *
              </label>
              <button
                type="button"
                disabled={locBusy}
                onClick={async () => {
                  setLocBusy(true);
                  setLocError("");
                  try {
                    const loc = await detectCurrentLocation();
                    const resolved = loc.district || loc.village || loc.state;
                    if (resolved) {
                      setDistrict(resolved);
                      setPage(1);
                    }
                  } catch (err) {
                    setLocError(errorMessage(err));
                  } finally {
                    setLocBusy(false);
                  }
                }}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-forest-700 hover:underline disabled:opacity-50"
              >
                <MapPin className="h-3 w-3" />
                {locBusy ? t("Detecting…") : t("Detect GPS")}
              </button>
            </div>
            <input
              id="f-district"
              className={`input mt-1.5 ${isSearchingWithoutLocation ? "!border-amber-500 ring-2 ring-amber-200" : ""}`}
              placeholder={t("e.g. Thanjavur")}
              value={district}
              onChange={(e) => {
                const val = e.target.value;
                setDistrict(val);
                saveLocation({ ...loadSavedLocation(), district: val.trim() });
                setPage(1);
              }}
            />
          </div>
          <div className="lg:col-span-2">
            <label className="label" htmlFor="f-sort">
              {t("Sort by")}
            </label>
            <select
              id="f-sort"
              className="input"
              value={sort}
              onChange={(e) => {
                setSort(e.target.value);
                setPage(1);
              }}
            >
              <option value="newest">{t("Newest first")}</option>
              <option value="price_asc">{t("Price: low to high")}</option>
              <option value="price_desc">{t("Price: high to low")}</option>
              <option value="quantity">{t("Largest quantity")}</option>
            </select>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-3">
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-stone-700">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-stone-300 accent-forest-700"
              checked={surplusOnly}
              onChange={(e) => {
                setSurplusOnly(e.target.checked);
                setPage(1);
              }}
            />
            {t("Surplus lots only")}
          </label>
          <div className="flex items-center gap-3">
            {activeFilters > 0 && (
              <button type="button" className="text-xs font-semibold text-forest-700 underline decoration-forest-300 underline-offset-4" onClick={clearFilters}>
                {t("Clear filters")} ({activeFilters})
              </button>
            )}
            {data && !loading && (
              <span className="text-sm text-stone-500" aria-live="polite">
                {data.total} {t(data.total === 1 ? "lot found" : "lots found")}
              </span>
            )}
          </div>
        </div>
        {locError && (
          <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {locError}
          </p>
        )}
        {isSearchingWithoutLocation && (
          <div role="status" className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            <span>{t("Location is compulsory when searching or filtering produce. Enter your district above or click Detect GPS.")}</span>
            <button
              type="button"
              disabled={locBusy}
              onClick={async () => {
                setLocBusy(true);
                setLocError("");
                try {
                  const loc = await detectCurrentLocation();
                  const resolved = loc.district || loc.village || loc.state;
                  if (resolved) {
                    setDistrict(resolved);
                    setPage(1);
                  }
                } catch (err) {
                  setLocError(errorMessage(err));
                } finally {
                  setLocBusy(false);
                }
              }}
              className="btn-secondary !px-2.5 !py-1 text-xs"
            >
              <MapPin className="h-3.5 w-3.5 text-forest-700" />
              {locBusy ? t("Detecting…") : t("Detect GPS")}
            </button>
          </div>
        )}
      </div>

      {/* Results */}
      <div className="mt-8">
        {loading && <Spinner label="Loading produce lots…" />}
        {!loading && error && <ErrorBanner message={error} onRetry={() => setReloadKey((k) => k + 1)} />}
        {!loading && !error && !isSearchingWithoutLocation && data && data.items.length === 0 && (
          <EmptyState
            title={t("No lots match these filters")}
            hint={t("Try widening the search: clear filters, raise the maximum price, or search another district.")}
            action={
              activeFilters > 0 ? (
                <button type="button" className="btn-secondary" onClick={clearFilters}>
                  {t("Clear all filters")}
                </button>
              ) : undefined
            }
          />
        )}
        {!loading && !error && data && data.items.length > 0 && (
          <>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {data.items.map((listing) => (
                <ListingCard key={listing.id} listing={listing} />
              ))}
            </div>
            {data.pages > 1 && (
              <nav className="mt-10 flex items-center justify-center gap-2" aria-label="Pagination">
                <button type="button" className="btn-secondary !px-3 !py-1.5 text-xs" disabled={page <= 1} onClick={() => changePage(page - 1)}>
                  ← Previous
                </button>
                <span className="px-2 text-sm text-stone-600">
                  Page {data.page} of {data.pages}
                </span>
                <button type="button" className="btn-secondary !px-3 !py-1.5 text-xs" disabled={page >= data.pages} onClick={() => changePage(page + 1)}>
                  Next →
                </button>
              </nav>
            )}
          </>
        )}
      </div>
    </div>
  );
}
