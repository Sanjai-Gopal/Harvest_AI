import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "../lib/api";
import { formatDateTime, inr, num } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { DemoTag, EmptyState, ErrorBanner, PageHeader, Spinner, StatCard, StatusBadge } from "../components/ui";
import type { AdminOverview } from "../types";
import AdminManagement, { type AdminSection } from "./AdminManagement";

export default function AdminDashboard() {
  const { t } = useI18n();
  const [data, setData] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [section, setSection] = useState<"overview" | AdminSection>("overview");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await api<AdminOverview>("/admin/overview"));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader
        eyebrow={t("Platform administration")}
        title={t("Activity overview")}
        subtitle={t("Read-only snapshot of persisted users, listings, requests, orders and audit activity. Counts come directly from the database — nothing here is estimated or inflated into spoilage-saved claims.")}
        actions={
          <button type="button" className="btn-secondary" onClick={() => void load()} disabled={loading}>
            {t("Refresh")}
          </button>
        }
      />

      {data && (
        data.demo_data_enabled ||
        data.counts.demo_listings > 0 ||
        data.counts.demo_orders > 0 ||
        data.counts.synthetic_price_records > 0
      ) && (
        <div className="flex flex-wrap items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm text-amber-900">
          <DemoTag label="Seeded demo data" />
          <p className="max-w-4xl flex-1 leading-relaxed">
            Records flagged <span className="font-semibold">Demo</span> are seeded examples and are counted separately from activity
            created through the application.
          </p>
        </div>
      )}

      <nav aria-label={t("Admin sections")} className="mt-6 flex flex-wrap gap-2">
        {([
          ["overview", t("Overview")],
          ["users", t("Users")],
          ["logistics", t("Logistics & orders")],
          ["analytics", t("Analytics")],
          ["settings", t("Settings")],
          ["audit", t("Audit log")],
        ] as const).map(([value, label]) => (
          <button key={value} type="button" className={section === value ? "btn-primary !py-2 text-xs" : "btn-secondary !py-2 text-xs"} aria-pressed={section === value} onClick={() => setSection(value)}>
            {label}
          </button>
        ))}
      </nav>

      {section !== "overview" ? (
        <div className="mt-6"><AdminManagement section={section} /></div>
      ) : loading ? (
        <Spinner label="Loading platform activity…" />
      ) : error || !data ? (
        <div className="mt-6">
          <ErrorBanner message={error || "Could not load the admin overview."} onRetry={() => void load()} />
        </div>
      ) : (
        <>
          <section aria-label="Platform counts" className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Registered users" value={data.counts.users} hint={`${data.counts.active_users} active accounts`} />
            <StatCard label="Farmers / buyers" value={`${data.counts.farmers} / ${data.counts.buyers}`} hint="Based on assigned account roles" />
            <StatCard
              label="Listings"
              value={data.counts.listings}
              hint={`${data.counts.active_listings} available${data.counts.demo_listings > 0 ? ` · ${data.counts.demo_listings} demo` : ""}`}
            />
            <StatCard
              label="Purchase requests"
              value={data.counts.purchase_requests}
              hint={`${data.counts.pending_requests} awaiting farmer response`}
            />
            <StatCard
              label="Orders"
              value={data.counts.orders}
              hint={`${data.counts.completed_orders} completed${data.counts.demo_orders > 0 ? ` · ${data.counts.demo_orders} demo` : ""}`}
            />
            <StatCard
              label="Completed order value"
              value={inr(data.counts.completed_order_value)}
              hint="Sum of persisted completed order totals"
            />
            <StatCard
              label="Price observations"
              value={num(data.counts.price_records)}
              hint={data.counts.synthetic_price_records > 0
                ? `${num(data.counts.synthetic_price_records)} synthetic demo records`
                : "Recorded market observations"}
            />
            <StatCard
              label="Storage / transport"
              value={`${data.counts.storage_facilities} / ${data.counts.transport_providers}`}
              hint="Provider records; see Logistics & orders for bookings"
            />
          </section>

          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            <section aria-label="Recent listings" className="card p-5">
              <h2 className="font-display text-xl text-forest-950">Recent listings</h2>
              {data.recent_listings.length === 0 ? (
                <EmptyState title="No listings yet" hint="Listings created by farmers will appear here." />
              ) : (
                <ul className="mt-4 divide-y divide-stone-100">
                  {data.recent_listings.map((item) => (
                    <li key={item.id} className="flex flex-col gap-1 py-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-forest-950">{item.title}</span>
                        {item.is_demo && <DemoTag />}
                        <StatusBadge status={item.availability_status} />
                      </div>
                      <p className="text-stone-600">
                        {item.crop} · {num(item.quantity_remaining)} {item.unit} remaining @ {inr(item.expected_price, 2)}/{item.unit} ·
                        Farmer: {item.farmer || "—"}
                      </p>
                      <p className="text-xs text-stone-400">{formatDateTime(item.created_at)}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section aria-label="Recent orders" className="card p-5">
              <h2 className="font-display text-xl text-forest-950">Recent orders</h2>
              {data.recent_orders.length === 0 ? (
                <EmptyState title="No orders yet" hint="Orders placed by buyers will appear here." />
              ) : (
                <ul className="mt-4 divide-y divide-stone-100">
                  {data.recent_orders.map((order) => (
                    <li key={order.id} className="flex flex-col gap-1 py-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-forest-950">{order.order_number}</span>
                        {order.is_demo && <DemoTag />}
                        <StatusBadge status={order.status} />
                        <span className="chip border border-stone-200 bg-stone-50 text-stone-700">
                          {order.payment_status === "paid" ? "Paid" : "Unpaid"}
                        </span>
                      </div>
                      <p className="text-stone-600">
                        {order.farmer} → {order.buyer} · {inr(order.total_amount)}
                      </p>
                      <p className="text-xs text-stone-400">{formatDateTime(order.created_at)}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section aria-label="Recent audit activity" className="card mt-6 p-5">
            <h2 className="font-display text-xl text-forest-950">Audit trail</h2>
            {data.recent_audit.length === 0 ? (
              <EmptyState title="No audit events yet" />
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="border-b border-stone-200 text-xs uppercase tracking-wide text-stone-500">
                    <tr>
                      <th className="py-2 pr-4">When</th>
                      <th className="py-2 pr-4">Actor</th>
                      <th className="py-2 pr-4">Action</th>
                      <th className="py-2 pr-4">Entity</th>
                      <th className="py-2">Detail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {data.recent_audit.map((entry) => (
                      <tr key={entry.id}>
                        <td className="whitespace-nowrap py-2 pr-4 text-xs text-stone-500">{formatDateTime(entry.created_at)}</td>
                        <td className="py-2 pr-4">
                          {entry.actor}
                          {entry.actor_role && <span className="block text-xs text-stone-400">{entry.actor_role}</span>}
                        </td>
                        <td className="py-2 pr-4 font-mono text-xs">{entry.action}</td>
                        <td className="py-2 pr-4 text-xs text-stone-600">
                          {entry.entity_type}
                          {entry.entity_id ? ` #${entry.entity_id}` : ""}
                        </td>
                        <td className="py-2 text-stone-600">{entry.detail || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <p className="mt-4 text-xs text-stone-500">
            Snapshot generated {formatDateTime(data.generated_at)}. Demo data seeding is{" "}
            {data.demo_data_enabled ? "enabled" : "disabled"} in this environment.
          </p>
        </>
      )}
    </div>
  );
}
