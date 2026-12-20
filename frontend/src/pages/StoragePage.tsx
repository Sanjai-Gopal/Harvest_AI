import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import MapView from "../components/MapView";
import { DemoTag, EmptyState, ErrorBanner, PageHeader, Spinner, StatusBadge } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import { errorMessage } from "../lib/api";
import { formatDate, formatDateTime, inr, num } from "../lib/format";
import { useI18n } from "../lib/i18n";
import {
  createStorageBooking,
  listLogisticsCrops,
  listStorageBookings,
  listStorageFacilities,
  quoteStorage,
  updateStorageBookingStatus,
  type LogisticsCrop,
  type StorageBooking,
  type StorageFacility,
  type StorageFacilityType,
  type StorageQuote,
  type StorageQuotePayload,
} from "../lib/logistics";
import type { Paginated } from "../types";

function dateOffset(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function facilityTypeLabel(type: string): string {
  return type.replace(/_/g, " ");
}

function FacilityCard({ facility, selected, onSelect }: { facility: StorageFacility; selected: boolean; onSelect: () => void }) {
  const { t } = useI18n();
  return (
    <article data-testid="storage-facility-card" className={`card flex h-full flex-col p-5 ${selected ? "ring-2 ring-forest-500" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">{t(facilityTypeLabel(facility.facility_type))}</p>
          <h3 className="mt-1 text-xl text-forest-950">{facility.name}</h3>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {facility.is_verified && <span className="chip bg-forest-100 text-forest-800">{t("Verified")}</span>}
          {facility.is_demo && <DemoTag />}
        </div>
      </div>
      <p className="mt-2 text-sm text-stone-600">{[facility.address, facility.district, facility.state].filter(Boolean).join(", ") || t("Location not provided")}</p>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
        <div className="rounded-xl bg-cream-50 p-3">
          <dt className="text-xs text-stone-500">{t("Available capacity")}</dt>
          <dd className="mt-0.5 font-semibold text-forest-950">{num(facility.available_capacity_tonnes, 2)} {t("tonnes")}</dd>
        </div>
        <div className="rounded-xl bg-cream-50 p-3">
          <dt className="text-xs text-stone-500">{t("Listed price")}</dt>
          <dd className="mt-0.5 font-semibold text-forest-950">{inr(facility.price_per_tonne_month, 2)}/{t("tonne-month")}</dd>
        </div>
      </dl>
      <p className="mt-3 text-xs text-stone-500">
        {facility.suitable_crops.length > 0 ? `${t("Suitable for:")} ${facility.suitable_crops.map((c) => t(c)).join(", ")}` : t("Crop compatibility is checked when you request a quote.")}
      </p>
      <button
        type="button"
        data-testid={`select-facility-${facility.id}`}
        className="btn-secondary mt-4 w-full"
        aria-pressed={selected}
        onClick={onSelect}
      >
        {selected ? t("Selected — view details") : t("View details & check availability")}
      </button>
    </article>
  );
}

function StorageBookingCard({
  booking,
  busy,
  note,
  onNote,
  onCancel,
}: {
  booking: StorageBooking;
  busy: boolean;
  note: string;
  onNote: (value: string) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const canCancel = ["requested", "confirmed", "checked_in"].includes(booking.status);
  return (
    <article data-testid="my-storage-booking" className="card p-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-semibold text-forest-950">{t("Booking")} #{booking.id} · {t(booking.crop)}</h3>
            <StatusBadge status={booking.status} />
            {booking.is_demo && <DemoTag />}
          </div>
          <p className="mt-1 text-sm text-stone-600">
            {booking.facility?.name ?? `${t("Facility")} #${booking.facility_id}`} · {[booking.facility?.district, booking.facility?.state].filter(Boolean).join(", ")}
          </p>
          <p className="mt-2 text-sm text-stone-700">
            {num(booking.quantity_tonnes, 2)} {t("tonnes")} · {formatDate(booking.start_date)} – {formatDate(booking.end_date)} · {booking.duration_days} {t("days")}
          </p>
          <p className="mt-1 text-sm font-semibold text-forest-950">{t("Estimated storage cost:")} {inr(booking.total_cost, 2)}</p>
          {booking.notes && <p className="mt-2 whitespace-pre-line rounded-xl bg-cream-50 px-3 py-2 text-xs text-stone-600">{booking.notes}</p>}
          <p className="mt-2 text-xs text-stone-400">{t("Requested")} {formatDateTime(booking.created_at)} · {t("Updated")} {formatDateTime(booking.updated_at)}</p>
        </div>
        {canCancel && (
          <div className="w-full shrink-0 sm:w-64">
            <label className="label" htmlFor={`storage-cancel-note-${booking.id}`}>{t("Cancellation note (optional)")}</label>
            <input
              id={`storage-cancel-note-${booking.id}`}
              className="input"
              placeholder={t("Reason for cancellation")}
              value={note}
              onChange={(event) => onNote(event.target.value)}
            />
            <button
              type="button"
              data-testid={`storage-action-${booking.id}-cancel`}
              className="btn-danger mt-2 w-full !py-2 text-xs"
              disabled={busy}
              onClick={onCancel}
            >
              {busy ? t("Cancelling…") : t("Cancel booking")}
            </button>
          </div>
        )}
      </div>
    </article>
  );
}

export default function StoragePage() {
  const { user } = useAuth();
  const { t } = useI18n();
  const canBook = user?.role === "farmer" || user?.role === "fpo_admin";
  const today = useMemo(() => dateOffset(0), []);

  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  const [cropFilter, setCropFilter] = useState("");
  const [district, setDistrict] = useState("");
  const [stateName, setStateName] = useState("");
  const [typeFilter, setTypeFilter] = useState<StorageFacilityType | "">("");
  const [minCapacity, setMinCapacity] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [sort, setSort] = useState<"price_asc" | "price_desc" | "capacity">("capacity");
  const [page, setPage] = useState(1);
  const [facilities, setFacilities] = useState<Paginated<StorageFacility> | null>(null);
  const [facilitiesLoading, setFacilitiesLoading] = useState(true);
  const [facilitiesError, setFacilitiesError] = useState("");
  const [facilitiesReload, setFacilitiesReload] = useState(0);

  const [crops, setCrops] = useState<LogisticsCrop[]>([]);
  const [cropsLoading, setCropsLoading] = useState(true);
  const [cropsError, setCropsError] = useState("");
  const [cropsReload, setCropsReload] = useState(0);

  const [selected, setSelected] = useState<StorageFacility | null>(null);
  const [cropId, setCropId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(() => dateOffset(30));
  const [notes, setNotes] = useState("");
  const [quote, setQuote] = useState<StorageQuote | null>(null);
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [bookingBusy, setBookingBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");

  const [bookings, setBookings] = useState<Paginated<StorageBooking> | null>(null);
  const [bookingPage, setBookingPage] = useState(1);
  const [bookingsLoading, setBookingsLoading] = useState(false);
  const [bookingsError, setBookingsError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busyBookingId, setBusyBookingId] = useState<number | null>(null);
  const [actionNotes, setActionNotes] = useState<Record<number, string>>({});
  const [showMap, setShowMap] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQ(qInput.trim());
      setPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [qInput]);

  useEffect(() => {
    let cancelled = false;
    setCropsLoading(true);
    setCropsError("");
    listLogisticsCrops()
      .then((items) => {
        if (!cancelled) setCrops(items);
      })
      .catch((err) => {
        if (!cancelled) setCropsError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setCropsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cropsReload]);

  useEffect(() => {
    let cancelled = false;
    setFacilitiesLoading(true);
    setFacilitiesError("");
    listStorageFacilities({
      q,
      crop_id: cropFilter ? Number(cropFilter) : "",
      district,
      state: stateName,
      facility_type: typeFilter,
      min_available_tonnes: minCapacity ? Number(minCapacity) : "",
      max_price: maxPrice ? Number(maxPrice) : "",
      sort,
      page,
      page_size: 9,
    })
      .then((result) => {
        if (!cancelled) setFacilities(result);
      })
      .catch((err) => {
        if (!cancelled) setFacilitiesError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setFacilitiesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [q, cropFilter, district, stateName, typeFilter, minCapacity, maxPrice, sort, page, facilitiesReload]);

  const loadBookings = useCallback(async () => {
    if (!canBook) return;
    setBookingsLoading(true);
    setBookingsError("");
    try {
      setBookings(await listStorageBookings({ page: bookingPage, page_size: 8 }));
    } catch (err) {
      setBookingsError(errorMessage(err));
    } finally {
      setBookingsLoading(false);
    }
  }, [canBook, bookingPage]);

  useEffect(() => {
    if (canBook) void loadBookings();
    else {
      setBookings(null);
      setBookingsError("");
    }
  }, [canBook, loadBookings]);

  useEffect(() => {
    setQuote(null);
    setFormError("");
  }, [selected?.id, cropId, quantity, startDate, endDate]);

  const activeFilters = [q, cropFilter, district, stateName, typeFilter, minCapacity, maxPrice].filter(Boolean).length;

  function clearFilters() {
    setQInput("");
    setQ("");
    setCropFilter("");
    setDistrict("");
    setStateName("");
    setTypeFilter("");
    setMinCapacity("");
    setMaxPrice("");
    setSort("capacity");
    setPage(1);
  }

  function selectFacility(facility: StorageFacility) {
    setSelected(facility);
    setNotice("");
    setActionError("");
    window.setTimeout(() => document.getElementById("storage-detail")?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
  }

  function validatedPayload(): StorageQuotePayload | null {
    if (!selected) {
      setFormError("Select a storage facility first.");
      return null;
    }
    const quantityTonnes = Number(quantity);
    if (!cropId) {
      setFormError("Select the crop you want to store.");
      return null;
    }
    if (!Number.isFinite(quantityTonnes) || quantityTonnes <= 0) {
      setFormError("Storage quantity must be greater than 0 tonnes.");
      return null;
    }
    if (!startDate || !endDate) {
      setFormError("Choose both storage start and end dates.");
      return null;
    }
    if (startDate < today) {
      setFormError("Storage start date cannot be in the past.");
      return null;
    }
    if (endDate <= startDate) {
      setFormError("Storage end date must be after the start date.");
      return null;
    }
    return { facility_id: selected.id, crop_id: Number(cropId), quantity_tonnes: quantityTonnes, start_date: startDate, end_date: endDate };
  }

  async function requestQuote(event: FormEvent) {
    event.preventDefault();
    setFormError("");
    setNotice("");
    const payload = validatedPayload();
    if (!payload) return;
    setQuoteBusy(true);
    try {
      setQuote(await quoteStorage(payload));
    } catch (err) {
      setQuote(null);
      setFormError(errorMessage(err));
    } finally {
      setQuoteBusy(false);
    }
  }

  async function submitBooking(event: FormEvent) {
    event.preventDefault();
    setFormError("");
    setNotice("");
    const payload = validatedPayload();
    if (!payload || !quote) {
      setFormError("Request a current quote before submitting this booking.");
      return;
    }
    if (!quote.can_book) {
      setFormError("This quote is not bookable. Resolve the compatibility, capacity or date issue shown above.");
      return;
    }
    setBookingBusy(true);
    try {
      const booking = await createStorageBooking({ ...payload, notes: notes.trim() });
      setNotice(`Storage booking #${booking.id} was requested. The provider must confirm it before capacity is held.`);
      setQuote(null);
      setNotes("");
      setBookingPage(1);
      await loadBookings();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setBookingBusy(false);
    }
  }

  async function cancelBooking(booking: StorageBooking) {
    if (!window.confirm(`Cancel storage booking #${booking.id}? This cannot be undone.`)) return;
    setBusyBookingId(booking.id);
    setActionError("");
    setNotice("");
    try {
      await updateStorageBookingStatus(booking.id, "cancel", (actionNotes[booking.id] ?? "").trim());
      setNotice(`Storage booking #${booking.id} was cancelled.`);
      await loadBookings();
      setFacilitiesReload((value) => value + 1);
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusyBookingId(null);
    }
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader
        eyebrow={t("Storage network")}
        title={t("Find space before quality deteriorates")}
        subtitle={t("Discover provider-listed facilities, check crop and capacity compatibility, and request a database-backed storage booking. Prices are provider-configured estimates, not settled payments.")}
        actions={user?.role === "storage_provider" ? <Link to="/storage/provider" className="btn-primary">{t("Provider dashboard")}</Link> : undefined}
      />

      {!canBook && (
        <div className="mb-6 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
          {!user ? (
            <>Facility discovery is public. <Link to="/login" className="font-semibold underline underline-offset-2">Sign in as a farmer or FPO administrator</Link> to request storage.</>
          ) : (
            <>You can browse facilities with this {user.role_label || user.role} account. Storage booking requests are available to farmer and FPO administrator accounts.</>
          )}
        </div>
      )}

      <section aria-label={t("Storage facility filters")} className="card p-4 sm:p-5">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <label className="label" htmlFor="storage-search">{t("Search facilities")}</label>
            <input id="storage-search" className="input" placeholder={t("Facility, address or district…")} value={qInput} onChange={(event) => setQInput(event.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="storage-crop-filter">{t("Suitable crop")}</label>
            <select id="storage-crop-filter" className="input" value={cropFilter} disabled={cropsLoading || Boolean(cropsError)} onChange={(event) => { setCropFilter(event.target.value); setPage(1); }}>
              <option value="">{t("All crops")}</option>
              {crops.map((crop) => <option key={crop.id} value={crop.id}>{t(crop.name)}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="storage-type-filter">{t("Facility type")}</label>
            <select id="storage-type-filter" className="input" value={typeFilter} onChange={(event) => { setTypeFilter(event.target.value as StorageFacilityType | ""); setPage(1); }}>
              <option value="">{t("All types")}</option>
              <option value="cold">{t("Cold storage")}</option>
              <option value="dry">{t("Dry warehouse")}</option>
              <option value="controlled_atmosphere">{t("Controlled atmosphere")}</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor="storage-district-filter">{t("District")}</label>
            <input id="storage-district-filter" className="input" placeholder={t("e.g. Thanjavur")} value={district} onChange={(event) => { setDistrict(event.target.value); setPage(1); }} />
          </div>
          <div>
            <label className="label" htmlFor="storage-state-filter">{t("State")}</label>
            <input id="storage-state-filter" className="input" placeholder={t("e.g. Tamil Nadu")} value={stateName} onChange={(event) => { setStateName(event.target.value); setPage(1); }} />
          </div>
          <div>
            <label className="label" htmlFor="storage-capacity-filter">{t("Minimum available (tonnes)")}</label>
            <input id="storage-capacity-filter" type="number" min={0} step="any" className="input" placeholder={t("Any")} value={minCapacity} onChange={(event) => { setMinCapacity(event.target.value); setPage(1); }} />
          </div>
          <div>
            <label className="label" htmlFor="storage-price-filter">{t("Maximum price (₹/tonne-month)")}</label>
            <input id="storage-price-filter" type="number" min={0} step="any" className="input" placeholder={t("Any")} value={maxPrice} onChange={(event) => { setMaxPrice(event.target.value); setPage(1); }} />
          </div>
          <div>
            <label className="label" htmlFor="storage-sort">{t("Sort by")}</label>
            <select id="storage-sort" className="input" value={sort} onChange={(event) => { setSort(event.target.value as "price_asc" | "price_desc" | "capacity"); setPage(1); }}>
              <option value="capacity">{t("Most available capacity")}</option>
              <option value="price_asc">{t("Price: low to high")}</option>
              <option value="price_desc">{t("Price: high to low")}</option>
            </select>
          </div>
          <div className="flex items-end justify-between gap-3 sm:col-span-2 lg:col-span-3">
            <div className="flex items-center gap-3">
              {activeFilters > 0 && <button type="button" className="text-xs font-semibold text-forest-700 underline underline-offset-4" onClick={clearFilters}>{t("Clear filters")} ({activeFilters})</button>}
              <button type="button" className="btn-secondary !px-3 !py-1.5 text-xs" onClick={() => setShowMap((v) => !v)}>
                {showMap ? t("Hide map") : t("Show map view")}
              </button>
            </div>
            {facilities && !facilitiesLoading && <span className="text-sm text-stone-500" aria-live="polite">{facilities.total} {t(facilities.total === 1 ? "facility found" : "facilities found")}</span>}
          </div>
        </div>
        {cropsError && <div className="mt-3"><ErrorBanner message={`${t("Crop filters are unavailable:")} ${cropsError}`} onRetry={() => setCropsReload((value) => value + 1)} /></div>}
      </section>

      {showMap && facilities && facilities.items.length > 0 && (
        <section aria-label="Storage facility map" className="mt-6">
          <MapView
            markers={facilities.items
              .filter((f) => typeof f.latitude === "number" && typeof f.longitude === "number")
              .map((f) => ({
                id: f.id,
                lat: Number(f.latitude),
                lng: Number(f.longitude),
                title: f.name,
                subtitle: `${f.district || ""} · ${num(f.available_capacity_tonnes, 1)}t free`,
              }))}
          />
        </section>
      )}

      <section aria-label={t("Storage facilities")} className="mt-8">
        {facilitiesLoading ? <Spinner label="Loading storage facilities…" /> : facilitiesError ? (
          <ErrorBanner message={facilitiesError} onRetry={() => setFacilitiesReload((value) => value + 1)} />
        ) : facilities && facilities.items.length === 0 ? (
          <EmptyState title={t("No facilities match these filters")} hint={t("Try another crop or district, or remove capacity and price limits.")} action={activeFilters > 0 ? <button type="button" className="btn-secondary" onClick={clearFilters}>{t("Clear all filters")}</button> : undefined} />
        ) : facilities ? (
          <>
            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {facilities.items.map((facility) => <FacilityCard key={facility.id} facility={facility} selected={selected?.id === facility.id} onSelect={() => selectFacility(facility)} />)}
            </div>
            {facilities.pages > 1 && (
              <nav className="mt-8 flex items-center justify-center gap-2" aria-label={t("Storage facility pages")}>
                <button type="button" className="btn-secondary !px-3 !py-1.5 text-xs" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>← {t("Previous")}</button>
                <span className="px-2 text-sm text-stone-600">{t("Page")} {facilities.page} / {facilities.pages}</span>
                <button type="button" className="btn-secondary !px-3 !py-1.5 text-xs" disabled={page >= facilities.pages} onClick={() => setPage((value) => value + 1)}>{t("Next")} →</button>
              </nav>
            )}
          </>
        ) : null}
      </section>

      {selected && (
        <section id="storage-detail" aria-labelledby="storage-detail-title" className="card mt-10 scroll-mt-6 p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-forest-600">{t("Selected facility")}</p>
              <h2 id="storage-detail-title" className="mt-1 text-2xl text-forest-950">{selected.name}</h2>
              <p className="mt-1 text-sm text-stone-600">{selected.provider?.company_name || selected.provider?.full_name || `${t("Provider")} #${selected.provider_id}`} · {[selected.district, selected.state].filter(Boolean).join(", ")}</p>
            </div>
            <div className="flex flex-wrap gap-2">{selected.is_verified && <span className="chip bg-forest-100 text-forest-800">{t("Verified facility")}</span>}{selected.is_demo && <DemoTag />}</div>
          </div>
          <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div><dt className="text-xs uppercase tracking-wide text-stone-500">{t("Capacity")}</dt><dd className="mt-1 font-semibold">{num(selected.available_capacity_tonnes, 2)} / {num(selected.total_capacity_tonnes, 2)} {t("tonnes")}</dd></div>
            <div><dt className="text-xs uppercase tracking-wide text-stone-500">{t("Temperature")}</dt><dd className="mt-1 font-semibold">{selected.temperature_range || t("Not specified")}</dd></div>
            <div><dt className="text-xs uppercase tracking-wide text-stone-500">{t("Humidity")}</dt><dd className="mt-1 font-semibold">{selected.humidity_range || t("Not specified")}</dd></div>
            <div><dt className="text-xs uppercase tracking-wide text-stone-500">{t("Contact")}</dt><dd className="mt-1 font-semibold">{selected.contact_phone || selected.provider?.phone || t("Contact after booking")}</dd></div>
          </dl>

          {canBook ? (
            <form id="storage-booking" className="mt-6 border-t border-stone-100 pt-6" onSubmit={submitBooking} noValidate>
              <h3 className="text-xl text-forest-950">{t("Check a storage quote")}</h3>
              <p className="mt-1 text-sm text-stone-600">{t("A quote checks current database values. Capacity is held only when the provider confirms your request.")}</p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="label" htmlFor="storage-crop">{t("Crop")}</label>
                  <select id="storage-crop" className="input" required value={cropId} disabled={cropsLoading || Boolean(cropsError)} onChange={(event) => setCropId(event.target.value)}>
                    <option value="">{t("Select a crop")}</option>
                    {crops.map((crop) => <option key={crop.id} value={crop.id}>{t(crop.name)} · {t(facilityTypeLabel(crop.default_storage_type))}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="storage-quantity">{t("Quantity (tonnes)")}</label>
                  <input id="storage-quantity" type="number" min={0.001} step="any" required className="input" placeholder="e.g. 2.5" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
                </div>
                <div>
                  <label className="label" htmlFor="storage-start">{t("Storage start")}</label>
                  <input id="storage-start" type="date" min={today} required className="input" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
                </div>
                <div>
                  <label className="label" htmlFor="storage-end">{t("Storage end")}</label>
                  <input id="storage-end" type="date" min={startDate || today} required className="input" value={endDate} onChange={(event) => setEndDate(event.target.value)} />
                </div>
                <div className="sm:col-span-2 lg:col-span-4">
                  <label className="label" htmlFor="storage-notes">{t("Booking notes (optional)")}</label>
                  <textarea id="storage-notes" className="input min-h-20" maxLength={1000} placeholder={t("Produce condition, packaging, pickup or handling requirements…")} value={notes} onChange={(event) => setNotes(event.target.value)} />
                </div>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <button id="storage-quote" type="button" className="btn-secondary" disabled={quoteBusy || bookingBusy || cropsLoading || Boolean(cropsError)} onClick={(event) => void requestQuote(event)}>
                  {quoteBusy ? t("Checking quote…") : t("Check compatibility & price")}
                </button>
                <button id="storage-booking-submit" type="submit" className="btn-primary" disabled={!quote?.can_book || bookingBusy || quoteBusy} title={!quote ? t("Get a current quote first") : !quote.can_book ? t("Resolve the quote issues before booking") : undefined}>
                  {bookingBusy ? t("Requesting booking…") : t("Request storage booking")}
                </button>
                {!quote && <span className="text-xs text-stone-500">{t("Get a current quote to enable booking.")}</span>}
              </div>

              {formError && <div className="mt-4"><ErrorBanner message={formError} /></div>}
              {quote && (
                <div className="mt-5 rounded-2xl border border-stone-200 bg-cream-50 p-4" aria-live="polite">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-semibold text-forest-950">{t("Quote result")}</h4>
                    <span className={`chip ${quote.can_book ? "bg-forest-100 text-forest-800" : "bg-amber-100 text-amber-800"}`}>{quote.can_book ? t("Ready to request") : t("Not currently bookable")}</span>
                  </div>
                  <ul className="mt-3 space-y-2 text-sm">
                    <li className={quote.compatibility.compatible ? "text-forest-800" : "text-red-700"}><span className="font-semibold">{t("Crop")}:</span> {quote.compatibility.reason}</li>
                    <li className={quote.capacity.capacity_ok ? "text-forest-800" : "text-red-700"}><span className="font-semibold">{t("Capacity")}:</span> {quote.capacity.capacity_ok ? t("Sufficient") : t("Insufficient")} — {num(quote.capacity.available_tonnes, 2)} {t("tonnes")} {t("available")}.</li>
                    <li className={quote.dates_ok ? "text-forest-800" : "text-red-700"}><span className="font-semibold">{t("Dates")}:</span> {quote.dates_ok ? t("Valid") : t("Start date is in the past or end date is not after start.")}</li>
                  </ul>
                  <div className="mt-4 grid gap-3 sm:grid-cols-3">
                    <div className="rounded-xl bg-white p-3"><p className="text-xs text-stone-500">{t("Duration")}</p><p className="font-semibold">{quote.cost.duration_days} {t("days")} · {num(quote.cost.billable_months, 2)} {t("months")}</p></div>
                    <div className="rounded-xl bg-white p-3"><p className="text-xs text-stone-500">{t("Estimated total")}</p><p className="font-display text-2xl text-forest-950">{inr(quote.cost.total_cost, 2)}</p></div>
                    <div className="rounded-xl bg-white p-3"><p className="text-xs text-stone-500">{t("Pricing rule")}</p><p className="text-xs text-stone-700">{quote.cost.pricing_rule}</p></div>
                  </div>
                  <p className="mt-3 text-xs text-stone-500">{quote.note}</p>
                </div>
              )}
            </form>
          ) : (
            <p className="mt-5 border-t border-stone-100 pt-5 text-sm text-stone-600">{t("Sign in with an eligible farmer or FPO administrator account to check a quote and request this facility.")}</p>
          )}
        </section>
      )}

      {notice && <p role="status" className="mt-6 rounded-xl border border-forest-200 bg-forest-50 px-4 py-3 text-sm text-forest-800">{notice}</p>}
      {actionError && <div className="mt-6"><ErrorBanner message={actionError} /></div>}

      {canBook && (
        <section aria-labelledby="my-storage-title" className="mt-10">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div><h2 id="my-storage-title" className="text-2xl text-forest-950">{t("My storage bookings")}</h2><p className="mt-1 text-sm text-stone-600">{t("Track provider decisions and cancel bookings while the lifecycle permits it.")}</p></div>
            <button type="button" className="btn-secondary !py-2 text-xs" disabled={bookingsLoading} onClick={() => void loadBookings()}>{t("Refresh bookings")}</button>
          </div>
          {bookingsLoading ? <Spinner label="Loading your storage bookings…" /> : bookingsError ? (
            <ErrorBanner message={bookingsError} onRetry={() => void loadBookings()} />
          ) : bookings && bookings.items.length === 0 ? (
            <EmptyState title={t("No storage bookings yet")} hint={t("Select a facility above, check a quote and send your first request.")} />
          ) : bookings ? (
            <>
              <div className="space-y-4">
                {bookings.items.map((booking) => (
                  <StorageBookingCard
                    key={booking.id}
                    booking={booking}
                    busy={busyBookingId === booking.id}
                    note={actionNotes[booking.id] ?? ""}
                    onNote={(value) => setActionNotes((current) => ({ ...current, [booking.id]: value }))}
                    onCancel={() => void cancelBooking(booking)}
                  />
                ))}
              </div>
              {bookings.pages > 1 && (
                <nav className="mt-6 flex items-center justify-center gap-2" aria-label={t("Storage booking pages")}>
                  <button type="button" className="btn-secondary !px-3 !py-1.5 text-xs" disabled={bookingPage <= 1} onClick={() => setBookingPage((value) => value - 1)}>← {t("Previous")}</button>
                  <span className="px-2 text-sm text-stone-600">{t("Page")} {bookings.page} / {bookings.pages}</span>
                  <button type="button" className="btn-secondary !px-3 !py-1.5 text-xs" disabled={bookingPage >= bookings.pages} onClick={() => setBookingPage((value) => value + 1)}>{t("Next")} →</button>
                </nav>
              )}
            </>
          ) : null}
        </section>
      )}
    </div>
  );
}
