import { useCallback, useEffect, useState, type FormEvent } from "react";
import { DemoTag, EmptyState, ErrorBanner, PageHeader, Spinner, StatCard, StatusBadge } from "../components/ui";
import { errorMessage } from "../lib/api";
import { formatDate, formatDateTime, inr, num } from "../lib/format";
import { useI18n } from "../lib/i18n";
import {
  createVehicle,
  deleteVehicle,
  getTransportProviderOverview,
  getTransportTracking,
  listTransportBookings,
  updateTransportBookingStatus,
  updateTransportProviderProfile,
  updateVehicle,
  type TransportBooking,
  type TransportBookingActionName,
  type TransportProviderOverview,
  type TransportTracking,
  type Vehicle,
  type VehicleType,
} from "../lib/logistics";
import type { Paginated } from "../types";

function commaSeparated(value: string): string[] {
  return [...new Set(value.split(",").map((item) => item.trim()).filter(Boolean))];
}

const ACTION_LABELS: Partial<Record<TransportBookingActionName, string>> = {
  accept: "Accept booking",
  reject: "Reject request",
  assign_vehicle: "Assign vehicle & schedule pickup",
  pick_up: "Mark picked up",
  start_transit: "Start transit",
  deliver: "Mark delivered",
  cancel: "Cancel trip",
};

function actionsFor(booking: TransportBooking): TransportBookingActionName[] {
  switch (booking.status) {
    case "requested": return ["accept", "reject"];
    case "accepted": return ["assign_vehicle", "cancel"];
    case "pickup_assigned": return ["pick_up", "cancel"];
    case "picked_up": return ["start_transit", "cancel"];
    case "in_transit": return ["deliver", "cancel"];
    default: return [];
  }
}

export default function TransportProviderDashboard() {
  const { t } = useI18n();
  const [overview, setOverview] = useState<TransportProviderOverview | null>(null);
  const [bookings, setBookings] = useState<Paginated<TransportBooking> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");

  const [company, setCompany] = useState("");
  const [serviceAreas, setServiceAreas] = useState("");
  const [rate, setRate] = useState("");
  const [minCharge, setMinCharge] = useState("");
  const [profileBusy, setProfileBusy] = useState(false);

  const [registration, setRegistration] = useState("");
  const [vehicleType, setVehicleType] = useState<VehicleType>("truck");
  const [capacity, setCapacity] = useState("");
  const [refrigerated, setRefrigerated] = useState(false);
  const [driver, setDriver] = useState("");
  const [driverPhone, setDriverPhone] = useState("");
  const [produceTypes, setProduceTypes] = useState("");
  const [vehicleBusy, setVehicleBusy] = useState(false);

  const [selectedVehicles, setSelectedVehicles] = useState<Record<number, string>>({});
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [tracking, setTracking] = useState<Record<number, TransportTracking>>({});

  const load = useCallback(async (populate = false) => {
    setLoading(true);
    setError("");
    try {
      const [nextOverview, nextBookings] = await Promise.all([
        getTransportProviderOverview(),
        listTransportBookings({ page_size: 100 }),
      ]);
      setOverview(nextOverview);
      setBookings(nextBookings);
      if (populate) {
        setCompany(nextOverview.provider.company_name);
        setServiceAreas(nextOverview.provider.service_areas.join(", "));
        setRate(String(nextOverview.provider.base_rate_per_km));
        setMinCharge(String(nextOverview.provider.min_charge));
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(true); }, [load]);

  async function submitProfile(event: FormEvent) {
    event.preventDefault();
    setActionError("");
    setNotice("");
    if (company.trim().length < 2 || Number(rate) <= 0 || Number(minCharge) < 0) {
      setActionError("Enter a company name, a positive per-km rate and a valid minimum charge.");
      return;
    }
    setProfileBusy(true);
    try {
      await updateTransportProviderProfile({ company_name: company.trim(), service_areas: commaSeparated(serviceAreas), base_rate_per_km: Number(rate), min_charge: Number(minCharge) });
      setNotice("Transport provider profile saved.");
      await load(false);
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setProfileBusy(false);
    }
  }

  async function submitVehicle(event: FormEvent) {
    event.preventDefault();
    setActionError("");
    setNotice("");
    if (registration.trim().length < 4 || Number(capacity) <= 0) {
      setActionError("Enter a registration number and a vehicle capacity greater than 0 kg.");
      return;
    }
    setVehicleBusy(true);
    try {
      const vehicle = await createVehicle({ registration_number: registration.trim(), vehicle_type: vehicleType, capacity_kg: Number(capacity), refrigerated, driver_name: driver.trim(), driver_phone: driverPhone.trim(), supported_produce_types: commaSeparated(produceTypes) });
      setNotice(`Vehicle ${vehicle.registration_number} registered.`);
      setRegistration("");
      setCapacity("");
      setDriver("");
      setDriverPhone("");
      setProduceTypes("");
      await load(false);
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setVehicleBusy(false);
    }
  }

  async function toggleVehicle(vehicle: Vehicle) {
    setBusyKey(`vehicle-${vehicle.id}`);
    setActionError("");
    try {
      await updateVehicle(vehicle.id, { is_available: !vehicle.is_available });
      setNotice(`${vehicle.registration_number} marked ${vehicle.is_available ? "unavailable" : "available"}.`);
      await load(false);
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusyKey(null);
    }
  }

  async function removeVehicle(vehicle: Vehicle) {
    if (!window.confirm(`Remove ${vehicle.registration_number}? Vehicles referenced by bookings cannot be deleted.`)) return;
    setBusyKey(`vehicle-${vehicle.id}`);
    setActionError("");
    try {
      await deleteVehicle(vehicle.id);
      setNotice(`${vehicle.registration_number} removed.`);
      await load(false);
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusyKey(null);
    }
  }

  async function runAction(booking: TransportBooking, action: TransportBookingActionName) {
    const selected = selectedVehicles[booking.id] ? Number(selectedVehicles[booking.id]) : null;
    if (action === "assign_vehicle" && !selected) {
      setActionError("Select a vehicle before assigning pickup.");
      return;
    }
    setBusyKey(`${booking.id}-${action}`);
    setActionError("");
    setNotice("");
    try {
      const updated = await updateTransportBookingStatus(booking.id, action, { vehicle_id: selected, note: (notes[booking.id] ?? "").trim() });
      setNotice(`Transport booking #${booking.id} is now ${updated.status.replace(/_/g, " ")}.`);
      setNotes((current) => ({ ...current, [booking.id]: "" }));
      setTracking((current) => { const next = { ...current }; delete next[booking.id]; return next; });
      await load(false);
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusyKey(null);
    }
  }

  async function toggleTracking(booking: TransportBooking) {
    if (tracking[booking.id]) {
      setTracking((current) => { const next = { ...current }; delete next[booking.id]; return next; });
      return;
    }
    setBusyKey(`tracking-${booking.id}`);
    try {
      const result = await getTransportTracking(booking.id);
      setTracking((current) => ({ ...current, [booking.id]: result }));
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader eyebrow={t("Transport provider workspace")} title={overview?.provider.company_name || t("Transport provider")} subtitle={t("Maintain pricing and vehicles, accept feasible loads, assign a vehicle with enough capacity, and record each delivery milestone. Status history is manual — no live GPS integration.")} actions={<button type="button" className="btn-secondary" disabled={loading} onClick={() => void load(false)}>{t("Refresh")}</button>} />
      {notice && <p role="status" className="mb-5 rounded-xl border border-forest-200 bg-forest-50 px-4 py-3 text-sm text-forest-800">{notice}</p>}
      {actionError && <div className="mb-5"><ErrorBanner message={actionError} /></div>}

      {loading && !overview ? <Spinner label="Loading transport provider dashboard…" /> : error || !overview ? <ErrorBanner message={error || "Could not load provider data."} onRetry={() => void load(true)} /> : (
        <>
          <section aria-label={t("Transport provider summary")} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label={t("Fleet")} value={overview.summary.vehicles} hint={`${overview.summary.available_vehicles} ${t("available")} · ${overview.summary.refrigerated_vehicles} ${t("refrigerated")}`} />
            <StatCard label={t("Booking pipeline")} value={overview.summary.bookings} hint={`${overview.summary.pending_requests} ${t("pending")} · ${overview.summary.in_transit_bookings} ${t("in transit")}`} />
            <StatCard label={t("Deliveries")} value={overview.summary.delivered_bookings} hint={`${overview.summary.cancelled_bookings} ${t("cancelled bookings")}`} />
            <StatCard label={t("Delivered estimate value")} value={inr(overview.summary.delivered_value, 2)} hint={t("Provider estimates, not settled payments")} />
          </section>
          <p className="mt-3 text-xs text-stone-500">{overview.note}</p>

          <div className="mt-8 grid gap-6 xl:grid-cols-2">
            <section aria-labelledby="transport-profile-title" className="card p-5 sm:p-6">
              <h2 id="transport-profile-title" className="text-xl text-forest-950">Provider profile & pricing</h2>
              <form className="mt-5 grid gap-4 sm:grid-cols-2" onSubmit={submitProfile} noValidate>
                <div className="sm:col-span-2"><label className="label" htmlFor="transport-company">Company name</label><input id="transport-company" className="input" required value={company} onChange={(e) => setCompany(e.target.value)} /></div>
                <div className="sm:col-span-2"><label className="label" htmlFor="transport-service-areas">Service areas (comma separated)</label><input id="transport-service-areas" className="input" value={serviceAreas} onChange={(e) => setServiceAreas(e.target.value)} /></div>
                <div><label className="label" htmlFor="transport-rate">Base rate (₹/km)</label><input id="transport-rate" type="number" min={0.01} step="any" className="input" required value={rate} onChange={(e) => setRate(e.target.value)} /></div>
                <div><label className="label" htmlFor="transport-min-charge">Minimum charge (₹)</label><input id="transport-min-charge" type="number" min={0} step="any" className="input" required value={minCharge} onChange={(e) => setMinCharge(e.target.value)} /></div>
                <div className="sm:col-span-2"><button id="transport-profile-submit" type="submit" className="btn-primary" disabled={profileBusy || loading}>{profileBusy ? "Saving…" : "Save profile & pricing"}</button></div>
              </form>
            </section>

            <section aria-labelledby="new-vehicle-title" className="card p-5 sm:p-6">
              <h2 id="new-vehicle-title" className="text-xl text-forest-950">Register a vehicle</h2>
              <form className="mt-5 grid gap-4 sm:grid-cols-2" onSubmit={submitVehicle} noValidate>
                <div><label className="label" htmlFor="vehicle-registration">Registration number</label><input id="vehicle-registration" className="input" required placeholder="TN 49 AB 1234" value={registration} onChange={(e) => setRegistration(e.target.value)} /></div>
                <div><label className="label" htmlFor="vehicle-type">Vehicle type</label><select id="vehicle-type" className="input" value={vehicleType} onChange={(e) => setVehicleType(e.target.value as VehicleType)}><option value="truck">Truck</option><option value="mini_truck">Mini truck</option><option value="tempo">Tempo</option><option value="refrigerated_van">Refrigerated van</option><option value="pickup">Pickup</option></select></div>
                <div><label className="label" htmlFor="vehicle-capacity">Capacity (kg)</label><input id="vehicle-capacity" type="number" min={1} step="any" className="input" required value={capacity} onChange={(e) => setCapacity(e.target.value)} /></div>
                <div><label className="label" htmlFor="vehicle-driver">Driver name</label><input id="vehicle-driver" className="input" value={driver} onChange={(e) => setDriver(e.target.value)} /></div>
                <div><label className="label" htmlFor="vehicle-driver-phone">Driver phone</label><input id="vehicle-driver-phone" className="input" value={driverPhone} onChange={(e) => setDriverPhone(e.target.value)} /></div>
                <div><label className="label" htmlFor="vehicle-produce">Supported produce (comma separated)</label><input id="vehicle-produce" className="input" value={produceTypes} onChange={(e) => setProduceTypes(e.target.value)} placeholder="Tomato, Banana" /></div>
                <label className="flex items-center gap-2 text-sm text-stone-700 sm:col-span-2"><input id="vehicle-refrigerated" type="checkbox" className="h-4 w-4 accent-forest-700" checked={refrigerated} onChange={(e) => setRefrigerated(e.target.checked)} />Refrigerated vehicle</label>
                <div className="sm:col-span-2"><button id="vehicle-submit" type="submit" className="btn-primary" disabled={vehicleBusy || loading}>{vehicleBusy ? "Registering…" : "Register vehicle"}</button></div>
              </form>
            </section>
          </div>

          <section aria-labelledby="provider-vehicles-title" className="mt-10">
            <h2 id="provider-vehicles-title" className="text-2xl text-forest-950">Your vehicles</h2>
            {overview.vehicles.length === 0 ? <div className="mt-4"><EmptyState title="No vehicles yet" hint="Register a vehicle to accept and assign transport bookings." /></div> : <div className="mt-4 grid gap-5 md:grid-cols-2 lg:grid-cols-3">{overview.vehicles.map((vehicle) => (
              <article key={vehicle.id} data-testid="provider-vehicle-card" className="card p-5">
                <div className="flex items-start justify-between gap-2"><h3 className="font-semibold text-forest-950">{vehicle.registration_number}</h3><StatusBadge status={vehicle.is_available ? "available" : "unavailable"} /></div>
                <p className="mt-1 text-sm capitalize text-stone-600">{vehicle.vehicle_type.replace(/_/g, " ")} · {num(vehicle.capacity_kg)} kg</p>
                <p className="mt-2 text-sm text-stone-600">{vehicle.driver_name || "Driver not provided"}{vehicle.driver_phone ? ` · ${vehicle.driver_phone}` : ""}</p>
                <p className="mt-1 text-xs text-stone-500">{vehicle.refrigerated ? "Refrigerated · " : ""}{vehicle.supported_produce_types.length ? vehicle.supported_produce_types.join(", ") : "Produce types not restricted"}</p>
                <div className="mt-4 flex flex-wrap gap-2"><button type="button" className="btn-secondary !py-2 text-xs" disabled={busyKey !== null} onClick={() => void toggleVehicle(vehicle)}>Mark {vehicle.is_available ? "unavailable" : "available"}</button><button type="button" className="btn-danger !py-2 text-xs" disabled={busyKey !== null} onClick={() => void removeVehicle(vehicle)}>Remove</button></div>
              </article>
            ))}</div>}
          </section>

          <section aria-labelledby="provider-transport-bookings-title" className="mt-10">
            <h2 id="provider-transport-bookings-title" className="text-2xl text-forest-950">Transport requests & delivery history</h2>
            <p className="mt-1 text-sm text-stone-600">Select a vehicle to accept directly into pickup assignment, or accept first and assign later.</p>
            {loading ? <Spinner label="Refreshing bookings…" /> : !bookings || bookings.items.length === 0 ? <div className="mt-4"><EmptyState title="No transport bookings yet" hint="Customer booking requests will appear here." /></div> : <div className="mt-4 space-y-4">{bookings.items.map((booking) => {
              const actions = actionsFor(booking);
              const eligibleVehicles = overview.vehicles.filter((vehicle) => vehicle.is_available && vehicle.capacity_kg >= booking.weight_kg);
              const currentTracking = tracking[booking.id];
              return (
                <article key={booking.id} data-testid="provider-transport-booking" className="card p-5">
                  <div className="flex flex-wrap items-center gap-2"><h3 className="text-lg font-semibold text-forest-950">Booking #{booking.id}</h3><StatusBadge status={booking.status} />{booking.is_demo && <DemoTag />}</div>
                  <p className="mt-2 text-sm text-stone-700">{booking.pickup_location} → {booking.drop_location}</p>
                  <p className="mt-1 text-sm text-stone-600">{booking.requester?.full_name ?? `Customer #${booking.requester_id}`}{booking.requester?.phone ? ` · ${booking.requester.phone}` : ""} · {num(booking.weight_kg)} kg · {num(booking.distance_km, 1)} km · {formatDate(booking.scheduled_date)}</p>
                  <p className="mt-1 text-sm font-semibold text-forest-950">Estimated trip cost: {inr(booking.estimated_cost, 2)}</p>
                  {booking.vehicle && <p className="mt-1 text-sm text-stone-600">Assigned vehicle: {booking.vehicle.registration_number}</p>}
                  {booking.cargo_description && <p className="mt-2 rounded-xl bg-cream-50 px-3 py-2 text-xs text-stone-600">{booking.cargo_description}</p>}
                  <p className="mt-2 text-xs text-stone-500">{booking.tracking_note}</p>
                  {actions.length > 0 && <div className="mt-4 rounded-xl border border-stone-200 bg-cream-50 p-3"><div className="grid gap-3 sm:grid-cols-2"><div><label className="label" htmlFor={`transport-vehicle-${booking.id}`}>Vehicle for this load</label><select id={`transport-vehicle-${booking.id}`} data-testid={`transport-vehicle-${booking.id}`} className="input" value={selectedVehicles[booking.id] ?? ""} onChange={(e) => setSelectedVehicles((current) => ({ ...current, [booking.id]: e.target.value }))}><option value="">No vehicle change</option>{eligibleVehicles.map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.registration_number} · {num(vehicle.capacity_kg)} kg</option>)}</select></div><div><label className="label" htmlFor={`transport-note-${booking.id}`}>Status note (optional)</label><input id={`transport-note-${booking.id}`} className="input" value={notes[booking.id] ?? ""} onChange={(e) => setNotes((current) => ({ ...current, [booking.id]: e.target.value }))} placeholder="Pickup, delay or delivery details" /></div></div><div className="mt-3 flex flex-wrap gap-2">{actions.map((action) => <button key={action} type="button" data-testid={`transport-action-${booking.id}-${action}`} className={`${action === "reject" || action === "cancel" ? "btn-danger" : "btn-primary"} !px-3 !py-2 text-xs`} disabled={busyKey !== null} onClick={() => void runAction(booking, action)}>{busyKey === `${booking.id}-${action}` ? "Updating…" : ACTION_LABELS[action]}</button>)}</div></div>}
                  <button type="button" className="btn-secondary mt-3 !py-2 text-xs" disabled={busyKey !== null} onClick={() => void toggleTracking(booking)}>{currentTracking ? "Hide status history" : "View status history"}</button>
                  {currentTracking && <ol className="mt-4 space-y-3 border-l-2 border-forest-200 pl-4">{currentTracking.events.map((event, index) => <li key={event.id ?? index} data-testid="transport-event" className="text-sm"><div className="flex flex-wrap items-center gap-2"><StatusBadge status={event.status} /><span className="text-xs text-stone-400">{formatDateTime(event.created_at)}</span></div><p className="mt-1 text-stone-700">{event.note}</p><p className="text-xs text-stone-400">Recorded by {event.actor}</p></li>)}</ol>}
                  <p className="mt-3 text-xs text-stone-400">Updated {formatDateTime(booking.updated_at)} · {booking.tracking_disclaimer}</p>
                </article>
              );
            })}</div>}
          </section>
        </>
      )}
    </div>
  );
}
