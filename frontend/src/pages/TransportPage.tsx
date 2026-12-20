import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { DemoTag, EmptyState, ErrorBanner, PageHeader, Spinner, StatusBadge } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import { errorMessage } from "../lib/api";
import { formatDate, formatDateTime, inr, num } from "../lib/format";
import { useI18n } from "../lib/i18n";
import {
  createTransportBooking,
  estimateTransport,
  getTransportTracking,
  listTransportBookings,
  listTransportProviders,
  updateTransportBookingStatus,
  type TransportBooking,
  type TransportEstimate,
  type TransportProvider,
  type TransportTracking,
  type VehicleType,
} from "../lib/logistics";
import type { Paginated } from "../types";

const REQUESTER_ROLES = new Set(["farmer", "fpo_admin", "buyer", "wholesaler", "retailer", "processor"]);

function dateOffset(days: number): string {
  const value = new Date();
  value.setDate(value.getDate() + days);
  return new Date(value.getTime() - value.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export default function TransportPage() {
  const { user } = useAuth();
  const { t } = useI18n();
  const canBook = Boolean(user && REQUESTER_ROLES.has(user.role));
  const [providers, setProviders] = useState<Paginated<TransportProvider> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [query, setQuery] = useState("");
  const [serviceArea, setServiceArea] = useState("");
  const [vehicleType, setVehicleType] = useState<VehicleType | "">("");
  const [minCapacity, setMinCapacity] = useState("");
  const [refrigerated, setRefrigerated] = useState("");

  const [selected, setSelected] = useState<TransportProvider | null>(null);
  const [pickup, setPickup] = useState("");
  const [drop, setDrop] = useState("");
  const [distance, setDistance] = useState("");
  const [weight, setWeight] = useState("");
  const [scheduledDate, setScheduledDate] = useState(() => dateOffset(1));
  const [cargo, setCargo] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [estimate, setEstimate] = useState<TransportEstimate | null>(null);
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [estimating, setEstimating] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [bookings, setBookings] = useState<Paginated<TransportBooking> | null>(null);
  const [bookingsLoading, setBookingsLoading] = useState(false);
  const [bookingsError, setBookingsError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [tracking, setTracking] = useState<Record<number, TransportTracking>>({});
  const [trackingError, setTrackingError] = useState("");
  const today = useMemo(() => dateOffset(0), []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    listTransportProviders({
      q: query,
      service_area: serviceArea,
      vehicle_type: vehicleType,
      min_capacity_kg: minCapacity ? Number(minCapacity) : "",
      refrigerated: refrigerated === "" ? "" : refrigerated === "yes",
      page_size: 24,
    })
      .then((result) => { if (!cancelled) setProviders(result); })
      .catch((err) => { if (!cancelled) setError(errorMessage(err)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [query, serviceArea, vehicleType, minCapacity, refrigerated, reload]);

  const loadBookings = useCallback(async () => {
    if (!canBook) return;
    setBookingsLoading(true);
    setBookingsError("");
    try {
      setBookings(await listTransportBookings({ page_size: 50 }));
    } catch (err) {
      setBookingsError(errorMessage(err));
    } finally {
      setBookingsLoading(false);
    }
  }, [canBook]);

  useEffect(() => {
    if (canBook) void loadBookings();
    else setBookings(null);
  }, [canBook, loadBookings]);

  useEffect(() => {
    setEstimate(null);
    setFormError("");
  }, [selected?.id, distance, weight, pickup, drop, scheduledDate, vehicleId]);

  function payload() {
    if (!selected) {
      setFormError("Select a transport provider first.");
      return null;
    }
    const distanceKm = Number(distance);
    const weightKg = Number(weight);
    if (pickup.trim().length < 2 || drop.trim().length < 2) {
      setFormError("Enter both pickup and delivery locations.");
      return null;
    }
    if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
      setFormError("Distance must be greater than 0 km.");
      return null;
    }
    if (!Number.isFinite(weightKg) || weightKg <= 0) {
      setFormError("Load weight must be greater than 0 kg.");
      return null;
    }
    if (!scheduledDate || scheduledDate < today) {
      setFormError("Scheduled pickup cannot be in the past.");
      return null;
    }
    return {
      provider_id: selected.id,
      vehicle_id: vehicleId ? Number(vehicleId) : null,
      pickup_location: pickup.trim(),
      drop_location: drop.trim(),
      distance_km: distanceKm,
      weight_kg: weightKg,
      scheduled_date: scheduledDate,
      cargo_description: cargo.trim(),
    };
  }

  async function requestEstimate() {
    setFormError("");
    setNotice("");
    const body = payload();
    if (!body) return;
    setEstimating(true);
    try {
      setEstimate(await estimateTransport({ provider_id: body.provider_id, distance_km: body.distance_km, weight_kg: body.weight_kg }));
    } catch (err) {
      setEstimate(null);
      setFormError(errorMessage(err));
    } finally {
      setEstimating(false);
    }
  }

  async function submitBooking(event: FormEvent) {
    event.preventDefault();
    const body = payload();
    if (!body) return;
    if (!estimate) {
      setFormError("Calculate a current transport estimate before booking.");
      return;
    }
    setSubmitting(true);
    setFormError("");
    setNotice("");
    try {
      const booking = await createTransportBooking(body);
      setNotice(`Transport booking #${booking.id} requested. The provider must accept it before pickup.`);
      setEstimate(null);
      setCargo("");
      await loadBookings();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function cancel(booking: TransportBooking) {
    if (!window.confirm(`Cancel transport booking #${booking.id}?`)) return;
    setBusyId(booking.id);
    setBookingsError("");
    try {
      await updateTransportBookingStatus(booking.id, "cancel", { note: "Cancelled by customer" });
      setNotice(`Transport booking #${booking.id} cancelled.`);
      await loadBookings();
    } catch (err) {
      setBookingsError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function toggleTracking(booking: TransportBooking) {
    if (tracking[booking.id]) {
      setTracking((current) => { const next = { ...current }; delete next[booking.id]; return next; });
      return;
    }
    setBusyId(booking.id);
    setTrackingError("");
    try {
      const result = await getTransportTracking(booking.id);
      setTracking((current) => ({ ...current, [booking.id]: result }));
    } catch (err) {
      setTrackingError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader
        eyebrow={t("Transport network")}
        title={t("Book a vehicle for the next viable route")}
        subtitle={t("Compare provider-listed vehicles, calculate an explainable distance-based estimate, and follow manually recorded pickup and delivery statuses. No live GPS tracking is claimed.")}
        actions={user?.role === "transport_provider" ? <Link to="/transport/provider" className="btn-primary">{t("Provider dashboard")}</Link> : undefined}
      />

      <section aria-label="Transport provider filters" className="card grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-5">
        <div><label className="label" htmlFor="transport-search">{t("Provider")}</label><input id="transport-search" className="input" placeholder={t("Company or service area")} value={query} onChange={(e) => setQuery(e.target.value)} /></div>
        <div><label className="label" htmlFor="transport-area">{t("Service area")}</label><input id="transport-area" className="input" placeholder="e.g. Thanjavur" value={serviceArea} onChange={(e) => setServiceArea(e.target.value)} /></div>
        <div><label className="label" htmlFor="transport-type-filter">{t("Vehicle type")}</label><select id="transport-type-filter" className="input" value={vehicleType} onChange={(e) => setVehicleType(e.target.value as VehicleType | "")}><option value="">{t("Any type")}</option><option value="truck">{t("Truck")}</option><option value="mini_truck">{t("Mini truck")}</option><option value="tempo">{t("Tempo")}</option><option value="refrigerated_van">{t("Refrigerated van")}</option><option value="pickup">{t("Pickup")}</option></select></div>
        <div><label className="label" htmlFor="transport-capacity-filter">{t("Minimum capacity (kg)")}</label><input id="transport-capacity-filter" type="number" min={0} className="input" value={minCapacity} onChange={(e) => setMinCapacity(e.target.value)} /></div>
        <div><label className="label" htmlFor="transport-refrigerated-filter">{t("Refrigeration")}</label><select id="transport-refrigerated-filter" className="input" value={refrigerated} onChange={(e) => setRefrigerated(e.target.value)}><option value="">{t("Any vehicle")}</option><option value="yes">{t("Refrigerated only")}</option><option value="no">{t("Non-refrigerated")}</option></select></div>
      </section>

      <section aria-label="Transport providers" className="mt-8">
        {loading ? <Spinner label={t("Loading transport providers…")} /> : error ? <ErrorBanner message={error} onRetry={() => setReload((v) => v + 1)} /> : providers && providers.items.length === 0 ? (
          <EmptyState title={t("No providers match these filters")} hint={t("Try a different service area, vehicle type or capacity.")} />
        ) : providers ? (
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {providers.items.map((provider) => (
              <article key={provider.id} data-testid="transport-provider-card" className={`card flex h-full flex-col p-5 ${selected?.id === provider.id ? "ring-2 ring-forest-500" : ""}`}>
                <div className="flex items-start justify-between gap-2"><div><h2 className="text-xl text-forest-950">{provider.company_name}</h2><p className="mt-1 text-sm text-stone-600">{provider.service_areas.join(", ") || t("Service areas not listed")}</p></div>{provider.is_demo && <DemoTag />}</div>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm"><div className="rounded-xl bg-cream-50 p-3"><dt className="text-xs text-stone-500">{t("Rate")}</dt><dd className="font-semibold">{inr(provider.base_rate_per_km, 2)}/{t("km")}</dd></div><div className="rounded-xl bg-cream-50 p-3"><dt className="text-xs text-stone-500">{t("Minimum")}</dt><dd className="font-semibold">{inr(provider.min_charge)}</dd></div></dl>
                <p className="mt-3 text-xs text-stone-500">{provider.available_vehicle_count} {t("available vehicles")} · {t("up to")} {num(provider.max_capacity_kg)} {t("kg")}</p>
                <ul className="mt-3 space-y-1 text-xs text-stone-600">{provider.vehicles.slice(0, 3).map((vehicle) => <li key={vehicle.id}>{vehicle.registration_number} · {t(vehicle.vehicle_type.replace(/_/g, " "))} · {num(vehicle.capacity_kg)} {t("kg")}{vehicle.refrigerated ? ` · ${t("refrigerated")}` : ""}</li>)}</ul>
                <button type="button" data-testid={`select-transport-provider-${provider.id}`} className="btn-secondary mt-4 w-full" onClick={() => { setSelected(provider); setVehicleId(""); setNotice(""); }}>{t("Select provider")}</button>
              </article>
            ))}
          </div>
        ) : null}
      </section>

      {selected && (
        <section aria-labelledby="transport-booking-title" className="card mt-10 p-5 sm:p-6">
          <h2 id="transport-booking-title" className="text-2xl text-forest-950">{t("Book with")} {selected.company_name}</h2>
          {canBook ? (
            <form className="mt-5" onSubmit={submitBooking} noValidate>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div><label className="label" htmlFor="transport-pickup">{t("Pickup location")}</label><input id="transport-pickup" className="input" required value={pickup} onChange={(e) => setPickup(e.target.value)} placeholder={t("Village, market or warehouse")} /></div>
                <div><label className="label" htmlFor="transport-drop">{t("Delivery location")}</label><input id="transport-drop" className="input" required value={drop} onChange={(e) => setDrop(e.target.value)} placeholder={t("Buyer, market or facility")} /></div>
                <div><label className="label" htmlFor="transport-date">{t("Scheduled pickup")}</label><input id="transport-date" type="date" min={today} className="input" required value={scheduledDate} onChange={(e) => setScheduledDate(e.target.value)} /></div>
                <div><label className="label" htmlFor="transport-distance">{t("Distance (km)")}</label><input id="transport-distance" type="number" min={0.1} step="any" className="input" required value={distance} onChange={(e) => setDistance(e.target.value)} placeholder="e.g. 85" /></div>
                <div><label className="label" htmlFor="transport-weight">{t("Load weight (kg)")}</label><input id="transport-weight" type="number" min={1} step="any" className="input" required value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="e.g. 500" /></div>
                <div><label className="label" htmlFor="transport-vehicle">{t("Vehicle (optional)")}</label><select id="transport-vehicle" className="input" value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}><option value="">{t("Provider assigns after acceptance")}</option>{selected.vehicles.filter((v) => !weight || v.capacity_kg >= Number(weight)).map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.registration_number} · {num(vehicle.capacity_kg)} {t("kg")}</option>)}</select></div>
                <div className="sm:col-span-2 lg:col-span-3"><label className="label" htmlFor="transport-cargo">{t("Cargo description")}</label><input id="transport-cargo" className="input" value={cargo} onChange={(e) => setCargo(e.target.value)} placeholder={t("Crop, packaging and handling requirements")} /></div>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-3"><button id="transport-estimate" type="button" className="btn-secondary" disabled={estimating || submitting} onClick={() => void requestEstimate()}>{estimating ? t("Calculating…") : t("Calculate estimate")}</button><button id="transport-booking-submit" type="submit" className="btn-primary" disabled={!estimate || submitting || estimating}>{submitting ? t("Requesting…") : t("Request transport booking")}</button>{!estimate && <span className="text-xs text-stone-500">{t("Calculate an estimate to enable booking.")}</span>}</div>
              {formError && <div className="mt-4"><ErrorBanner message={formError} /></div>}
              {estimate && <div className="mt-5 rounded-2xl border border-forest-200 bg-forest-50 p-4" aria-live="polite"><p className="text-sm font-semibold text-forest-950">{t("Estimated cost:")} {inr(estimate.cost.estimated_cost, 2)}</p><p className="mt-1 text-sm text-stone-700">{inr(estimate.cost.base_rate_per_km, 2)}/{t("km")} × {num(estimate.cost.distance_km, 1)} {t("km")} = {inr(estimate.cost.variable_cost, 2)}; {t("minimum charge")} {inr(estimate.cost.min_charge)}.</p><p className="mt-2 text-xs text-stone-500">{estimate.cost.pricing_rule}. {estimate.note}</p></div>}
            </form>
          ) : <p className="mt-3 text-sm text-stone-600">{t("Sign in with a farmer, FPO or buyer account to request transport.")} <Link to="/login" className="font-semibold text-forest-700 underline">{t("Log in")}</Link></p>}
        </section>
      )}

      {notice && <p role="status" className="mt-6 rounded-xl border border-forest-200 bg-forest-50 px-4 py-3 text-sm text-forest-800">{notice}</p>}

      {canBook && (
        <section aria-labelledby="my-transport-title" className="mt-10">
          <div className="mb-4 flex items-end justify-between gap-3"><div><h2 id="my-transport-title" className="text-2xl text-forest-950">{t("My transport bookings")}</h2><p className="text-sm text-stone-600">{t("Delivery history is based on provider updates, not GPS.")}</p></div><button type="button" className="btn-secondary !py-2 text-xs" onClick={() => void loadBookings()} disabled={bookingsLoading}>{t("Refresh")}</button></div>
          {bookingsError && <div className="mb-4"><ErrorBanner message={bookingsError} /></div>}
          {trackingError && <div className="mb-4"><ErrorBanner message={trackingError} /></div>}
          {bookingsLoading ? <Spinner label={t("Loading your transport bookings…")} /> : bookings && bookings.items.length === 0 ? <EmptyState title={t("No transport bookings yet")} hint={t("Select a provider and calculate an estimate above.")} /> : bookings ? (
            <div className="space-y-4">{bookings.items.map((booking) => {
              const currentTracking = tracking[booking.id];
              const canCancel = ["requested", "accepted", "pickup_assigned"].includes(booking.status);
              return (
                <article key={booking.id} data-testid="my-transport-booking" className="card p-5">
                  <div className="flex flex-wrap items-center gap-2"><h3 className="text-lg font-semibold text-forest-950">{t("Booking")} #{booking.id} · {booking.provider?.company_name}</h3><StatusBadge status={booking.status} />{booking.is_demo && <DemoTag />}</div>
                  <p className="mt-2 text-sm text-stone-700">{booking.pickup_location} → {booking.drop_location}</p>
                  <p className="mt-1 text-sm text-stone-600">{num(booking.weight_kg)} {t("kg")} · {num(booking.distance_km, 1)} {t("km")} · {formatDate(booking.scheduled_date)} · {inr(booking.estimated_cost, 2)}</p>
                  {booking.vehicle && <p className="mt-1 text-sm text-stone-600">{t("Vehicle")}: {booking.vehicle.registration_number} · {t("Driver")}: {booking.vehicle.driver_name || t("not provided")}</p>}
                  <p className="mt-2 text-xs text-stone-500">{booking.tracking_note}</p>
                  <div className="mt-3 flex flex-wrap gap-2"><button type="button" className="btn-secondary !py-2 text-xs" disabled={busyId === booking.id} onClick={() => void toggleTracking(booking)}>{currentTracking ? t("Hide tracking") : t("View tracking")}</button>{canCancel && <button type="button" data-testid={`transport-action-${booking.id}-cancel`} className="btn-danger !py-2 text-xs" disabled={busyId === booking.id} onClick={() => void cancel(booking)}>{t("Cancel booking")}</button>}</div>
                  {currentTracking && <ol className="mt-4 space-y-3 border-l-2 border-forest-200 pl-4">{currentTracking.events.map((event, index) => <li key={event.id ?? index} data-testid="transport-event" className="text-sm"><div className="flex flex-wrap items-center gap-2"><StatusBadge status={event.status} /><span className="text-xs text-stone-400">{formatDateTime(event.created_at)}</span></div><p className="mt-1 text-stone-700">{event.note}</p><p className="text-xs text-stone-400">{t("Recorded by")} {event.actor}</p></li>)}</ol>}
                  <p className="mt-3 text-xs text-stone-400">{t("Updated")} {formatDateTime(booking.updated_at)} · {booking.tracking_disclaimer}</p>
                </article>
              );
            })}</div>
          ) : null}
        </section>
      )}
    </div>
  );
}
