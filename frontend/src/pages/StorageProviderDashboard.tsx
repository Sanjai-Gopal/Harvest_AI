import { useCallback, useEffect, useState, type FormEvent } from "react";
import { DemoTag, EmptyState, ErrorBanner, PageHeader, Spinner, StatCard, StatusBadge } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import { errorMessage } from "../lib/api";
import { formatDate, formatDateTime, inr, num } from "../lib/format";
import { useI18n } from "../lib/i18n";
import {
  createStorageFacility,
  getStorageProviderOverview,
  listStorageBookings,
  updateStorageBookingStatus,
  updateStorageFacility,
  updateStorageProviderProfile,
  type StorageBooking,
  type StorageBookingActionName,
  type StorageFacility,
  type StorageFacilityType,
  type StorageProviderOverview,
} from "../lib/logistics";
import type { Paginated } from "../types";

function commaSeparated(value: string): string[] {
  return [...new Set(value.split(",").map((item) => item.trim()).filter(Boolean))];
}

function FacilityEditor({
  facility,
  values,
  busy,
  onChange,
  onSave,
  onClose,
}: {
  facility: StorageFacility;
  values: { available: string; price: string; active: boolean };
  busy: boolean;
  onChange: (values: { available: string; price: string; active: boolean }) => void;
  onSave: () => void;
  onClose: () => void;
}) {
  return (
    <form className="mt-4 rounded-xl border border-forest-200 bg-forest-50/50 p-4" onSubmit={(event) => { event.preventDefault(); onSave(); }} noValidate>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor={`facility-available-${facility.id}`}>Available capacity (tonnes)</label>
          <input id={`facility-available-${facility.id}`} type="number" min={0} max={facility.total_capacity_tonnes} step="any" required className="input" value={values.available} onChange={(event) => onChange({ ...values, available: event.target.value })} />
          <p className="mt-1 text-xs text-stone-500">Total capacity: {num(facility.total_capacity_tonnes, 2)} tonnes. Account for confirmed stock before reducing availability.</p>
        </div>
        <div>
          <label className="label" htmlFor={`facility-price-${facility.id}`}>Price (₹/tonne-month)</label>
          <input id={`facility-price-${facility.id}`} type="number" min={0.01} step="0.01" required className="input" value={values.price} onChange={(event) => onChange({ ...values, price: event.target.value })} />
        </div>
      </div>
      <label className="mt-3 flex cursor-pointer items-start gap-2 text-sm text-stone-700">
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-forest-700" checked={values.active} onChange={(event) => onChange({ ...values, active: event.target.checked })} />
        <span><span className="font-semibold">Active and accepting new bookings</span><span className="block text-xs text-stone-500">Inactive facilities remain in your records but are hidden from public discovery.</span></span>
      </label>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="submit" className="btn-primary !py-2 text-xs" disabled={busy}>{busy ? "Saving…" : "Save facility changes"}</button>
        <button type="button" className="btn-secondary !py-2 text-xs" disabled={busy} onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}

function ProviderStorageBookingCard({
  booking,
  note,
  busyKey,
  onNote,
  onAction,
}: {
  booking: StorageBooking;
  note: string;
  busyKey: string | null;
  onNote: (value: string) => void;
  onAction: (action: StorageBookingActionName) => void;
}) {
  const actions: { action: StorageBookingActionName; label: string; style: string }[] =
    booking.status === "requested"
      ? [{ action: "confirm", label: "Confirm & hold capacity", style: "btn-primary" }, { action: "reject", label: "Reject request", style: "btn-danger" }]
      : booking.status === "confirmed"
        ? [{ action: "check_in", label: "Check in produce", style: "btn-primary" }, { action: "cancel", label: "Cancel booking", style: "btn-danger" }]
        : booking.status === "checked_in"
          ? [{ action: "complete", label: "Complete & release capacity", style: "btn-primary" }, { action: "cancel", label: "Cancel booking", style: "btn-danger" }]
          : [];

  return (
    <article data-testid="provider-storage-booking" className="card p-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-semibold text-forest-950">Booking #{booking.id} · {booking.crop}</h3>
            <StatusBadge status={booking.status} />
            {booking.is_demo && <DemoTag />}
          </div>
          <p className="mt-1 text-sm text-stone-600">
            {booking.farmer?.full_name ?? `Farmer #${booking.farmer_id}`}{booking.farmer?.phone ? ` · ${booking.farmer.phone}` : ""} · {booking.facility?.name ?? `Facility #${booking.facility_id}`}
          </p>
          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <div><dt className="text-xs uppercase tracking-wide text-stone-500">Quantity</dt><dd className="font-semibold">{num(booking.quantity_tonnes, 2)} tonnes</dd></div>
            <div><dt className="text-xs uppercase tracking-wide text-stone-500">Storage period</dt><dd className="font-semibold">{formatDate(booking.start_date)} – {formatDate(booking.end_date)}</dd></div>
            <div><dt className="text-xs uppercase tracking-wide text-stone-500">Estimated value</dt><dd className="font-semibold">{inr(booking.total_cost, 2)}</dd></div>
          </dl>
          {booking.notes && <p className="mt-3 whitespace-pre-line rounded-xl bg-cream-50 px-3 py-2 text-xs text-stone-600">{booking.notes}</p>}
          <p className="mt-2 text-xs text-stone-400">Requested {formatDateTime(booking.created_at)} · Updated {formatDateTime(booking.updated_at)}</p>
        </div>
        {actions.length > 0 && (
          <div className="w-full shrink-0 rounded-xl border border-stone-200 bg-cream-50 p-3 lg:w-80">
            <label className="label" htmlFor={`provider-storage-note-${booking.id}`}>Action note (optional)</label>
            <textarea id={`provider-storage-note-${booking.id}`} className="input min-h-16" maxLength={1000} placeholder="Capacity, check-in or rejection details…" value={note} onChange={(event) => onNote(event.target.value)} />
            <div className="mt-3 flex flex-wrap gap-2">
              {actions.map(({ action, label, style }) => {
                const key = `${booking.id}-${action}`;
                return <button key={action} type="button" data-testid={`storage-action-${booking.id}-${action}`} className={`${style} !px-3 !py-2 text-xs`} disabled={busyKey !== null} onClick={() => onAction(action)}>{busyKey === key ? "Updating…" : label}</button>;
              })}
            </div>
            {booking.status === "requested" && <p className="mt-2 text-xs text-stone-500">Confirmation checks and reserves current facility capacity.</p>}
          </div>
        )}
      </div>
    </article>
  );
}

export default function StorageProviderDashboard() {
  const { user } = useAuth();
  const { t } = useI18n();
  const [overview, setOverview] = useState<StorageProviderOverview | null>(null);
  const [bookings, setBookings] = useState<Paginated<StorageBooking> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");

  const [company, setCompany] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [profileAddress, setProfileAddress] = useState("");
  const [profileDistrict, setProfileDistrict] = useState("");
  const [profileState, setProfileState] = useState("");
  const [serviceAreas, setServiceAreas] = useState("");
  const [profileBusy, setProfileBusy] = useState(false);

  const [facilityName, setFacilityName] = useState("");
  const [facilityType, setFacilityType] = useState<StorageFacilityType>("cold");
  const [facilityAddress, setFacilityAddress] = useState("");
  const [facilityDistrict, setFacilityDistrict] = useState("");
  const [facilityState, setFacilityState] = useState("");
  const [totalCapacity, setTotalCapacity] = useState("");
  const [facilityPrice, setFacilityPrice] = useState("");
  const [facilityCrops, setFacilityCrops] = useState("");
  const [temperature, setTemperature] = useState("");
  const [humidity, setHumidity] = useState("");
  const [facilityPhone, setFacilityPhone] = useState("");
  const [facilityBusy, setFacilityBusy] = useState(false);

  const [editingFacilityId, setEditingFacilityId] = useState<number | null>(null);
  const [facilityEdit, setFacilityEdit] = useState({ available: "", price: "", active: true });
  const [facilityEditBusy, setFacilityEditBusy] = useState(false);
  const [bookingNotes, setBookingNotes] = useState<Record<number, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const load = useCallback(async (populateForms = false) => {
    setLoading(true);
    setError("");
    try {
      const [nextOverview, nextBookings] = await Promise.all([
        getStorageProviderOverview(),
        listStorageBookings({ page: 1, page_size: 100 }),
      ]);
      setOverview(nextOverview);
      setBookings(nextBookings);
      if (populateForms) {
        const profile = nextOverview.profile;
        setCompany(profile.company_name);
        setContactPerson(profile.contact_person);
        setContactPhone(profile.contact_phone);
        setProfileAddress(profile.address);
        setProfileDistrict(profile.district);
        setProfileState(profile.state);
        setServiceAreas(profile.service_areas.join(", "));
        setFacilityDistrict(profile.district);
        setFacilityState(profile.state);
        setFacilityPhone(profile.contact_phone);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(true);
  }, [load]);

  async function submitProfile(event: FormEvent) {
    event.preventDefault();
    setActionError("");
    setNotice("");
    if (company.trim().length < 2) {
      setActionError("Company name must contain at least 2 characters.");
      return;
    }
    setProfileBusy(true);
    try {
      await updateStorageProviderProfile({
        company_name: company.trim(),
        contact_person: contactPerson.trim(),
        contact_phone: contactPhone.trim(),
        address: profileAddress.trim(),
        district: profileDistrict.trim(),
        state: profileState.trim(),
        service_areas: commaSeparated(serviceAreas),
      });
      setNotice("Storage provider profile saved.");
      await load(false);
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setProfileBusy(false);
    }
  }

  async function submitFacility(event: FormEvent) {
    event.preventDefault();
    setActionError("");
    setNotice("");
    const capacity = Number(totalCapacity);
    const price = Number(facilityPrice);
    if (facilityName.trim().length < 2) {
      setActionError("Facility name must contain at least 2 characters.");
      return;
    }
    if (!Number.isFinite(capacity) || capacity <= 0) {
      setActionError("Total facility capacity must be greater than 0 tonnes.");
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      setActionError("Facility price must be greater than 0 ₹ per tonne-month.");
      return;
    }
    setFacilityBusy(true);
    try {
      const created = await createStorageFacility({
        name: facilityName.trim(),
        facility_type: facilityType,
        address: facilityAddress.trim(),
        district: facilityDistrict.trim(),
        state: facilityState.trim(),
        total_capacity_tonnes: capacity,
        price_per_tonne_month: price,
        suitable_crops: commaSeparated(facilityCrops),
        temperature_range: temperature.trim(),
        humidity_range: humidity.trim(),
        contact_phone: facilityPhone.trim(),
      });
      setNotice(`Facility “${created.name}” created with ${num(created.total_capacity_tonnes, 2)} tonnes available.`);
      setFacilityName("");
      setFacilityAddress("");
      setTotalCapacity("");
      setFacilityPrice("");
      setFacilityCrops("");
      setTemperature("");
      setHumidity("");
      await load(false);
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setFacilityBusy(false);
    }
  }

  function openFacilityEditor(facility: StorageFacility) {
    if (editingFacilityId === facility.id) {
      setEditingFacilityId(null);
      return;
    }
    setEditingFacilityId(facility.id);
    setFacilityEdit({ available: String(facility.available_capacity_tonnes), price: String(facility.price_per_tonne_month), active: facility.is_active });
    setActionError("");
  }

  async function saveFacility(facility: StorageFacility) {
    const available = Number(facilityEdit.available);
    const price = Number(facilityEdit.price);
    setActionError("");
    setNotice("");
    if (!Number.isFinite(available) || available < 0 || available > facility.total_capacity_tonnes) {
      setActionError(`Available capacity must be between 0 and ${num(facility.total_capacity_tonnes, 2)} tonnes.`);
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      setActionError("Facility price must be greater than 0.");
      return;
    }
    setFacilityEditBusy(true);
    try {
      await updateStorageFacility(facility.id, { available_capacity_tonnes: available, price_per_tonne_month: price, is_active: facilityEdit.active });
      setNotice(`Facility “${facility.name}” updated.`);
      setEditingFacilityId(null);
      await load(false);
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setFacilityEditBusy(false);
    }
  }

  async function runBookingAction(booking: StorageBooking, action: StorageBookingActionName) {
    setBusyKey(`${booking.id}-${action}`);
    setActionError("");
    setNotice("");
    try {
      const updated = await updateStorageBookingStatus(booking.id, action, (bookingNotes[booking.id] ?? "").trim());
      setNotice(`Storage booking #${booking.id} is now ${updated.status.replace(/_/g, " ")}.`);
      setBookingNotes((current) => ({ ...current, [booking.id]: "" }));
      await load(false);
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader
        eyebrow={t("Storage provider workspace")}
        title={overview?.profile.company_name || `${t("Welcome")}, ${user?.full_name?.split(" ")[0] ?? t("provider")}`}
        subtitle={t("Maintain your provider profile and facilities, keep available capacity accurate, and advance real booking requests through confirmation, check-in and completion.")}
        actions={<button type="button" className="btn-secondary" disabled={loading} onClick={() => void load(false)}>{loading ? t("Refreshing…") : t("Refresh")}</button>}
      />

      {notice && <p role="status" className="mb-5 rounded-xl border border-forest-200 bg-forest-50 px-4 py-3 text-sm text-forest-800">{notice}</p>}
      {actionError && <div className="mb-5"><ErrorBanner message={actionError} /></div>}

      {loading && !overview ? <Spinner label="Loading storage provider dashboard…" /> : error || !overview ? (
        <ErrorBanner message={error || "Could not load the storage provider overview."} onRetry={() => void load(true)} />
      ) : (
        <>
          <section aria-label={t("Storage provider summary")} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label={t("Facilities")} value={overview.summary.facilities} hint={`${overview.summary.active_facilities} ${t("active")}`} />
            <StatCard label={t("Available capacity")} value={`${num(overview.summary.available_capacity_tonnes, 2)} t`} hint={`${num(overview.summary.occupied_capacity_tonnes, 2)} t ${t("occupied")} · ${num(overview.summary.utilization_pct, 1)}% ${t("utilized")}`} />
            <StatCard label={t("Booking pipeline")} value={overview.summary.bookings} hint={`${overview.summary.pending_requests} ${t("pending")} · ${overview.summary.checked_in_bookings} ${t("checked in")}`} />
            <StatCard label={t("Booked value")} value={inr(overview.summary.booked_value, 2)} hint={`${inr(overview.summary.completed_value, 2)} ${t("completed")} · ${t("estimates, not settled payments")}`} />
          </section>
          <p className="mt-3 text-xs text-stone-500">{overview.note}</p>

          <div className="mt-8 grid gap-6 xl:grid-cols-2">
            <section aria-labelledby="storage-profile-title" className="card p-5 sm:p-6">
              <div className="flex flex-wrap items-center gap-2"><h2 id="storage-profile-title" className="text-xl text-forest-950">Provider profile</h2>{overview.profile.is_verified && <span className="chip bg-forest-100 text-forest-800">Verified</span>}{!overview.profile.is_active && <StatusBadge status="inactive" />}</div>
              <p className="mt-1 text-sm text-stone-600">These details appear with your facilities. Verification is managed by the platform.</p>
              <form className="mt-5 grid gap-4 sm:grid-cols-2" onSubmit={submitProfile} noValidate>
                <div>
                  <label className="label" htmlFor="storage-company">Company name</label>
                  <input id="storage-company" className="input" required minLength={2} value={company} onChange={(event) => setCompany(event.target.value)} />
                </div>
                <div>
                  <label className="label" htmlFor="storage-contact-person">Contact person</label>
                  <input id="storage-contact-person" className="input" value={contactPerson} onChange={(event) => setContactPerson(event.target.value)} />
                </div>
                <div>
                  <label className="label" htmlFor="storage-contact-phone">Contact phone</label>
                  <input id="storage-contact-phone" type="tel" className="input" value={contactPhone} onChange={(event) => setContactPhone(event.target.value)} />
                </div>
                <div>
                  <label className="label" htmlFor="storage-service-areas">Service areas (comma separated)</label>
                  <input id="storage-service-areas" className="input" placeholder="Thanjavur, Trichy" value={serviceAreas} onChange={(event) => setServiceAreas(event.target.value)} />
                </div>
                <div className="sm:col-span-2">
                  <label className="label" htmlFor="storage-profile-address">Address</label>
                  <input id="storage-profile-address" className="input" value={profileAddress} onChange={(event) => setProfileAddress(event.target.value)} />
                </div>
                <div>
                  <label className="label" htmlFor="storage-profile-district">District</label>
                  <input id="storage-profile-district" className="input" value={profileDistrict} onChange={(event) => setProfileDistrict(event.target.value)} />
                </div>
                <div>
                  <label className="label" htmlFor="storage-profile-state">State</label>
                  <input id="storage-profile-state" className="input" value={profileState} onChange={(event) => setProfileState(event.target.value)} />
                </div>
                <div className="sm:col-span-2">
                  <button id="storage-profile-submit" type="submit" className="btn-primary" disabled={profileBusy || loading}>{profileBusy ? "Saving profile…" : "Save provider profile"}</button>
                </div>
              </form>
            </section>

            <section aria-labelledby="new-facility-title" className="card p-5 sm:p-6">
              <h2 id="new-facility-title" className="text-xl text-forest-950">Add a storage facility</h2>
              <p className="mt-1 text-sm text-stone-600">New facilities start active with their full capacity available. Leave suitable crops blank to use crop storage-type compatibility rules.</p>
              <form className="mt-5 grid gap-4 sm:grid-cols-2" onSubmit={submitFacility} noValidate>
                <div>
                  <label className="label" htmlFor="facility-name">Facility name</label>
                  <input id="facility-name" className="input" required minLength={2} placeholder="e.g. Cauvery Cold Room" value={facilityName} onChange={(event) => setFacilityName(event.target.value)} />
                </div>
                <div>
                  <label className="label" htmlFor="facility-type">Facility type</label>
                  <select id="facility-type" className="input" value={facilityType} onChange={(event) => setFacilityType(event.target.value as StorageFacilityType)}>
                    <option value="cold">Cold storage</option><option value="dry">Dry warehouse</option><option value="controlled_atmosphere">Controlled atmosphere</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="label" htmlFor="facility-address">Address</label>
                  <input id="facility-address" className="input" value={facilityAddress} onChange={(event) => setFacilityAddress(event.target.value)} />
                </div>
                <div>
                  <label className="label" htmlFor="facility-district">District</label>
                  <input id="facility-district" className="input" value={facilityDistrict} onChange={(event) => setFacilityDistrict(event.target.value)} />
                </div>
                <div>
                  <label className="label" htmlFor="facility-state">State</label>
                  <input id="facility-state" className="input" value={facilityState} onChange={(event) => setFacilityState(event.target.value)} />
                </div>
                <div>
                  <label className="label" htmlFor="facility-total-capacity">Total capacity (tonnes)</label>
                  <input id="facility-total-capacity" type="number" min={0.001} step="any" required className="input" value={totalCapacity} onChange={(event) => setTotalCapacity(event.target.value)} />
                </div>
                <div>
                  <label className="label" htmlFor="facility-price">Price (₹/tonne-month)</label>
                  <input id="facility-price" type="number" min={0.01} step="0.01" required className="input" value={facilityPrice} onChange={(event) => setFacilityPrice(event.target.value)} />
                </div>
                <div className="sm:col-span-2">
                  <label className="label" htmlFor="facility-crops">Suitable crops (comma separated, optional)</label>
                  <input id="facility-crops" className="input" placeholder="Tomato, Banana, Onion" value={facilityCrops} onChange={(event) => setFacilityCrops(event.target.value)} />
                </div>
                <div>
                  <label className="label" htmlFor="facility-temperature">Temperature range (optional)</label>
                  <input id="facility-temperature" className="input" placeholder="e.g. 2–8 °C" value={temperature} onChange={(event) => setTemperature(event.target.value)} />
                </div>
                <div>
                  <label className="label" htmlFor="facility-humidity">Humidity range (optional)</label>
                  <input id="facility-humidity" className="input" placeholder="e.g. 85–95%" value={humidity} onChange={(event) => setHumidity(event.target.value)} />
                </div>
                <div className="sm:col-span-2">
                  <label className="label" htmlFor="facility-phone">Facility contact phone (optional)</label>
                  <input id="facility-phone" type="tel" className="input" value={facilityPhone} onChange={(event) => setFacilityPhone(event.target.value)} />
                </div>
                <div className="sm:col-span-2">
                  <button id="facility-submit" type="submit" className="btn-primary" disabled={facilityBusy || loading}>{facilityBusy ? "Creating facility…" : "Create facility"}</button>
                </div>
              </form>
            </section>
          </div>

          <section aria-labelledby="provider-facilities-title" className="mt-10">
            <h2 id="provider-facilities-title" className="text-2xl text-forest-950">Your facilities</h2>
            <p className="mt-1 text-sm text-stone-600">Update availability after physical stock movements and keep listed prices current.</p>
            {overview.facilities.length === 0 ? <div className="mt-4"><EmptyState title="No facilities yet" hint="Use the Add a storage facility form above to publish your first facility." /></div> : (
              <div className="mt-4 grid gap-5 lg:grid-cols-2">
                {overview.facilities.map((facility) => (
                  <article key={facility.id} data-testid="provider-facility-card" className="card p-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div><h3 className="text-lg font-semibold text-forest-950">{facility.name}</h3><p className="mt-1 text-sm capitalize text-stone-600">{facility.facility_type.replace(/_/g, " ")} · {[facility.district, facility.state].filter(Boolean).join(", ")}</p></div>
                      <div className="flex flex-wrap gap-1.5"><StatusBadge status={facility.is_active ? "active" : "inactive"} />{facility.is_demo && <DemoTag />}</div>
                    </div>
                    <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
                      <div><dt className="text-xs text-stone-500">Available</dt><dd data-testid={`facility-capacity-${facility.id}`} className="mt-1 font-semibold">{num(facility.available_capacity_tonnes, 2)} t</dd></div>
                      <div><dt className="text-xs text-stone-500">Occupied</dt><dd className="mt-1 font-semibold">{num(facility.occupied_capacity_tonnes, 2)} t</dd></div>
                      <div><dt className="text-xs text-stone-500">Price</dt><dd className="mt-1 font-semibold">{inr(facility.price_per_tonne_month, 2)}</dd></div>
                    </dl>
                    <p className="mt-2 text-xs text-stone-500">Total {num(facility.total_capacity_tonnes, 2)} tonnes · {num(facility.utilization_pct, 1)}% utilized · {facility.suitable_crops.length ? facility.suitable_crops.join(", ") : "Crop list not restricted"}</p>
                    <button type="button" className="btn-secondary mt-4 !py-2 text-xs" aria-expanded={editingFacilityId === facility.id} onClick={() => openFacilityEditor(facility)}>{editingFacilityId === facility.id ? "Close editor" : "Edit capacity, price & status"}</button>
                    {editingFacilityId === facility.id && <FacilityEditor facility={facility} values={facilityEdit} busy={facilityEditBusy} onChange={setFacilityEdit} onSave={() => void saveFacility(facility)} onClose={() => setEditingFacilityId(null)} />}
                  </article>
                ))}
              </div>
            )}
          </section>

          <section aria-labelledby="provider-storage-bookings-title" className="mt-10">
            <h2 id="provider-storage-bookings-title" className="text-2xl text-forest-950">Storage booking requests & history</h2>
            <p className="mt-1 text-sm text-stone-600">Actions follow the validated booking lifecycle. Notes are appended to the booking record.</p>
            <div className="mt-4">
              {loading ? <Spinner label="Refreshing storage bookings…" /> : !bookings || bookings.items.length === 0 ? <EmptyState title="No storage bookings yet" hint="Farmer and FPO requests for your facilities will appear here." /> : (
                <div className="space-y-4">{bookings.items.map((booking) => <ProviderStorageBookingCard key={booking.id} booking={booking} note={bookingNotes[booking.id] ?? ""} busyKey={busyKey} onNote={(value) => setBookingNotes((current) => ({ ...current, [booking.id]: value }))} onAction={(action) => void runBookingAction(booking, action)} />)}</div>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
