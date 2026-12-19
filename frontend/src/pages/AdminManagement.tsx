import { useCallback, useEffect, useState } from "react";
import { api, errorMessage, qs } from "../lib/api";
import { formatDate, formatDateTime, inr, num } from "../lib/format";
import { DemoTag, EmptyState, ErrorBanner, Spinner, StatCard, StatusBadge } from "../components/ui";
import type { Order, Paginated, User } from "../types";
import type { StorageBooking, StorageFacility, TransportBooking, TransportProvider } from "../lib/logistics";

export type AdminSection = "users" | "logistics" | "analytics" | "settings" | "audit";

interface Setting {
  id: number;
  key: string;
  value: string;
  description: string;
  updated_at: string | null;
}
interface AuditEntry {
  id: number;
  action: string;
  entity_type: string;
  entity_id: string;
  detail: string;
  ip_address: string;
  actor: string;
  actor_role: string;
  created_at: string | null;
}
interface Analytics {
  generated_at: string;
  demand: {
    purchase_requests: number;
    demo_requests: number;
    live_requests: number;
    status_counts: Record<string, number>;
    orders: number;
    demo_orders: number;
    live_orders: number;
    order_status_counts: Record<string, number>;
    top_requested_crops: { crop: string; requests: number; requested_quantity: number; unit: string }[];
    top_ordered_crops: { crop: string; ordered_quantity: number; unit: string; orders: number }[];
  };
  surplus: { total_alerts: number; active_alerts: number; claimed_alerts: number; demo_alerts: number; live_alerts: number; quantity_at_risk: number; discounted_value_at_risk: number };
  storage: { facilities: number; active_facilities: number; total_capacity_tonnes: number; available_capacity_tonnes: number; occupied_capacity_tonnes: number; utilization_pct: number; bookings: number; demo_bookings: number; live_bookings: number; status_counts: Record<string, number>; booked_value: number };
  transport: { providers: number; active_providers: number; vehicles: number; available_vehicles: number; refrigerated_vehicles: number; bookings: number; demo_bookings: number; live_bookings: number; status_counts: Record<string, number>; delivered_value: number };
  booking_statistics: { storage_bookings: number; transport_bookings: number; total_bookings: number; pending_storage_requests: number; pending_transport_requests: number };
  provenance_note: string;
}

function Notice({ children }: { children: string }) {
  return <p role="status" className="mb-4 rounded-xl border border-forest-200 bg-forest-50 px-4 py-3 text-sm text-forest-800">{children}</p>;
}

function UsersAdmin() {
  const [data, setData] = useState<Paginated<User> | null>(null);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { setData(await api<Paginated<User>>(`/admin/users${qs({ q: search, page_size: 50 })}`)); }
    catch (err) { setError(errorMessage(err)); }
    finally { setLoading(false); }
  }, [search]);
  useEffect(() => { void load(); }, [load]);
  async function update(user: User, payload: { is_active?: boolean; is_verified?: boolean; role?: string }) {
    setBusy(user.id); setError(""); setNotice("");
    try {
      const updated = await api<User>(`/admin/users/${user.id}`, { method: "PATCH", body: payload });
      setNotice(`${updated.full_name} updated. Existing tokens are rejected when an account is deactivated.`);
      await load();
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusy(null); }
  }
  return (
    <section aria-label="User management" className="card p-5">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-2xl text-forest-950">User management</h2><p className="text-sm text-stone-600">Activation, verification and role changes are admin-only and audited.</p></div><form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setSearch(query.trim()); }}><label className="sr-only" htmlFor="admin-user-search">Search users</label><input id="admin-user-search" className="input !py-2" placeholder="Name or email" value={query} onChange={(e) => setQuery(e.target.value)} /><button className="btn-secondary !py-2" type="submit">Search</button></form></div>
      {notice && <div className="mt-4"><Notice>{notice}</Notice></div>}
      {error && <div className="mt-4"><ErrorBanner message={error} onRetry={() => void load()} /></div>}
      {loading ? <Spinner label="Loading users…" /> : data && data.items.length === 0 ? <EmptyState title="No users found" /> : data ? <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[800px] text-left text-sm"><thead className="border-b border-stone-200 text-xs uppercase text-stone-500"><tr><th className="py-2 pr-3">User</th><th className="py-2 pr-3">Role</th><th className="py-2 pr-3">Status</th><th className="py-2 pr-3">Verified</th><th className="py-2">Actions</th></tr></thead><tbody className="divide-y divide-stone-100">{data.items.map((user) => <tr key={user.id}><td className="py-3 pr-3"><p className="font-semibold text-forest-950">{user.full_name}</p><p className="text-xs text-stone-500">{user.email}</p></td><td className="py-3 pr-3"><label className="sr-only" htmlFor={`admin-role-${user.id}`}>Role for {user.full_name}</label><select id={`admin-role-${user.id}`} className="input !py-1.5 text-xs" value={user.role} disabled={busy === user.id} onChange={(e) => void update(user, { role: e.target.value })}>{["farmer","fpo_admin","buyer","wholesaler","retailer","processor","storage_provider","transport_provider","admin"].map((role) => <option key={role} value={role}>{role.replace(/_/g," ")}</option>)}</select></td><td className="py-3 pr-3"><StatusBadge status={user.is_active ? "active" : "inactive"} /></td><td className="py-3 pr-3">{user.is_verified ? "Yes" : "No"}</td><td className="py-3"><div className="flex flex-wrap gap-2"><button type="button" className="btn-secondary !px-2 !py-1 text-xs" disabled={busy === user.id} onClick={() => void update(user, { is_active: !user.is_active })}>{user.is_active ? "Deactivate" : "Activate"}</button><button type="button" className="btn-secondary !px-2 !py-1 text-xs" disabled={busy === user.id} onClick={() => void update(user, { is_verified: !user.is_verified })}>{user.is_verified ? "Unverify" : "Verify"}</button></div></td></tr>)}</tbody></table></div> : null}
    </section>
  );
}

function LogisticsAdmin() {
  const [facilities, setFacilities] = useState<StorageFacility[]>([]);
  const [providers, setProviders] = useState<TransportProvider[]>([]);
  const [storageBookings, setStorageBookings] = useState<StorageBooking[]>([]);
  const [transportBookings, setTransportBookings] = useState<TransportBooking[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [f, p, sb, tb, o] = await Promise.all([
        api<Paginated<StorageFacility>>("/admin/storage/facilities?page_size=30"),
        api<Paginated<TransportProvider>>("/admin/transport/providers?page_size=30"),
        api<Paginated<StorageBooking>>("/admin/storage/bookings?page_size=10"),
        api<Paginated<TransportBooking>>("/admin/transport/bookings?page_size=10"),
        api<Paginated<Order>>("/admin/orders?page_size=10"),
      ]);
      setFacilities(f.items); setProviders(p.items); setStorageBookings(sb.items); setTransportBookings(tb.items); setOrders(o.items);
    } catch (err) { setError(errorMessage(err)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function patch(path: string, body: unknown, key: string) {
    setBusy(key); setError(""); setNotice("");
    try { await api(path, { method: "PATCH", body }); setNotice("Administrative change saved and audited."); await load(); }
    catch (err) { setError(errorMessage(err)); }
    finally { setBusy(""); }
  }
  async function cancelOrder(order: Order) {
    if (!window.confirm(`Cancel ${order.order_number}? Reserved stock will be released where applicable.`)) return;
    setBusy(`order-${order.id}`); setError("");
    try { await api(`/orders/${order.id}/cancel`, { method: "POST", body: { reason: "Cancelled by platform administrator" } }); setNotice(`${order.order_number} cancelled.`); await load(); }
    catch (err) { setError(errorMessage(err)); }
    finally { setBusy(""); }
  }
  if (loading) return <Spinner label="Loading logistics administration…" />;
  return <div className="space-y-6">{notice && <Notice>{notice}</Notice>}{error && <ErrorBanner message={error} onRetry={() => void load()} />}
    <section aria-label="Storage facility administration" className="card p-5"><h2 className="text-2xl text-forest-950">Storage facilities</h2>{facilities.length === 0 ? <EmptyState title="No facilities" /> : <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[700px] text-left text-sm"><thead className="border-b text-xs uppercase text-stone-500"><tr><th className="py-2 pr-3">Facility</th><th className="py-2 pr-3">Capacity</th><th className="py-2 pr-3">Status</th><th className="py-2">Admin actions</th></tr></thead><tbody className="divide-y divide-stone-100">{facilities.map((f) => <tr key={f.id}><td className="py-3 pr-3"><span className="font-semibold">{f.name}</span>{f.is_demo && <DemoTag />}<p className="text-xs text-stone-500">{f.district} · {f.provider?.company_name}</p></td><td className="py-3 pr-3">{num(f.available_capacity_tonnes,2)} / {num(f.total_capacity_tonnes,2)} t</td><td className="py-3 pr-3"><StatusBadge status={f.is_active ? "active" : "inactive"} /> {f.is_verified && <span className="text-xs text-forest-700">Verified</span>}</td><td className="py-3"><div className="flex gap-2"><button className="btn-secondary !px-2 !py-1 text-xs" disabled={busy !== ""} onClick={() => void patch(`/admin/storage/facilities/${f.id}`, { is_active: !f.is_active }, `facility-${f.id}`)}>{f.is_active ? "Deactivate" : "Activate"}</button><button className="btn-secondary !px-2 !py-1 text-xs" disabled={busy !== ""} onClick={() => void patch(`/admin/storage/facilities/${f.id}`, { is_verified: !f.is_verified }, `facility-${f.id}`)}>{f.is_verified ? "Unverify" : "Verify"}</button></div></td></tr>)}</tbody></table></div>}</section>
    <section aria-label="Transport provider administration" className="card p-5"><h2 className="text-2xl text-forest-950">Transport providers</h2>{providers.length === 0 ? <EmptyState title="No providers" /> : <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[650px] text-left text-sm"><thead className="border-b text-xs uppercase text-stone-500"><tr><th className="py-2 pr-3">Provider</th><th className="py-2 pr-3">Pricing</th><th className="py-2 pr-3">Status</th><th className="py-2">Admin actions</th></tr></thead><tbody className="divide-y divide-stone-100">{providers.map((p) => <tr key={p.id}><td className="py-3 pr-3"><span className="font-semibold">{p.company_name}</span>{p.is_demo && <DemoTag />}<p className="text-xs text-stone-500">{p.service_areas.join(", ")}</p></td><td className="py-3 pr-3">{inr(p.base_rate_per_km,2)}/km · min {inr(p.min_charge)}</td><td className="py-3 pr-3"><StatusBadge status={p.is_active ? "active" : "inactive"} /> {p.is_verified && <span className="text-xs text-forest-700">Verified</span>}</td><td className="py-3"><div className="flex gap-2"><button className="btn-secondary !px-2 !py-1 text-xs" disabled={busy !== ""} onClick={() => void patch(`/admin/transport/providers/${p.id}`, { is_active: !p.is_active }, `provider-${p.id}`)}>{p.is_active ? "Deactivate" : "Activate"}</button><button className="btn-secondary !px-2 !py-1 text-xs" disabled={busy !== ""} onClick={() => void patch(`/admin/transport/providers/${p.id}`, { is_verified: !p.is_verified }, `provider-${p.id}`)}>{p.is_verified ? "Unverify" : "Verify"}</button></div></td></tr>)}</tbody></table></div>}</section>
    <div className="grid gap-6 lg:grid-cols-2"><section aria-label="Storage booking administration" className="card p-5"><h2 className="text-xl text-forest-950">Recent storage bookings</h2>{storageBookings.length === 0 ? <EmptyState title="No storage bookings" /> : <ul className="mt-3 divide-y divide-stone-100">{storageBookings.map((b) => <li key={b.id} className="py-3 text-sm"><div className="flex flex-wrap gap-2"><span className="font-semibold">#{b.id} {b.crop}</span><StatusBadge status={b.status} />{b.is_demo && <DemoTag />}</div><p className="text-stone-600">{b.facility?.name} · {num(b.quantity_tonnes,2)} t · {formatDate(b.start_date)}</p></li>)}</ul>}</section><section aria-label="Transport booking administration" className="card p-5"><h2 className="text-xl text-forest-950">Recent transport bookings</h2>{transportBookings.length === 0 ? <EmptyState title="No transport bookings" /> : <ul className="mt-3 divide-y divide-stone-100">{transportBookings.map((b) => <li key={b.id} className="py-3 text-sm"><div className="flex flex-wrap gap-2"><span className="font-semibold">#{b.id} {b.provider?.company_name}</span><StatusBadge status={b.status} />{b.is_demo && <DemoTag />}</div><p className="text-stone-600">{b.pickup_location} → {b.drop_location}</p></li>)}</ul>}</section></div>
    <section aria-label="Order administration" className="card p-5"><h2 className="text-2xl text-forest-950">Order administration</h2>{orders.length === 0 ? <EmptyState title="No orders" /> : <ul className="mt-3 divide-y divide-stone-100">{orders.map((order) => <li key={order.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"><div><div className="flex flex-wrap gap-2"><span className="font-mono font-semibold">{order.order_number}</span><StatusBadge status={order.status} />{order.is_demo && <DemoTag />}</div><p className="text-stone-600">{order.farmer?.full_name} → {order.buyer?.full_name} · {inr(order.total_amount,2)}</p></div>{["pending","accepted","confirmed"].includes(order.status) && <button className="btn-danger !px-3 !py-1.5 text-xs" disabled={busy !== ""} onClick={() => void cancelOrder(order)}>Cancel order</button>}</li>)}</ul>}</section>
  </div>;
}

function AnalyticsAdmin() {
  const [data, setData] = useState<Analytics | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => { setLoading(true); setError(""); try { setData(await api<Analytics>("/admin/analytics")); } catch (err) { setError(errorMessage(err)); } finally { setLoading(false); } }, []);
  useEffect(() => { void load(); }, [load]);
  if (loading) return <Spinner label="Computing database analytics…" />;
  if (error || !data) return <ErrorBanner message={error || "Analytics unavailable"} onRetry={() => void load()} />;
  const hasDemoDemand = data.demand.demo_requests > 0 || data.demand.demo_orders > 0;
  const demandHint = hasDemoDemand
    ? `${data.demand.live_requests} live · ${data.demand.demo_requests} demo requests · ${data.demand.live_orders} live · ${data.demand.demo_orders} demo orders`
    : `${data.demand.purchase_requests} requests · ${data.demand.orders} orders`;
  return <div className="space-y-6"><section aria-label="Platform analytics" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"><StatCard label="Demand" value={data.demand.purchase_requests} hint={demandHint} /><StatCard label="Surplus" value={data.surplus.active_alerts} hint={`${num(data.surplus.quantity_at_risk,1)} units at risk · ${data.surplus.claimed_alerts} claimed`} /><StatCard label="Storage utilization" value={`${num(data.storage.utilization_pct,1)}%`} hint={`${num(data.storage.occupied_capacity_tonnes,2)} / ${num(data.storage.total_capacity_tonnes,2)} t occupied`} /><StatCard label="Transport utilization" value={`${data.transport.available_vehicles} / ${data.transport.vehicles}`} hint={`vehicles available · ${data.transport.bookings} bookings`} /></section><section className="grid gap-6 lg:grid-cols-2"><div className="card p-5"><h2 className="text-xl text-forest-950">Top requested crops</h2><ul className="mt-3 divide-y divide-stone-100">{data.demand.top_requested_crops.map((row) => <li key={row.crop} className="flex justify-between py-2 text-sm"><span>{row.crop}</span><span>{num(row.requested_quantity,2)} {row.unit} · {row.requests} requests</span></li>)}</ul></div><div className="card p-5"><h2 className="text-xl text-forest-950">Booking statistics</h2><dl className="mt-3 space-y-2 text-sm"><div className="flex justify-between"><dt>Total storage / transport bookings</dt><dd>{data.booking_statistics.storage_bookings} / {data.booking_statistics.transport_bookings}</dd></div><div className="flex justify-between"><dt>Pending storage / transport requests</dt><dd>{data.booking_statistics.pending_storage_requests} / {data.booking_statistics.pending_transport_requests}</dd></div><div className="flex justify-between"><dt>Storage booked estimate</dt><dd>{inr(data.storage.booked_value,2)}</dd></div><div className="flex justify-between"><dt>Transport delivered estimate</dt><dd>{inr(data.transport.delivered_value,2)}</dd></div></dl></div></section><p className="text-xs leading-relaxed text-stone-500">{data.provenance_note} Generated {formatDateTime(data.generated_at)}.</p></div>;
}

function SettingsAdmin() {
  const [items, setItems] = useState<Setting[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const load = useCallback(async () => { setLoading(true); setError(""); try { const result = await api<{ items: Setting[] }>("/admin/settings"); setItems(result.items); setValues(Object.fromEntries(result.items.map((item) => [item.key, item.value]))); } catch (err) { setError(errorMessage(err)); } finally { setLoading(false); } }, []);
  useEffect(() => { void load(); }, [load]);
  async function save(key: string) { setBusy(key); setError(""); try { await api<Setting>(`/admin/settings/${key}`, { method: "PATCH", body: { value: values[key] ?? "" } }); setNotice(`${key} saved and audited.`); await load(); } catch (err) { setError(errorMessage(err)); } finally { setBusy(""); } }
  if (loading) return <Spinner label="Loading system settings…" />;
  return <section aria-label="System settings" className="card p-5"><h2 className="text-2xl text-forest-950">System settings</h2><p className="mt-1 text-sm text-stone-600">Changes are persisted and audited. Some settings are configuration notices rather than dynamic feature switches.</p>{notice && <div className="mt-4"><Notice>{notice}</Notice></div>}{error && <div className="mt-4"><ErrorBanner message={error} onRetry={() => void load()} /></div>}<div className="mt-4 space-y-4">{items.map((item) => <div key={item.key} className="grid gap-2 border-b border-stone-100 pb-4 sm:grid-cols-[1fr_2fr_auto] sm:items-end"><div><label className="label" htmlFor={`setting-${item.key}`}>{item.key}</label><p className="text-xs text-stone-500">{item.description}</p></div><input id={`setting-${item.key}`} className="input" value={values[item.key] ?? ""} onChange={(e) => setValues((current) => ({ ...current, [item.key]: e.target.value }))} /><button type="button" className="btn-secondary !py-2" disabled={busy !== ""} onClick={() => void save(item.key)}>{busy === item.key ? "Saving…" : "Save"}</button></div>)}</div></section>;
}

function AuditAdmin() {
  const [data, setData] = useState<Paginated<AuditEntry> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => { setLoading(true); setError(""); try { setData(await api<Paginated<AuditEntry>>("/admin/audit-logs?page_size=100")); } catch (err) { setError(errorMessage(err)); } finally { setLoading(false); } }, []);
  useEffect(() => { void load(); }, [load]);
  if (loading) return <Spinner label="Loading audit logs…" />;
  if (error) return <ErrorBanner message={error} onRetry={() => void load()} />;
  return <section aria-label="Full audit log" className="card p-5"><h2 className="text-2xl text-forest-950">Audit log</h2><p className="text-sm text-stone-600">Latest {data?.items.length ?? 0} persisted events, including administrative writes.</p>{data && <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[800px] text-left text-sm"><thead className="border-b text-xs uppercase text-stone-500"><tr><th className="py-2 pr-3">When</th><th className="py-2 pr-3">Actor</th><th className="py-2 pr-3">Action</th><th className="py-2 pr-3">Entity</th><th className="py-2">Detail</th></tr></thead><tbody className="divide-y divide-stone-100">{data.items.map((entry) => <tr key={entry.id}><td className="whitespace-nowrap py-2 pr-3 text-xs text-stone-500">{formatDateTime(entry.created_at)}</td><td className="py-2 pr-3">{entry.actor}<span className="block text-xs text-stone-400">{entry.actor_role}</span></td><td className="py-2 pr-3 font-mono text-xs">{entry.action}</td><td className="py-2 pr-3 text-xs">{entry.entity_type} #{entry.entity_id}</td><td className="py-2 text-stone-600">{entry.detail || "—"}</td></tr>)}</tbody></table></div>}</section>;
}

export default function AdminManagement({ section }: { section: AdminSection }) {
  if (section === "users") return <UsersAdmin />;
  if (section === "logistics") return <LogisticsAdmin />;
  if (section === "analytics") return <AnalyticsAdmin />;
  if (section === "settings") return <SettingsAdmin />;
  return <AuditAdmin />;
}
