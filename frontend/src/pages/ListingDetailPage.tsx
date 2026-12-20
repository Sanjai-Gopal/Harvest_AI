import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { MapPin } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { api, errorMessage } from "../lib/api";
import { photoForCrop } from "../lib/cropPhotos";
import { formatDate, inr, num } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { detectCurrentLocation, loadSavedLocation } from "../lib/location";
import { DEMO_TOOLS_ENABLED } from "../lib/runtime";
import { BUYER_ROLES, SELLER_ROLES, type Listing, type PurchaseRequest } from "../types";
import { DemoTag, ErrorBanner, GradeBadge, Spinner, StatusBadge } from "../components/ui";

export default function ListingDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const { t } = useI18n();

  const [listing, setListing] = useState<Listing | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [quantity, setQuantity] = useState("");
  const [offeredPrice, setOfferedPrice] = useState("");
  const [message, setMessage] = useState("");
  const [neededBy, setNeededBy] = useState("");
  const [deliveryLocation, setDeliveryLocation] = useState(() => loadSavedLocation()?.label ?? "");
  const [locBusy, setLocBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [createdRequest, setCreatedRequest] = useState<PurchaseRequest | null>(null);
  const [imageFailed, setImageFailed] = useState(false);
  // Monotonic request id so a stale fetch (e.g. React StrictMode mounting the
  // effect twice) can never overwrite the form after the user starts typing.
  const requestSeq = useRef(0);

  const load = useCallback(async () => {
    if (!id) return;
    const seq = ++requestSeq.current;
    setLoading(true);
    setError("");
    try {
      const data = await api<Listing>(`/listings/${id}`);
      if (seq !== requestSeq.current) return;
      setListing(data);
      setQuantity(String(data.min_order_quantity));
      setOfferedPrice(String(data.expected_price));
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setError(errorMessage(err));
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const isOwner = !!user && !!listing && user.id === listing.farmer_id;
  const isBuyer = !!user && (BUYER_ROLES as string[]).includes(user.role);
  const isSeller = !!user && (SELLER_ROLES as string[]).includes(user.role);
  const canRequest =
    !!listing &&
    !isOwner &&
    listing.availability_status === "available" &&
    listing.quantity_remaining > 0 &&
    listing.quantity_remaining >= listing.min_order_quantity;

  async function submitRequest(e: FormEvent) {
    e.preventDefault();
    if (!listing) return;
    if (!deliveryLocation.trim()) {
      setFormError("Delivery location is compulsory before sending a purchase request. Enter your location or click Use GPS.");
      return;
    }
    setSubmitting(true);
    setFormError("");
    try {
      const created = await api<PurchaseRequest>("/purchase-requests", {
        method: "POST",
        body: {
          listing_id: listing.id,
          requested_quantity: Number(quantity),
          offered_price: Number(offeredPrice),
          message: message.trim(),
          needed_by: neededBy || null,
          delivery_location: deliveryLocation.trim(),
        },
      });
      setCreatedRequest(created);
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <Spinner label="Loading listing…" />;
  if (error || !listing) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <ErrorBanner message={error || "Listing not found"} onRetry={() => void load()} />
        <Link to="/marketplace" className="btn-secondary mt-6">
          ← Back to marketplace
        </Link>
      </div>
    );
  }

  const localName = listing.crop?.local_names?.ta || listing.crop?.local_names?.hi || "";
  const isPerishable = listing.crop?.is_perishable;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <Link to="/marketplace" className="text-sm font-semibold text-forest-700 hover:underline">
        ← {t("Back to marketplace")}
      </Link>

      <div className="mt-5 grid gap-8 lg:grid-cols-[1.5fr_1fr]">
        {/* Left column */}
        <div>
          <div className="card overflow-hidden">
            <div className="relative h-64 w-full bg-forest-100 sm:h-80">
              {listing.primary_image_url && !imageFailed ? (
                <img
                  src={listing.primary_image_url}
                  alt={listing.title}
                  className="h-full w-full object-cover"
                  onError={() => setImageFailed(true)}
                />
              ) : (
                <img
                  src={photoForCrop(listing.crop?.name ?? listing.title)}
                  alt={listing.crop?.name ?? listing.title}
                  className="h-full w-full object-cover"
                />
              )}
              <div className="absolute left-4 top-4 flex flex-wrap gap-2">
                <GradeBadge grade={listing.quality_grade} />
                {listing.is_organic === "yes" && <span className="chip bg-white/95 text-forest-800">{t("Organic")}</span>}
                {listing.is_surplus && <span className="chip bg-amber-400 text-forest-950">{t("Surplus · rescue")}</span>}
                {isPerishable && <span className="chip bg-white/90 text-rose-700">{t("Perishable")}</span>}
              </div>
              <div className="absolute right-4 top-4 flex gap-2">{listing.is_demo && <DemoTag />}</div>
            </div>

            <div className="p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h1 className="text-3xl text-forest-950">{listing.title}</h1>
                  <p className="mt-1 text-sm text-stone-600">
                    {listing.crop?.name ? t(listing.crop.name) : ""}
                    {localName ? ` · ${localName}` : ""} · {listing.crop?.category ? t(listing.crop.category) : ""}
                    {listing.crop?.shelf_life_days ? ` · ~${listing.crop.shelf_life_days}-${t("day shelf life")}` : ""}
                  </p>
                </div>
                <StatusBadge status={listing.availability_status} />
              </div>

              {listing.description && <p className="mt-4 text-sm leading-relaxed text-stone-700">{listing.description}</p>}

              <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-stone-100 pt-5 sm:grid-cols-3">
                <div>
                  <dt className="label">{t("Asking price")}</dt>
                  <dd className="font-display text-2xl text-forest-900">
                    {inr(listing.expected_price, 2)}
                    <span className="font-sans text-sm font-medium text-stone-500">/{t(listing.unit)}</span>
                  </dd>
                </div>
                <div>
                  <dt className="label">{t("Available now")}</dt>
                  <dd className="text-lg font-semibold text-forest-950">
                    {num(listing.quantity_remaining)} {t(listing.unit)}
                  </dd>
                  <dd className="text-xs text-stone-500">
                    {t("of")} {num(listing.quantity_available)} {t(listing.unit)} {t("listed")}
                    {listing.quantity_reserved > 0 ? ` · ${num(listing.quantity_reserved)} ${t("reserved")}` : ""}
                  </dd>
                </div>
                <div>
                  <dt className="label">{t("Minimum order")}</dt>
                  <dd className="text-lg font-semibold text-forest-950">
                    {num(listing.min_order_quantity)} {t(listing.unit)}
                  </dd>
                </div>
                <div>
                  <dt className="label">{t("Harvest date")}</dt>
                  <dd className="text-sm font-medium text-forest-950">{formatDate(listing.harvest_date)}</dd>
                </div>
                <div>
                  <dt className="label">{t("Pickup location")}</dt>
                  <dd className="text-sm font-medium text-forest-950">
                    {[listing.village, listing.district, listing.state].filter(Boolean).join(", ") || t("Not stated")}
                  </dd>
                </div>
                <div>
                  <dt className="label">{t("Quality grade")}</dt>
                  <dd className="text-sm font-medium text-forest-950">{t("Grade")} {listing.quality_grade}</dd>
                </div>
              </dl>
            </div>
          </div>

          {/* Farmer card */}
          {listing.farmer && (
            <div className="card mt-5 flex flex-wrap items-center justify-between gap-4 p-5">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-forest-100 font-display text-lg text-forest-800">
                  {listing.farmer.full_name.slice(0, 1)}
                </div>
                <div>
                  <p className="font-semibold text-forest-950">{listing.farmer.farm_name || listing.farmer.full_name}</p>
                  <p className="text-xs text-stone-500">
                    {listing.farmer.full_name}
                    {listing.farmer.village ? ` · ${listing.farmer.village}` : ""}
                    {listing.farmer.district ? `, ${listing.farmer.district}` : ""}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {listing.farmer.is_verified && <span className="chip bg-forest-100 text-forest-800">✓ Verified farmer</span>}
                {listing.farmer.rating !== null && <span className="chip bg-amber-100 text-amber-800">★ {listing.farmer.rating}/5</span>}
              </div>
            </div>
          )}
        </div>

        {/* Right column: request form / role actions */}
        <aside className="lg:sticky lg:top-24 lg:h-fit">
          <div className="card p-6">
            {createdRequest ? (
              <div>
                <span className="chip bg-forest-100 text-forest-800">Request sent</span>
                <h2 className="mt-3 text-2xl text-forest-950">Your purchase request is pending</h2>
                <p className="mt-2 text-sm text-stone-600">
                  You offered <span className="font-semibold text-forest-950">{inr(createdRequest.offered_price, 2)}/{createdRequest.unit}</span> for{" "}
                  <span className="font-semibold text-forest-950">
                    {num(createdRequest.requested_quantity)} {createdRequest.unit}
                  </span>{" "}
                  of {createdRequest.listing_title}. The farmer has been notified and can accept or reject it.
                </p>
                <div className="mt-5 flex flex-wrap gap-2">
                  <Link to="/buyer" className="btn-primary">
                    Track in my dashboard
                  </Link>
                  <Link to="/marketplace" className="btn-secondary">
                    Browse more lots
                  </Link>
                </div>
              </div>
            ) : isOwner ? (
              <div>
                <span className="chip bg-forest-100 text-forest-800">Your listing</span>
                <h2 className="mt-3 text-2xl text-forest-950">Manage this lot</h2>
                <p className="mt-2 text-sm text-stone-600">
                  See which buyers the matching engine recommends for this lot, with the full score breakdown.
                </p>
                <div className="mt-5 flex flex-col gap-2">
                  <Link to={`/farmer/listings/${listing.id}/matches`} className="btn-primary">
                    View ranked buyer matches →
                  </Link>
                  <Link to="/farmer" className="btn-secondary">
                    Go to farmer dashboard
                  </Link>
                </div>
              </div>
            ) : canRequest && isBuyer ? (
              <form onSubmit={submitRequest}>
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-forest-600">Ready to buy?</p>
                <h2 className="mt-1 text-2xl text-forest-950">Send a purchase request</h2>
                <p className="mt-1 text-sm text-stone-600">No payment is taken now — the farmer reviews your request first.</p>
                <div className="mt-5 space-y-4">
                  <div>
                    <label className="label" htmlFor="pr-qty">
                      Quantity ({listing.unit})
                    </label>
                    <input
                      id="pr-qty"
                      type="number"
                      className="input"
                      min={listing.min_order_quantity}
                      max={listing.quantity_remaining}
                      step="any"
                      required
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                    />
                    <p className="mt-1 text-xs text-stone-500">
                      Min {num(listing.min_order_quantity)} · up to {num(listing.quantity_remaining)} {listing.unit} available
                    </p>
                  </div>
                  <div>
                    <label className="label" htmlFor="pr-price">
                      Offered price (₹ per {listing.unit})
                    </label>
                    <input
                      id="pr-price"
                      type="number"
                      className="input"
                      min={1}
                      step="0.5"
                      required
                      value={offeredPrice}
                      onChange={(e) => setOfferedPrice(e.target.value)}
                    />
                    <p className="mt-1 text-xs text-stone-500">Asking price: {inr(listing.expected_price, 2)}/{listing.unit}</p>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
                    <div>
                      <label className="label" htmlFor="pr-needed">
                        Needed by (optional)
                      </label>
                      <input id="pr-needed" type="date" className="input" value={neededBy} onChange={(e) => setNeededBy(e.target.value)} />
                    </div>
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <label className="label !mb-0" htmlFor="pr-delivery">
                          Pickup / delivery location *
                        </label>
                        <button
                          type="button"
                          disabled={locBusy}
                          onClick={async () => {
                            setLocBusy(true);
                            setFormError("");
                            try {
                              const loc = await detectCurrentLocation();
                              setDeliveryLocation(loc.label);
                            } catch (err) {
                              setFormError(errorMessage(err));
                            } finally {
                              setLocBusy(false);
                            }
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-forest-700 hover:underline disabled:opacity-50"
                        >
                          <MapPin className="h-3.5 w-3.5" />
                          {locBusy ? "Detecting…" : "Use GPS"}
                        </button>
                      </div>
                      <input
                        id="pr-delivery"
                        required
                        className="input mt-1.5"
                        placeholder="e.g. Koyambedu market, Chennai"
                        value={deliveryLocation}
                        onChange={(e) => setDeliveryLocation(e.target.value)}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="label" htmlFor="pr-message">
                      Message to farmer (optional)
                    </label>
                    <textarea
                      id="pr-message"
                      className="input min-h-20"
                      placeholder="e.g. Can arrange pickup within 2 days"
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                    />
                  </div>
                  {formError && <ErrorBanner message={formError} />}
                  <button type="submit" className="btn-primary w-full" disabled={submitting}>
                    {submitting ? "Sending request…" : "Send purchase request"}
                  </button>
                  <p className="text-xs text-stone-500">
                    By sending a request you agree to be contacted by the farmer about this lot. Stock is only reserved once an order is
                    placed.
                  </p>
                </div>
              </form>
            ) : !canRequest ? (
              <div>
                <span className="chip bg-stone-100 text-stone-600">Not orderable</span>
                <h2 className="mt-3 text-xl text-forest-950">This lot is not open for requests</h2>
                <p className="mt-2 text-sm text-stone-600">
                  {listing.availability_status !== "available"
                    ? `The lot is currently marked “${listing.availability_status.replace(/_/g, " ")}”.`
                    : "The remaining quantity is below the minimum order quantity."}
                </p>
                <Link to="/marketplace" className="btn-secondary mt-5">
                  Browse other lots
                </Link>
              </div>
            ) : !user ? (
              <div>
                <span className="chip bg-amber-100 text-amber-800">Buyers only</span>
                <h2 className="mt-3 text-2xl text-forest-950">Interested in this lot?</h2>
                <p className="mt-2 text-sm text-stone-600">Log in as a buyer account to send a purchase request to the farmer.</p>
                <div className="mt-5 flex flex-col gap-2">
                  <Link to="/login" state={{ from: `/marketplace/${listing.id}` }} className="btn-primary">
                    Log in to request
                  </Link>
                  <Link to="/register?role=buyer" className="btn-secondary">
                    Register as a buyer
                  </Link>
                </div>
              </div>
            ) : (
              <div>
                <span className="chip bg-stone-100 text-stone-600">Buyer accounts only</span>
                <h2 className="mt-3 text-xl text-forest-950">Purchase requests are for buyers</h2>
                <p className="mt-2 text-sm text-stone-600">
                  You are signed in as a {user.role_label.toLowerCase()}.{" "}
                  {isSeller
                    ? "Use your farmer dashboard to manage your own listings."
                    : "Switch to a buyer, wholesaler, retailer or processor account to request produce."}
                </p>
                <Link to={isSeller ? "/farmer" : "/marketplace"} className="btn-secondary mt-5">
                  {isSeller ? "Go to farmer dashboard" : "Back to marketplace"}
                </Link>
              </div>
            )}
          </div>

          <div className="mt-4 rounded-2xl border border-stone-200 bg-white/60 px-5 py-4 text-xs leading-relaxed text-stone-500">
            <p className="font-semibold text-stone-700">What happens next?</p>
            <ol className="mt-2 list-decimal space-y-1 pl-4">
              <li>The farmer accepts or rejects your request.</li>
              <li>If accepted, you place the order and stock is reserved for you.</li>
              <li>The order is confirmed, dispatched and delivered.</li>
              <li>
                {DEMO_TOOLS_ENABLED
                  ? "You pay via the labelled mock gateway, then mark the order completed."
                  : t("Payment processing is currently unavailable. The order cannot be completed online.")}
              </li>
            </ol>
          </div>
        </aside>
      </div>
    </div>
  );
}
