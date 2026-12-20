import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AadhaarGateBanner, DemoTag, EmptyState, ErrorBanner, PageHeader, Spinner, StatCard, StatusBadge } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import { api, errorMessage } from "../lib/api";
import { formatDate, formatDateTime, inr, num } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { DEMO_TOOLS_ENABLED } from "../lib/runtime";
import type { Order, Paginated, PurchaseRequest } from "../types";

type Tab = "requests" | "orders";

export default function BuyerDashboard() {
  const { user } = useAuth();
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>("requests");
  const [requests, setRequests] = useState<PurchaseRequest[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Convert accepted request -> order
  const [convertId, setConvertId] = useState<number | null>(null);
  const [convertQty, setConvertQty] = useState("");
  const [convertPrice, setConvertPrice] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [expectedDate, setExpectedDate] = useState("");
  const [transportCost, setTransportCost] = useState("0");
  const [orderNotes, setOrderNotes] = useState("");

  // Order actions
  const [cancelOrderId, setCancelOrderId] = useState<number | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [reviewOrderId, setReviewOrderId] = useState<number | null>(null);
  const [reviewRating, setReviewRating] = useState("5");
  const [reviewComment, setReviewComment] = useState("");
  const [reviewedIds, setReviewedIds] = useState<number[]>([]);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError("");
    try {
      const [requestRes, orderRes] = await Promise.all([
        api<Paginated<PurchaseRequest>>("/purchase-requests?page_size=100"),
        api<Paginated<Order>>("/orders?page_size=100"),
      ]);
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

  function withdrawRequest(pr: PurchaseRequest) {
    void runAction(`withdraw-${pr.id}`, async () => {
      await api<PurchaseRequest>(`/purchase-requests/${pr.id}`, {
        method: "PATCH",
        body: { action: "withdraw", note: "Withdrawn by buyer" },
      });
      return `Purchase request for “${pr.listing_title}” withdrawn.`;
    });
  }

  function openConvert(pr: PurchaseRequest) {
    setConvertId(pr.id);
    setConvertQty(String(pr.requested_quantity));
    setConvertPrice(String(pr.offered_price));
    setDeliveryAddress(pr.delivery_location || "");
    setExpectedDate(pr.needed_by ?? "");
    setTransportCost("0");
    setOrderNotes("");
    setActionError("");
  }

  function submitConvert(pr: PurchaseRequest) {
    const qty = Number(convertQty);
    const unitPrice = Number(convertPrice);
    const transport = Number(transportCost);
    if (!Number.isFinite(qty) || qty <= 0) {
      setActionError("Enter a valid order quantity greater than 0.");
      return;
    }
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
      setActionError("Enter a valid unit price greater than 0.");
      return;
    }
    if (!Number.isFinite(transport) || transport < 0) {
      setActionError("Transport cost cannot be negative.");
      return;
    }
    if (!deliveryAddress.trim()) {
      setActionError("Enter the delivery / pickup address for this order.");
      return;
    }
    void runAction(`convert-${pr.id}`, async () => {
      const order = await api<Order>("/orders", {
        method: "POST",
        body: {
          purchase_request_id: pr.id,
          items: [{ listing_id: pr.listing_id, quantity: qty, unit_price: unitPrice }],
          delivery_address: deliveryAddress.trim(),
          expected_delivery_date: expectedDate || null,
          notes: orderNotes.trim(),
          transport_cost: transport,
        },
      });
      setConvertId(null);
      setTab("orders");
      return `Order ${order.order_number} placed. Stock is reserved — the farmer now needs to accept it.`;
    });
  }

  function advanceOrder(order: Order, status: string, label: string) {
    void runAction(`order-${order.id}-${status}`, async () => {
      await api<Order>(`/orders/${order.id}/status`, { method: "POST", body: { status } });
      return `Order ${order.order_number} marked as ${label}.`;
    });
  }

  function payOrder(order: Order) {
    void runAction(`order-${order.id}-pay`, async () => {
      await api<Order & { payment?: { provider_ref: string; note: string } }>(`/orders/${order.id}/pay`, {
        method: "POST",
        body: { method: "mock", amount: order.total_amount },
      });
      return `Mock payment of ${inr(order.total_amount)} recorded for ${order.order_number}. No real money moved.`;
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

  function submitReview(order: Order) {
    const rating = Number(reviewRating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      setActionError("Choose a rating from 1 to 5.");
      return;
    }
    void runAction(`order-${order.id}-review`, async () => {
      await api<{ id: number; message: string }>(`/orders/${order.id}/review`, {
        method: "POST",
        body: { rating, comment: reviewComment.trim() },
      });
      setReviewedIds((prev) => [...prev, order.id]);
      setReviewOrderId(null);
      setReviewComment("");
      setReviewRating("5");
      return `Review submitted for ${order.order_number}.`;
    });
  }

  const acceptedAwaitingOrder = requests.filter((r) => r.status === "accepted" && r.order_id === null);
  const pendingRequests = requests.filter((r) => r.status === "pending");
  const activeOrders = orders.filter((o) => !["completed", "cancelled"].includes(o.status));
  const completedOrders = orders.filter((o) => o.status === "completed");

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {user && !user.aadhaar_verified && <AadhaarGateBanner />}
      <PageHeader
        eyebrow={user?.role_label ? `${t(user.role_label)}` : t("Buyer workspace")}
        title={`${t("Hello")}, ${user?.full_name?.split(" ")[0] ?? t("Buyer")}`}
        subtitle={DEMO_TOOLS_ENABLED
          ? "Track the purchase requests you have sent, convert accepted requests into orders, confirm dispatch, pay through the labelled mock gateway and complete the deal."
          : t("A connected marketplace for growers, buyers and providers.")}
        actions={
          <Link to="/marketplace" className="btn-primary">
            {t("Browse marketplace")}
          </Link>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label={t("Pending requests")} value={pendingRequests.length} hint={t("Awaiting farmer response")} />
        <StatCard label={t("Accepted — ready to order")} value={acceptedAwaitingOrder.length} hint={t("Convert these into orders")} />
        <StatCard label={t("Active orders")} value={activeOrders.length} hint={`${orders.length} ${t("total orders")}`} />
        <StatCard label={t("Completed orders")} value={completedOrders.length} hint={t("Delivered, paid and closed")} />
      </div>

      <section aria-label="Buyer quick tools" className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Link to="/marketplace" className="card p-4 transition hover:border-forest-400 hover:bg-forest-50/40">
          <p className="text-sm font-semibold text-forest-950">{t("Browse Produce")}</p>
          <p className="mt-0.5 text-xs text-stone-600">{t("Filter by crop, grade & district")}</p>
        </Link>
        <Link to="/surplus" className="card p-4 transition hover:border-forest-400 hover:bg-forest-50/40">
          <p className="text-sm font-semibold text-forest-950">Urgent Surplus Deals</p>
          <p className="mt-0.5 text-xs text-stone-600">Claim discounted harvest lots</p>
        </Link>
        <Link to="/storage" className="card p-4 transition hover:border-forest-400 hover:bg-forest-50/40">
          <p className="text-sm font-semibold text-forest-950">Cold Storage</p>
          <p className="mt-0.5 text-xs text-stone-600">Reserve verified storage capacity</p>
        </Link>
        <Link to="/transport" className="card p-4 transition hover:border-forest-400 hover:bg-forest-50/40">
          <p className="text-sm font-semibold text-forest-950">Book Transport</p>
          <p className="mt-0.5 text-xs text-stone-600">Estimate freight &amp; track delivery</p>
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

      <div className="mt-7 flex flex-wrap gap-2 border-b border-stone-200" role="tablist" aria-label="Buyer dashboard sections">
        {(
          [
            { id: "requests" as Tab, label: "My purchase requests", count: requests.length },
            { id: "orders" as Tab, label: "My orders", count: orders.length },
          ] as const
        ).map((t) => {
          const selected = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setTab(t.id)}
              className={`-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-semibold transition ${
                selected ? "border-forest-700 text-forest-950" : "border-transparent text-stone-500 hover:text-forest-900"
              }`}
            >
              {t.label}
              <span className={`rounded-full px-1.5 py-0.5 text-[11px] ${selected ? "bg-forest-100 text-forest-800" : "bg-stone-100 text-stone-600"}`}>
                {t.count}
              </span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <Spinner label="Loading your requests and orders…" />
      ) : error ? (
        <div className="mt-6">
          <ErrorBanner message={error} onRetry={() => void load()} />
        </div>
      ) : (
        <div className="mt-6">
          {tab === "requests" && (
            <section aria-label="My purchase requests" className="space-y-4">
              {requests.length === 0 ? (
                <EmptyState
                  title="You have not sent any purchase requests yet"
                  hint="Browse available produce lots and send a request with your quantity and offered price. The farmer accepts or rejects it."
                  action={
                    <Link to="/marketplace" className="btn-primary">
                      Browse marketplace
                    </Link>
                  }
                />
              ) : (
                requests.map((pr) => (
                  <article key={pr.id} className="card p-5">
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link to={`/marketplace/${pr.listing_id}`} className="text-lg font-semibold text-forest-950 hover:underline">
                            {pr.listing_title}
                          </Link>
                          <StatusBadge status={pr.status} />
                          {pr.is_demo && <DemoTag />}
                        </div>
                        <p className="mt-1 text-sm text-stone-600">
                          {pr.crop} · Farmer {pr.farmer_name} · Requested{" "}
                          <span className="font-semibold text-forest-950">
                            {num(pr.requested_quantity)} {pr.unit}
                          </span>{" "}
                          at <span className="font-semibold text-forest-950">{inr(pr.offered_price, 2)}/{pr.unit}</span> · sent{" "}
                          {formatDateTime(pr.created_at)}
                        </p>
                        <p className="mt-1 text-sm text-stone-600">
                          Needed by {formatDate(pr.needed_by)} · Delivery/pickup: {pr.delivery_location || "Not specified"}
                        </p>
                        {pr.message && <p className="mt-2 rounded-xl bg-cream-50 px-3 py-2 text-sm text-stone-700">“{pr.message}”</p>}
                        {pr.response_note && (
                          <p className="mt-2 text-sm text-stone-700">
                            <span className="font-semibold text-forest-950">Farmer&apos;s note:</span> {pr.response_note}
                          </p>
                        )}
                        {pr.status === "accepted" && pr.order_id === null && (
                          <p className="mt-2 text-xs text-forest-700">
                            The farmer accepted this request. Convert it into an order to reserve stock at the agreed price and quantity.
                          </p>
                        )}
                        {pr.status === "accepted" && pr.order_id !== null && (
                          <p className="mt-2 text-xs text-forest-700">Order #{pr.order_id} was created from this request — manage it in “My orders”.</p>
                        )}
                        {pr.status === "rejected" && <p className="mt-2 text-xs text-red-700">The farmer rejected this request{pr.response_note ? "" : " without a note"}.</p>}
                      </div>

                      <div className="flex shrink-0 flex-wrap gap-2 lg:flex-col">
                        {pr.status === "pending" && (
                          <button
                            type="button"
                            className="btn-secondary !px-3 !py-2 text-xs"
                            disabled={busyKey !== null}
                            onClick={() => withdrawRequest(pr)}
                          >
                            {busyKey === `withdraw-${pr.id}` ? "Withdrawing…" : "Withdraw request"}
                          </button>
                        )}
                        {pr.status === "accepted" && pr.order_id === null && (
                          <button
                            type="button"
                            className="btn-primary !px-3 !py-2 text-xs"
                            onClick={() => (convertId === pr.id ? setConvertId(null) : openConvert(pr))}
                          >
                            {convertId === pr.id ? "Close order form" : "Convert to order →"}
                          </button>
                        )}
                        {pr.order_id !== null && (
                          <button type="button" className="btn-secondary !px-3 !py-2 text-xs" onClick={() => setTab("orders")}>
                            View order
                          </button>
                        )}
                        <Link to={`/marketplace/${pr.listing_id}`} className="btn-ghost !px-3 !py-2 text-xs">
                          View listing
                        </Link>
                      </div>
                    </div>

                    {convertId === pr.id && pr.status === "accepted" && pr.order_id === null && (
                      <form
                        className="mt-5 space-y-4 rounded-xl border border-forest-200 bg-forest-50/50 p-4"
                        onSubmit={(e) => {
                          e.preventDefault();
                          submitConvert(pr);
                        }}
                      >
                        <div>
                          <h4 className="text-base font-semibold text-forest-950">Create order from accepted request</h4>
                          <p className="mt-1 text-xs text-stone-600">
                            Stock is reserved immediately. The farmer must accept the order before the lifecycle continues.
                          </p>
                        </div>
                        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                          <div>
                            <label className="label" htmlFor={`convert-qty-${pr.id}`}>
                              Quantity ({pr.unit})
                            </label>
                            <input
                              id={`convert-qty-${pr.id}`}
                              type="number"
                              className="input"
                              min={0.01}
                              step="any"
                              required
                              value={convertQty}
                              onChange={(e) => setConvertQty(e.target.value)}
                            />
                          </div>
                          <div>
                            <label className="label" htmlFor={`convert-price-${pr.id}`}>
                              Agreed price (₹ per {pr.unit})
                            </label>
                            <input
                              id={`convert-price-${pr.id}`}
                              type="number"
                              className="input"
                              min={0.01}
                              step="0.01"
                              required
                              value={convertPrice}
                              onChange={(e) => setConvertPrice(e.target.value)}
                            />
                          </div>
                          <div>
                            <label className="label" htmlFor={`convert-date-${pr.id}`}>
                              Expected delivery date
                            </label>
                            <input
                              id={`convert-date-${pr.id}`}
                              type="date"
                              className="input"
                              value={expectedDate}
                              onChange={(e) => setExpectedDate(e.target.value)}
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="label" htmlFor={`convert-address-${pr.id}`}>
                              Delivery / pickup address
                            </label>
                            <input
                              id={`convert-address-${pr.id}`}
                              className="input"
                              required
                              placeholder="e.g. Koyambedu market, Chennai"
                              value={deliveryAddress}
                              onChange={(e) => setDeliveryAddress(e.target.value)}
                            />
                          </div>
                          <div>
                            <label className="label" htmlFor={`convert-transport-${pr.id}`}>
                              Transport cost (₹, optional)
                            </label>
                            <input
                              id={`convert-transport-${pr.id}`}
                              type="number"
                              className="input"
                              min={0}
                              step="0.01"
                              value={transportCost}
                              onChange={(e) => setTransportCost(e.target.value)}
                            />
                          </div>
                          <div className="sm:col-span-2 lg:col-span-3">
                            <label className="label" htmlFor={`convert-notes-${pr.id}`}>
                              Order notes (optional)
                            </label>
                            <input
                              id={`convert-notes-${pr.id}`}
                              className="input"
                              placeholder="e.g. Pickup with tempo on Friday morning"
                              value={orderNotes}
                              onChange={(e) => setOrderNotes(e.target.value)}
                            />
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          <button type="submit" className="btn-primary" disabled={busyKey !== null}>
                            {busyKey === `convert-${pr.id}` ? "Placing order…" : "Place order & reserve stock"}
                          </button>
                          <button type="button" className="btn-secondary" onClick={() => setConvertId(null)}>
                            Cancel
                          </button>
                          <span className="text-xs text-stone-500">
                            Estimated subtotal: {inr((Number(convertQty) || 0) * (Number(convertPrice) || 0))} + transport{" "}
                            {inr(Number(transportCost) || 0)}
                          </span>
                        </div>
                      </form>
                    )}
                  </article>
                ))
              )}
            </section>
          )}

          {tab === "orders" && (
            <section aria-label="My orders" className="space-y-4">
              {orders.length === 0 ? (
                <EmptyState
                  title="No orders yet"
                  hint="Orders are created from an accepted purchase request. Once placed, the farmer accepts it and the order moves through dispatch, delivery, payment and completion."
                  action={
                    <button type="button" className="btn-secondary" onClick={() => setTab("requests")}>
                      View purchase requests
                    </button>
                  }
                />
              ) : (
                orders.map((order) => {
                  const canCancel = ["pending", "accepted", "confirmed"].includes(order.status);
                  const canReview = ["delivered", "completed"].includes(order.status) && !reviewedIds.includes(order.id);
                  const reviewOpen = reviewOrderId === order.id;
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
                            Farmer: <span className="font-semibold text-forest-950">{order.farmer?.full_name ?? `#${order.farmer_id}`}</span>
                            {order.farmer?.phone ? ` · ${order.farmer.phone}` : ""} · Placed {formatDateTime(order.placed_at)}
                          </p>
                          <p className="mt-1 text-sm text-stone-600">
                            Deliver to: {order.delivery_address || "Not specified"} · Expected {formatDate(order.expected_delivery_date)}
                          </p>
                          {order.notes && <p className="mt-1 text-xs text-stone-500">Notes: {order.notes}</p>}
                        </div>
                        <div className="text-left sm:text-right">
                          <p className="text-xs uppercase tracking-wide text-stone-500">Order total</p>
                          <p className="font-display text-2xl text-forest-950">{inr(order.total_amount)}</p>
                          <p className="text-xs text-stone-500">
                            Subtotal {inr(order.subtotal)} · Transport {inr(order.transport_cost)}
                          </p>
                          {order.payments && order.payments.length > 0 && (
                            <p className="mt-1 text-xs text-forest-700">
                              Paid · ref {order.payments[order.payments.length - 1].provider_ref} (mock)
                            </p>
                          )}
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
                          {order.status === "pending" && <p className="text-sm text-stone-600">Waiting for the farmer to accept this order.</p>}
                          {order.status === "accepted" && (
                            <button
                              type="button"
                              className="btn-primary !py-2 text-xs"
                              disabled={busyKey !== null}
                              onClick={() => advanceOrder(order, "confirmed", "confirmed")}
                            >
                              {busyKey === `order-${order.id}-confirmed` ? "Confirming…" : "Confirm order"}
                            </button>
                          )}
                          {order.status === "confirmed" && <p className="text-sm text-stone-600">Confirmed — waiting for the farmer to dispatch.</p>}
                          {order.status === "dispatched" && (
                            <button
                              type="button"
                              className="btn-primary !py-2 text-xs"
                              disabled={busyKey !== null}
                              onClick={() => advanceOrder(order, "delivered", "delivered")}
                            >
                              {busyKey === `order-${order.id}-delivered` ? "Updating…" : "Mark as delivered"}
                            </button>
                          )}
                          {order.status === "delivered" && order.payment_status !== "paid" && (
                            DEMO_TOOLS_ENABLED ? (
                              <>
                                <button
                                  type="button"
                                  className="btn-amber !py-2 text-xs"
                                  disabled={busyKey !== null}
                                  onClick={() => payOrder(order)}
                                >
                                  {busyKey === `order-${order.id}-pay` ? "Processing mock payment…" : `Pay ${inr(order.total_amount)} (mock gateway)`}
                                </button>
                                <span className="text-xs text-stone-500">Demo payment gateway — no real money moves. Payment is required before completion.</span>
                              </>
                            ) : (
                              <p className="text-sm text-amber-800">{t("Payment processing is currently unavailable. The order cannot be completed online.")}</p>
                            )
                          )}
                          {order.status === "delivered" && order.payment_status === "paid" && (
                            <button
                              type="button"
                              className="btn-primary !py-2 text-xs"
                              disabled={busyKey !== null}
                              onClick={() => advanceOrder(order, "completed", "completed")}
                            >
                              {busyKey === `order-${order.id}-completed` ? "Completing…" : "Mark as completed"}
                            </button>
                          )}
                          {order.status === "completed" && <p className="text-sm text-forest-800">Completed — thank you for rescuing this produce.</p>}
                          {order.status === "cancelled" && (
                            <p className="text-sm text-red-700">Cancelled: {order.cancellation_reason || "No reason recorded"}</p>
                          )}
                          {order.status === "disputed" && <p className="text-sm text-violet-800">A dispute is open and awaiting administrator review.</p>}

                          {canCancel && (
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
                          )}

                          {["delivered", "completed"].includes(order.status) && reviewedIds.includes(order.id) && (
                            <span className="chip bg-forest-100 text-forest-800">Review submitted</span>
                          )}
                          {canReview && (
                            <button
                              type="button"
                              className="btn-secondary !py-2 text-xs"
                              onClick={() => {
                                setReviewOrderId(reviewOpen ? null : order.id);
                                setReviewRating("5");
                                setReviewComment("");
                              }}
                            >
                              {reviewOpen ? "Close review form" : "Leave a review"}
                            </button>
                          )}
                        </div>

                        {cancelOrderId === order.id && canCancel && (
                          <div className="mt-4 flex flex-wrap items-end gap-2 rounded-xl border border-red-100 bg-red-50/60 p-3">
                            <div className="min-w-56 flex-1">
                              <label className="label" htmlFor={`buyer-cancel-${order.id}`}>
                                Cancellation reason
                              </label>
                              <input
                                id={`buyer-cancel-${order.id}`}
                                className="input"
                                placeholder="e.g. Found a closer supplier"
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

                        {reviewOpen && canReview && (
                          <form
                            className="mt-4 space-y-3 rounded-xl border border-stone-200 bg-cream-50 p-4"
                            onSubmit={(e) => {
                              e.preventDefault();
                              submitReview(order);
                            }}
                          >
                            <div className="grid gap-3 sm:grid-cols-[160px_1fr]">
                              <div>
                                <label className="label" htmlFor={`review-rating-${order.id}`}>
                                  Rating
                                </label>
                                <select
                                  id={`review-rating-${order.id}`}
                                  className="input"
                                  value={reviewRating}
                                  onChange={(e) => setReviewRating(e.target.value)}
                                >
                                  <option value="5">5 — Excellent</option>
                                  <option value="4">4 — Good</option>
                                  <option value="3">3 — Okay</option>
                                  <option value="2">2 — Poor</option>
                                  <option value="1">1 — Bad</option>
                                </select>
                              </div>
                              <div>
                                <label className="label" htmlFor={`review-comment-${order.id}`}>
                                  Comment (optional)
                                </label>
                                <input
                                  id={`review-comment-${order.id}`}
                                  className="input"
                                  placeholder="How was the produce quality and pickup experience?"
                                  value={reviewComment}
                                  onChange={(e) => setReviewComment(e.target.value)}
                                />
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <button type="submit" className="btn-primary !py-2 text-xs" disabled={busyKey !== null}>
                                {busyKey === `order-${order.id}-review` ? "Submitting…" : "Submit review"}
                              </button>
                              <button type="button" className="btn-secondary !py-2 text-xs" onClick={() => setReviewOrderId(null)}>
                                Cancel
                              </button>
                            </div>
                          </form>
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
