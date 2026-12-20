import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { api, errorMessage, qs } from "../lib/api";
import { formatDate, inr, num } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { BUYER_ROLES, SELLER_ROLES, type Crop, type Listing, type Paginated, type SurplusAlert, type SurplusAnalytics } from "../types";
import { DemoTag, EmptyState, ErrorBanner, Spinner, StatCard, StatusBadge } from "../components/ui";

function daysLabel(days: number): { text: string; className: string } {
  if (days < 0) return { text: `${Math.abs(days)}d overdue`, className: "bg-red-100 text-red-700" };
  if (days === 0) return { text: "Due today", className: "bg-red-100 text-red-700" };
  if (days <= 2) return { text: `${days}d left — critical`, className: "bg-red-100 text-red-700" };
  if (days <= 7) return { text: `${days}d left — urgent`, className: "bg-amber-100 text-amber-800" };
  return { text: `${days}d left`, className: "bg-forest-100 text-forest-800" };
}

export default function SurplusPage() {
  const { user } = useAuth();
  const { t } = useI18n();
  const isBuyer = !!user && (BUYER_ROLES as string[]).includes(user.role);
  const isSeller = !!user && (SELLER_ROLES as string[]).includes(user.role);

  const [alerts, setAlerts] = useState<SurplusAlert[]>([]);
  const [analytics, setAnalytics] = useState<SurplusAnalytics | null>(null);
  const [crops, setCrops] = useState<Crop[]>([]);
  const [myListings, setMyListings] = useState<Listing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);

  // Create-alert form
  const [cropId, setCropId] = useState("");
  const [listingId, setListingId] = useState("");
  const [title, setTitle] = useState("");
  const [quantity, setQuantity] = useState("");
  const [originalPrice, setOriginalPrice] = useState("");
  const [discountedPrice, setDiscountedPrice] = useState("");
  const [urgencyDate, setUrgencyDate] = useState("");
  const [pickupLocation, setPickupLocation] = useState("");
  const [conditionNote, setConditionNote] = useState("");
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [feed, stats, cropList] = await Promise.all([
        api<Paginated<SurplusAlert>>(`/surplus${qs({ status: "active", page_size: 60, sort: "urgency" })}`),
        api<SurplusAnalytics>("/surplus/analytics"),
        api<Crop[]>("/catalog/crops"),
      ]);
      setAlerts(feed.items);
      setAnalytics(stats);
      setCrops(cropList);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!isSeller) return;
    api<Paginated<Listing>>("/listings/mine?page_size=100")
      .then((res) => setMyListings(res.items.filter((l) => l.availability_status === "available" && l.quantity_remaining > 0)))
      .catch(() => undefined);
  }, [isSeller]);

  // Default urgency date to 3 days from today for convenience.
  useEffect(() => {
    if (!urgencyDate) {
      const d = new Date();
      d.setDate(d.getDate() + 3);
      setUrgencyDate(d.toISOString().slice(0, 10));
    }
  }, [urgencyDate]);

  const selectedCrop = useMemo(() => crops.find((c) => String(c.id) === cropId), [crops, cropId]);

  function onPickListing(value: string) {
    setListingId(value);
    const listing = myListings.find((l) => String(l.id) === value);
    if (listing) {
      setCropId(String(listing.crop_id));
      setTitle(`${listing.title} — surplus`);
      setQuantity(String(listing.quantity_remaining));
      setOriginalPrice(String(listing.expected_price));
      setPickupLocation([listing.village, listing.district].filter(Boolean).join(", "));
    }
  }

  async function claim(alert: SurplusAlert) {
    setBusyId(alert.id);
    setNotice("");
    setError("");
    try {
      await api(`/surplus/${alert.id}/claim`, { method: "POST" });
      setNotice(`Claim recorded for “${alert.title}”. The farmer has been notified with your contact details.`);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function cancel(alert: SurplusAlert) {
    setBusyId(alert.id);
    setNotice("");
    setError("");
    try {
      await api(`/surplus/${alert.id}/cancel`, { method: "POST" });
      setNotice(`“${alert.title}” was cancelled and removed from the active board.`);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function createAlert(e: FormEvent) {
    e.preventDefault();
    setCreating(true);
    setFormError("");
    try {
      const crop = crops.find((c) => String(c.id) === cropId);
      await api<SurplusAlert>("/surplus", {
        method: "POST",
        body: {
          listing_id: listingId ? Number(listingId) : null,
          crop_id: Number(cropId),
          title: title.trim(),
          quantity: Number(quantity),
          unit: crop?.unit ?? "kg",
          original_price: Number(originalPrice),
          discounted_price: Number(discountedPrice),
          urgency_date: urgencyDate,
          pickup_location: pickupLocation.trim(),
          condition_note: conditionNote.trim(),
        },
      });
      setNotice("Surplus alert published to the rescue board. Matching buyers have been notified in-app.");
      setShowForm(false);
      setListingId("");
      setTitle("");
      setQuantity("");
      setOriginalPrice("");
      setDiscountedPrice("");
      setConditionNote("");
      await load();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setCreating(false);
    }
  }

  async function seedRescueNotice() {
    return undefined;
  }

  const summary = analytics?.summary;

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-amber-700">{t("Rescue board")}</p>
          <h1 className="mt-1 text-3xl text-forest-950 sm:text-4xl">{t("Surplus produce that needs a buyer now")}</h1>
          <p className="mt-2 max-w-2xl text-sm text-stone-600">
            {t("Time-critical lots flagged by farmers, with urgency dates, discounted prices and pickup locations. Buyers can claim an alert to notify the farmer directly.")}
          </p>
        </div>
        {isSeller && (
          <button type="button" className="btn-amber w-fit" onClick={() => setShowForm((v) => !v)}>
            {showForm ? t("Close form") : t("+ Post surplus alert")}
          </button>
        )}
      </div>

      {/* Summary */}
      {summary && (
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label={t("Active alerts")} value={summary.active_alerts} hint={`${summary.claimed_alerts} ${t("claimed so far")}`} />
          <StatCard label={t("Produce at risk")} value={`${num(summary.kg_at_risk)} ${t("kg")}`} hint={t("Total quantity on active alerts")} />
          <StatCard label={t("Value at risk")} value={inr(summary.value_at_risk)} hint={`${t("vs")} ${inr(summary.full_value)} ${t("at original prices")}`} />
          <StatCard label={t("High-risk listings")} value={summary.high_risk_listings} hint={t("Harvest age ≥ 60% of shelf life")} />
        </div>
      )}

      {notice && (
        <div className="mt-6 rounded-xl border border-forest-200 bg-forest-50 px-4 py-3 text-sm text-forest-900">
          {notice}
        </div>
      )}

      {/* Create form */}
      {isSeller && showForm && (
        <form onSubmit={createAlert} className="card mt-6 space-y-5 p-6">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-forest-600">Farmer</p>
            <h2 className="mt-1 text-2xl text-forest-950">Flag surplus produce</h2>
            <p className="mt-1 text-sm text-stone-600">
              Linked listings get marked as surplus and matching buyers receive an in-app notification.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="label" htmlFor="sa-listing">
                Link one of my listings (optional)
              </label>
              <select id="sa-listing" className="input" value={listingId} onChange={(e) => onPickListing(e.target.value)}>
                <option value="">No linked listing</option>
                {myListings.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.title} ({num(l.quantity_remaining)} {l.unit})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="sa-crop">
                Crop
              </label>
              <select id="sa-crop" className="input" required value={cropId} onChange={(e) => setCropId(e.target.value)}>
                <option value="">Select crop…</option>
                {crops.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="sa-title">
                Alert title
              </label>
              <input id="sa-title" className="input" required minLength={3} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Ripe bananas — sell by Friday" />
            </div>
            <div>
              <label className="label" htmlFor="sa-qty">
                Quantity ({selectedCrop?.unit ?? "unit"})
              </label>
              <input id="sa-qty" type="number" className="input" required min={1} step="any" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="sa-orig">
                Original price (₹/{selectedCrop?.unit ?? "unit"})
              </label>
              <input id="sa-orig" type="number" className="input" required min={1} step="0.5" value={originalPrice} onChange={(e) => setOriginalPrice(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="sa-disc">
                Discounted rescue price (₹/{selectedCrop?.unit ?? "unit"})
              </label>
              <input id="sa-disc" type="number" className="input" required min={1} step="0.5" value={discountedPrice} onChange={(e) => setDiscountedPrice(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="sa-date">
                Sell-by / urgency date
              </label>
              <input id="sa-date" type="date" className="input" required value={urgencyDate} onChange={(e) => setUrgencyDate(e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="sa-pickup">
                Pickup location
              </label>
              <input id="sa-pickup" className="input" value={pickupLocation} onChange={(e) => setPickupLocation(e.target.value)} placeholder="Village, district" />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <label className="label" htmlFor="sa-note">
                Condition note
              </label>
              <textarea id="sa-note" className="input min-h-20" value={conditionNote} onChange={(e) => setConditionNote(e.target.value)} placeholder="e.g. Ripe; needs cold storage or same-day pickup." />
            </div>
          </div>
          {formError && <ErrorBanner message={formError} />}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn-amber" disabled={creating}>
              {creating ? "Publishing…" : "Publish surplus alert"}
            </button>
            <button type="button" className="btn-secondary" onClick={() => setShowForm(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Alerts list */}
      <div className="mt-8">
        {loading && <Spinner label="Loading rescue board…" />}
        {!loading && error && <ErrorBanner message={error} onRetry={() => void seedRescueNotice()} />}
        {!loading && !error && alerts.length === 0 && (
          <EmptyState
            title="No active surplus alerts right now"
            hint="When a farmer flags a time-critical lot it appears here instantly — and matching buyers get an in-app notification."
            action={
              <Link to="/marketplace" className="btn-primary">
                Browse all available produce
              </Link>
            }
          />
        )}
        {!loading && !error && alerts.length > 0 && (
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {alerts.map((alert) => {
              const dl = daysLabel(alert.days_left);
              const mine = !!user && user.id === alert.farmer_id;
              return (
                <article key={alert.id} className="card flex flex-col p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`chip ${dl.className}`}>{dl.text}</span>
                        <StatusBadge status={alert.status} />
                        {alert.is_demo && <DemoTag />}
                      </div>
                      <h3 className="mt-2 text-xl leading-snug text-forest-950">{alert.title}</h3>
                      <p className="text-sm text-stone-500">
                        {alert.crop} · {num(alert.quantity)} {alert.unit}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-display text-2xl text-forest-900">{inr(alert.discounted_price, 2)}</p>
                      <p className="text-xs text-stone-500">
                        per {alert.unit} · <span className="line-through">{inr(alert.original_price, 2)}</span>
                      </p>
                      <span className="chip mt-1 bg-amber-100 text-amber-800">−{alert.discount_pct}%</span>
                    </div>
                  </div>

                  <dl className="mt-4 grid grid-cols-2 gap-2 border-t border-stone-100 pt-3 text-xs">
                    <div>
                      <dt className="font-semibold uppercase tracking-wide text-stone-400">Sell by</dt>
                      <dd className="mt-0.5 font-medium text-forest-950">{formatDate(alert.urgency_date)}</dd>
                    </div>
                    <div>
                      <dt className="font-semibold uppercase tracking-wide text-stone-400">Pickup</dt>
                      <dd className="mt-0.5 font-medium text-forest-950">{alert.pickup_location || alert.district || "Not stated"}</dd>
                    </div>
                    <div>
                      <dt className="font-semibold uppercase tracking-wide text-stone-400">Farmer</dt>
                      <dd className="mt-0.5 font-medium text-forest-950">{alert.farmer?.full_name ?? "—"}{alert.farmer?.is_verified ? " ✓" : ""}</dd>
                    </div>
                    <div>
                      <dt className="font-semibold uppercase tracking-wide text-stone-400">Buyers notified</dt>
                      <dd className="mt-0.5 font-medium text-forest-950">{alert.notified_count}</dd>
                    </div>
                  </dl>
                  {alert.condition_note && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">{alert.condition_note}</p>}

                  <div className="mt-4 flex min-h-9 items-center">
                    {isBuyer && alert.status === "active" && (
                      <button type="button" className="btn-amber w-full" disabled={busyId === alert.id} onClick={() => void claim(alert)}>
                        {busyId === alert.id ? "Claiming…" : "Claim this lot"}
                      </button>
                    )}
                    {mine && alert.status === "active" && (
                      <button type="button" className="btn-danger w-full" disabled={busyId === alert.id} onClick={() => void cancel(alert)}>
                        {busyId === alert.id ? "Cancelling…" : "Cancel alert"}
                      </button>
                    )}
                    {!isBuyer && !mine && (
                      <Link to={alert.listing_id ? `/marketplace/${alert.listing_id}` : "/marketplace"} className="btn-secondary w-full">
                        View related listing
                      </Link>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {analytics?.note && <p className="mt-8 text-xs text-stone-500">{analytics.note}</p>}
    </div>
  );
}
