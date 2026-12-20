import { useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { AadhaarGateBanner, DemoTag, EmptyState, ErrorBanner, GradeBadge, PageHeader, Spinner, StatCard, StatusBadge } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import { api, errorMessage } from "../lib/api";
import { formatDate, formatDateTime, inr, num } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { DEMO_TOOLS_ENABLED } from "../lib/runtime";
import type { Listing, Order, Paginated, PurchaseRequest } from "../types";

type Tab = "listings" | "requests" | "orders";

const TABS: { id: Tab; label: string }[] = [
  { id: "listings", label: "My listings" },
  { id: "requests", label: "Purchase requests" },
  { id: "orders", label: "Orders" },
];

export default function FarmerDashboard() {
  const { user } = useAuth();
  const { t } = useI18n();
  const location = useLocation();
  const initialFlash = (location.state as { flash?: string } | null)?.flash ?? "";

  const [tab, setTab] = useState<Tab>("listings");
  const [listings, setListings] = useState<Listing[]>([]);
  const [requests, setRequests] = useState<PurchaseRequest[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(initialFlash);
  const [actionError, setActionError] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [requestNotes, setRequestNotes] = useState<Record<number, string>>({});
  const [stockEditId, setStockEditId] = useState<number | null>(null);
  const [stockValue, setStockValue] = useState("");
  const [cancelOrderId, setCancelOrderId] = useState<number | null>(null);
  const [cancelReason, setCancelReason] = useState("");

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError("");
    try {
      const [listingRes, requestRes, orderRes] = await Promise.all([
        api<Paginated<Listing>>("/listings/mine?page_size=100"),
        api<Paginated<PurchaseRequest>>("/purchase-requests?page_size=100"),
        api<Paginated<Order>>("/orders?page_size=100"),
      ]);
      setListings(listingRes.items);
      setRequests(requestRes.items);
      setOrders(orderRes.items);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function runAction(key: string, action: () => Promise<string>) {
    setBusyKey(key);
    setActionError("");
    setNotice("");
    try {
      const message = await action();
      setNotice(message);
      await load(true);
      return true;
    } catch (err) {
      setActionError(errorMessage(err));
      return false;
    } finally {
      setBusyKey(null);
    }
  }

  function respondToRequest(pr: PurchaseRequest, action: "accept" | "reject") {
    void runAction(`pr-${pr.id}-${action}`, async () => {
      await api<PurchaseRequest>(`/purchase-requests/${pr.id}`, {
        method: "PATCH",
        body: { action, note: (requestNotes[pr.id] ?? "").trim() },
      });
      return action === "accept"
        ? `Request from ${pr.buyer_name} accepted — the buyer can now convert it into an order.`
        : `Request from ${pr.buyer_name} rejected.`;
    });
  }

  function archiveListing(listing: Listing) {
    if (!window.confirm(`Archive “${listing.title}”? It will no longer appear in the marketplace.`)) return;
    void runAction(`archive-${listing.id}`, async () => {
      await api<{ message: string }>(`/listings/${listing.id}`, { method: "DELETE" });
      return `“${listing.title}” was archived.`;
    });
  }

  function startStockEdit(listing: Listing) {
    setStockEditId(listing.id);
    setStockValue(String(listing.quantity_available));
  }

  function saveStock(listing: Listing) {
    const next = Number(stockValue);
    if (!Number.isFinite(next) || next < 0) {
      setActionError("Enter a valid stock quantity of 0 or more.");
      return;
    }
    void runAction(`stock-${listing.id}`, async () => {
      await api<Listing>(`/listings/${listing.id}/stock`, {
        method: "PATCH",
        body: { quantity_available: next },
      });
      setStockEditId(null);
      return `Stock for “${listing.title}” updated to ${num(next)} ${listing.unit}.`;
    });
  }

  function advanceOrder(order: Order, status: string, label: string) {
    void runAction(`order-${order.id}-${status}`, async () => {
      await api<Order>(`/orders/${order.id}/status`, { method: "POST", body: { status } });
      return `Order ${order.order_number} marked as ${label}.`;
    });
  }

  function cancelOrder(order: Order) {
    if (cancelReason.trim().length < 3) {
      setActionError("Enter a cancellation reason of at least 3 characters.");
      return;
    }
    void runAction(`order-${order.id}-cancel`, async () => {
      await api<Order>(`/orders/${order.id}/cancel`, { method: "POST", body: { reason: cancelReason.trim() } });
      setCancelOrderId(null);
      setCancelReason("");
      return `Order ${order.order_number} cancelled and reserved stock released.`;
    });
  }

  const pendingRequests = requests.filter((r) => r.status === "pending");
  const activeListings = listings.filter((l) => l.availability_status === "available");
  const activeOrders = orders.filter((o) => !["completed", "cancelled"].includes(o.status));
  const completedOrders = orders.filter((o) => o.status === "completed");
  const completedValue = completedOrders.reduce((sum, o) => sum + o.subtotal, 0);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader
        eyebrow={t(user?.role === "fpo_admin" ? "FPO workspace" : "Farmer workspace")}
        title={`${t("Namaste")}, ${user?.full_name?.split(" ")[0] ?? t("Farmer")}`}
        subtitle={t("List surplus lots, review incoming purchase requests, and move accepted deals through the order lifecycle. All data is backed by the live application database.")}
        actions={
          <Link to="/farmer/listings/new" className="btn-primary">
            {t("+ New produce listing")}
          </Link>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label={t("Active listings")} value={activeListings.length} hint={`${listings.length} ${t("total lots")}`} />
        <StatCard label={t("Pending requests")} value={pendingRequests.length} hint={`${requests.length} ${t("total requests")}`} />
        <StatCard label={t("Active orders")} value={activeOrders.length} hint={`${completedOrders.length} ${t("completed")}`} />
        <StatCard label={t("Completed sales value")} value={inr(completedValue)} hint={t("Subtotal of completed orders (excl. transport)")} />
      </div>

      {user && !user.aadhaar_verified && <AadhaarGateBanner />}

      <section aria-label="Farmer quick tools" className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Link to="/ai/crop-recommendation" className="card p-4 transition hover:border-forest-400 hover:bg-forest-50/40">
          <p className="text-sm font-semibold text-forest-950">{t("Crop & Weather")}</p>
          <p className="mt-0.5 text-xs text-stone-600">{t("Soil, season & mandi suitability")}</p>
        </Link>
        <Link to="/ai/crop-health" className="card p-4 transition hover:border-forest-400 hover:bg-forest-50/40">
          <p className="text-sm font-semibold text-forest-950">{t("Spoilage Guard & Leaf Scan")}</p>
          <p className="mt-0.5 text-xs text-stone-600">{t("Shelf-life risk & Gemini Vision scan")}</p>
        </Link>
        <Link to="/ai/profit-calculator" className="card p-4 transition hover:border-forest-400 hover:bg-forest-50/40">
          <p className="text-sm font-semibold text-forest-950">{t("Profit Calculator")}</p>
          <p className="mt-0.5 text-xs text-stone-600">{t("Compare net mandi margins")}</p>
        </Link>
        <Link to="/ai/npk-advisor" className="card p-4 transition hover:border-forest-400 hover:bg-forest-50/40">
          <p className="text-sm font-semibold text-forest-950">{t("NPK & Schemes / MSP")}</p>
          <p className="mt-0.5 text-xs text-stone-600">{t("Soil nutrients & govt benchmarks")}</p>
        </Link>
      </section>

      {notice && (
        <p role="status" className="mt-5 rounded-xl border border-forest-200 bg-forest-50 px-4 py-3 text-sm text-forest-800">
          {notice}
        </p>
      )}
      {actionError && (
        <div className="mt-5">
          <ErrorBanner message={actionError} />
        </div>
      )}

      <div className="mt-7 flex flex-wrap gap-2 border-b border-stone-200" role="tablist" aria-label="Farmer dashboard sections">
        {TABS.map((item) => {
          const count = item.id === "listings" ? listings.length : item.id === "requests" ? requests.length : orders.length;
          const selected = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setTab(item.id)}
              className={`-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-semibold transition ${
                selected ? "border-forest-700 text-forest-950" : "border-transparent text-stone-500 hover:text-forest-900"
              }`}
            >
              {t(item.label)}
              <span className={`rounded-full px-1.5 py-0.5 text-[11px] ${selected ? "bg-forest-100 text-forest-800" : "bg-stone-100 text-stone-600"}`}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <Spinner label={t("Loading your dashboard…")} />
      ) : error ? (
        <div className="mt-6">
          <ErrorBanner message={error} onRetry={() => void load()} />
        </div>
      ) : (
        <div className="mt-6">
          {tab === "listings" && (
            <section aria-label={t("My listings")}>
              {listings.length === 0 ? (
                <EmptyState
                  title={t("You have not listed any produce yet")}
                  hint={t("Create your first lot with crop, quantity, grade, harvest date and asking price to start receiving buyer requests.")}
                  action={
                    <Link to="/farmer/listings/new" className="btn-primary">
                      {t("Create a listing")}
                    </Link>
                  }
                />
              ) : (
                <div className="space-y-4">
                  {listings.map((listing) => (
                    <article key={listing.id} className="card p-5">
                      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link to={`/marketplace/${listing.id}`} className="text-lg font-semibold text-forest-950 hover:underline">
                              {listing.title}
                            </Link>
                            <StatusBadge status={listing.availability_status} />
                            <GradeBadge grade={listing.quality_grade} />
                            {listing.is_surplus && <span className="chip bg-amber-100 text-amber-800">Surplus</span>}
                            {listing.is_demo && <DemoTag />}
                          </div>
                          <p className="mt-1.5 text-sm text-stone-600">
                            {listing.crop?.name} · Listed {formatDate(listing.created_at)} · Harvest {formatDate(listing.harvest_date)} ·{" "}
                            {[listing.village, listing.district].filter(Boolean).join(", ") || "Location not set"}
                          </p>
                          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
                            <div>
                              <dt className="text-xs uppercase tracking-wide text-stone-500">Price</dt>
                              <dd className="font-semibold text-forest-950">
                                {inr(listing.expected_price, 2)}/{listing.unit}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-xs uppercase tracking-wide text-stone-500">Available / reserved</dt>
                              <dd className="font-semibold text-forest-950">
                                {num(listing.quantity_available)} / {num(listing.quantity_reserved)} {listing.unit}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-xs uppercase tracking-wide text-stone-500">Remaining to sell</dt>
                              <dd className="font-semibold text-forest-950">
                                {num(listing.quantity_remaining)} {listing.unit}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-xs uppercase tracking-wide text-stone-500">Min order</dt>
                              <dd className="font-semibold text-forest-950">
                                {num(listing.min_order_quantity)} {listing.unit}
                              </dd>
                            </div>
                          </dl>

                          {stockEditId === listing.id && (
                            <div className="mt-4 flex flex-wrap items-end gap-2 rounded-xl border border-stone-200 bg-cream-50 p-3">
                              <div>
                                <label className="label" htmlFor={`stock-${listing.id}`}>
                                  Total quantity available ({listing.unit})
                                </label>
                                <input
                                  id={`stock-${listing.id}`}
                                  type="number"
                                  min={listing.quantity_reserved}
                                  step="any"
                                  className="input !w-44"
                                  value={stockValue}
                                  onChange={(e) => setStockValue(e.target.value)}
                                />
                                <p className="mt-1 text-xs text-stone-500">
                                  Must be at least the reserved amount ({num(listing.quantity_reserved)} {listing.unit}).
                                </p>
                              </div>
                              <button
                                type="button"
                                className="btn-primary !py-2 text-xs"
                                disabled={busyKey === `stock-${listing.id}`}
                                onClick={() => saveStock(listing)}
                              >
                                {busyKey === `stock-${listing.id}` ? "Saving…" : "Save stock"}
                              </button>
                              <button type="button" className="btn-secondary !py-2 text-xs" onClick={() => setStockEditId(null)}>
                                Cancel
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="flex shrink-0 flex-wrap gap-2 lg:flex-col">
                          <Link to={`/farmer/listings/${listing.id}/matches`} className="btn-primary !px-3 !py-2 text-xs">
                            Buyer matches →
                          </Link>
                          <button
                            type="button"
                            className="btn-secondary !px-3 !py-2 text-xs"
                            onClick={() => startStockEdit(listing)}
                            disabled={listing.availability_status === "archived"}
                          >
                            Update stock
                          </button>
                          <button
                            type="button"
                            className="btn-danger !px-3 !py-2 text-xs"
                            onClick={() => archiveListing(listing)}
                            disabled={listing.availability_status === "archived" || busyKey === `archive-${listing.id}`}
                          >
                            {listing.availability_status === "archived" ? "Archived" : busyKey === `archive-${listing.id}` ? "Archiving…" : "Archive"}
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}

          {tab === "requests" && (
            <section aria-label="Purchase requests" className="space-y-4">
              {requests.length === 0 ? (
                <EmptyState
                  title="No purchase requests yet"
                  hint="When buyers send a request on one of your lots it appears here for you to accept or reject."
                  action={
                    <Link to="/marketplace" className="btn-secondary">
                      View marketplace
                    </Link>
                  }
                />
              ) : (
                requests.map((pr) => (
                  <article key={pr.id} className="card p-5">
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-lg font-semibold text-forest-950">{pr.buyer_name}</h3>
                          <StatusBadge status={pr.status} />
                          {pr.is_demo && <DemoTag />}
                        </div>
                        <p className="mt-1 text-sm text-stone-600">
                          Requested <span className="font-semibold text-forest-950">{num(pr.requested_quantity)} {pr.unit}</span> of{" "}
                          <Link to={`/marketplace/${pr.listing_id}`} className="font-semibold text-forest-800 hover:underline">
                            {pr.listing_title}
                          </Link>{" "}
                          at <span className="font-semibold text-forest-950">{inr(pr.offered_price, 2)}/{pr.unit}</span> · received{" "}
                          {formatDateTime(pr.created_at)}
                        </p>
                        <p className="mt-1 text-sm text-stone-600">
                          Needed by {formatDate(pr.needed_by)} · Delivery/pickup: {pr.delivery_location || "Not specified"}
                        </p>
                        {pr.message && <p className="mt-2 rounded-xl bg-cream-50 px-3 py-2 text-sm text-stone-700">“{pr.message}”</p>}
                        {pr.response_note && (
                          <p className="mt-2 text-xs text-stone-600">
                            <span className="font-semibold">Your response note:</span> {pr.response_note}
                          </p>
                        )}
                        {pr.status === "accepted" && pr.order_id === null && (
                          <p className="mt-2 text-xs text-forest-700">
                            Accepted — waiting for {pr.buyer_name} to convert this request into an order (stock is not reserved until then).
                          </p>
                        )}
                        {pr.order_id !== null && (
                          <p className="mt-2 text-xs text-forest-700">
                            Converted to order — see the Orders tab for lifecycle controls.
                          </p>
                        )}
                      </div>

                      {pr.status === "pending" && (
                        <div className="w-full shrink-0 rounded-xl border border-stone-200 bg-cream-50 p-3 lg:w-72">
                          <label className="label" htmlFor={`pr-note-${pr.id}`}>
                            Note to buyer (optional)
                          </label>
                          <input
                            id={`pr-note-${pr.id}`}
                            className="input"
                            placeholder="e.g. Can hold until Friday"
                            value={requestNotes[pr.id] ?? ""}
                            onChange={(e) => setRequestNotes((prev) => ({ ...prev, [pr.id]: e.target.value }))}
                          />
                          <div className="mt-3 flex gap-2">
                            <button
                              type="button"
                              className="btn-primary flex-1 !py-2 text-xs"
                              disabled={busyKey !== null}
                              onClick={() => respondToRequest(pr, "accept")}
                            >
                              {busyKey === `pr-${pr.id}-accept` ? "Accepting…" : "Accept request"}
                            </button>
                            <button
                              type="button"
                              className="btn-danger flex-1 !py-2 text-xs"
                              disabled={busyKey !== null}
                              onClick={() => respondToRequest(pr, "reject")}
                            >
                              {busyKey === `pr-${pr.id}-reject` ? "Rejecting…" : "Reject"}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </article>
                ))
              )}
            </section>
          )}

          {tab === "orders" && (
            <section aria-label="Orders" className="space-y-4">
              {orders.length === 0 ? (
                <EmptyState
                  title="No orders yet"
                  hint="An order appears once an accepted buyer places it from their purchase request. You then accept, dispatch and deliver it."
                />
              ) : (
                orders.map((order) => {
                  const waitingPayment = order.status === "delivered" && order.payment_status !== "paid";
                  return (
                    <article key={order.id} className="card overflow-hidden">
                      <div className="flex flex-col gap-3 border-b border-stone-100 px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-display text-lg font-semibold text-forest-950">{order.order_number}</h3>
                            <StatusBadge status={order.status} />
                            <StatusBadge status={order.payment_status} />
                            {order.is_demo && <DemoTag />}
                          </div>
                          <p className="mt-1 text-sm text-stone-600">
                            Buyer: <span className="font-semibold text-forest-950">{order.buyer?.full_name ?? `#${order.buyer_id}`}</span>
                            {order.buyer?.phone ? ` · ${order.buyer.phone}` : ""} · Placed {formatDateTime(order.placed_at)}
                          </p>
                          <p className="mt-1 text-sm text-stone-600">
                            Deliver to: {order.delivery_address || "Not specified"} · Expected {formatDate(order.expected_delivery_date)}
                          </p>
                        </div>
                        <div className="text-left sm:text-right">
                          <p className="text-xs uppercase tracking-wide text-stone-500">Order total</p>
                          <p className="font-display text-2xl text-forest-950">{inr(order.total_amount)}</p>
                          <p className="text-xs text-stone-500">
                            Subtotal {inr(order.subtotal)} · Transport {inr(order.transport_cost)}
                          </p>
                        </div>
                      </div>

                      <div className="px-5 py-4">
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-sm">
                            <thead className="text-xs uppercase tracking-wide text-stone-500">
                              <tr>
                                <th className="pb-2 pr-4 font-semibold">Item</th>
                                <th className="pb-2 pr-4 font-semibold">Quantity</th>
                                <th className="pb-2 pr-4 font-semibold">Unit price</th>
                                <th className="pb-2 text-right font-semibold">Line total</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-stone-100">
                              {order.items.map((item) => (
                                <tr key={item.id}>
                                  <td className="py-2 pr-4 font-medium text-forest-950">{item.crop_name}</td>
                                  <td className="py-2 pr-4 text-stone-700">
                                    {num(item.quantity)} {item.unit}
                                  </td>
                                  <td className="py-2 pr-4 text-stone-700">{inr(item.unit_price, 2)}</td>
                                  <td className="py-2 text-right text-stone-700">{inr(item.line_total)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        <div className="mt-4 flex flex-wrap items-center gap-2">
                          {order.status === "pending" && (
                            <>
                              <button
                                type="button"
                                className="btn-primary !py-2 text-xs"
                                disabled={busyKey !== null}
                                onClick={() => advanceOrder(order, "accepted", "accepted")}
                              >
                                {busyKey === `order-${order.id}-accepted` ? "Accepting…" : "Accept order"}
                              </button>
                              <button
                                type="button"
                                className="btn-danger !py-2 text-xs"
                                onClick={() => {
                                  setCancelOrderId(cancelOrderId === order.id ? null : order.id);
                                  setCancelReason("");
                                }}
                              >
                                Cancel order
                              </button>
                              <span className="text-xs text-stone-500">Stock is reserved while the order is pending.</span>
                            </>
                          )}
                          {order.status === "accepted" && <p className="text-sm text-stone-600">Waiting for the buyer to confirm the order.</p>}
                          {order.status === "confirmed" && (
                            <button
                              type="button"
                              className="btn-primary !py-2 text-xs"
                              disabled={busyKey !== null}
                              onClick={() => advanceOrder(order, "dispatched", "dispatched")}
                            >
                              {busyKey === `order-${order.id}-dispatched` ? "Updating…" : "Mark dispatched"}
                            </button>
                          )}
                          {order.status === "dispatched" && (
                            <button
                              type="button"
                              className="btn-primary !py-2 text-xs"
                              disabled={busyKey !== null}
                              onClick={() => advanceOrder(order, "delivered", "delivered")}
                            >
                              {busyKey === `order-${order.id}-delivered` ? "Updating…" : "Mark delivered"}
                            </button>
                          )}
                          {order.status === "delivered" && order.payment_status === "paid" && (
                            <button
                              type="button"
                              className="btn-primary !py-2 text-xs"
                              disabled={busyKey !== null}
                              onClick={() => advanceOrder(order, "completed", "completed")}
                            >
                              {busyKey === `order-${order.id}-completed` ? "Completing…" : "Mark completed"}
                            </button>
                          )}
                          {waitingPayment && (
                            <p className="text-sm text-amber-800">
                              {DEMO_TOOLS_ENABLED
                                ? "Delivered — waiting for the buyer's mock payment before completion."
                                : t("Payment processing is currently unavailable. The order cannot be completed online.")}
                            </p>
                          )}
                          {order.status === "completed" && (
                            <p className="text-sm text-forest-800">Completed — sold quantity was deducted from the listing stock.</p>
                          )}
                          {order.status === "cancelled" && (
                            <p className="text-sm text-red-700">Cancelled: {order.cancellation_reason || "No reason recorded"}</p>
                          )}
                          {order.status === "disputed" && <p className="text-sm text-violet-800">A dispute is open on this order.</p>}
                        </div>

                        {cancelOrderId === order.id && (
                          <div className="mt-4 flex flex-wrap items-end gap-2 rounded-xl border border-red-100 bg-red-50/60 p-3">
                            <div className="min-w-56 flex-1">
                              <label className="label" htmlFor={`cancel-reason-${order.id}`}>
                                Cancellation reason
                              </label>
                              <input
                                id={`cancel-reason-${order.id}`}
                                className="input"
                                placeholder="e.g. Lot damaged before pickup"
                                value={cancelReason}
                                onChange={(e) => setCancelReason(e.target.value)}
                              />
                            </div>
                            <button
                              type="button"
                              className="btn-danger !py-2 text-xs"
                              disabled={busyKey !== null}
                              onClick={() => cancelOrder(order)}
                            >
                              {busyKey === `order-${order.id}-cancel` ? "Cancelling…" : "Confirm cancellation"}
                            </button>
                            <button type="button" className="btn-secondary !py-2 text-xs" onClick={() => setCancelOrderId(null)}>
                              Keep order
                            </button>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
