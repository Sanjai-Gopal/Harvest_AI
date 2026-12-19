import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { homeForRole, useAuth } from "../context/AuthContext";
import { api, errorMessage } from "../lib/api";
import { LANGUAGES, useI18n } from "../lib/i18n";
import type { AuthResponse, RegisterPayload } from "../types";
import { ErrorBanner } from "../components/ui";

const ROLE_OPTIONS = [
  { value: "farmer", label: "Farmer — I grow and sell produce" },
  { value: "fpo_admin", label: "FPO admin — I coordinate a farmer producer organisation" },
  { value: "wholesaler", label: "Wholesaler — I buy in bulk" },
  { value: "retailer", label: "Retailer — I stock a shop or chain" },
  { value: "processor", label: "Processor — I process or add value" },
  { value: "buyer", label: "Buyer — other institutional buyer" },
  { value: "storage_provider", label: "Storage provider — I operate warehouses or cold storage" },
  { value: "transport_provider", label: "Transport provider — I operate produce vehicles" },
];

const BUYER_ROLE_SET = new Set(["buyer", "wholesaler", "retailer", "processor"]);

export default function RegisterPage() {
  const { user, register, setSession } = useAuth();
  const { language, setLanguage, t } = useI18n();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialRole = searchParams.get("role");

  const [role, setRole] = useState(ROLE_OPTIONS.some((r) => r.value === initialRole) ? (initialRole as string) : "farmer");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [googleClientId, setGoogleClientId] = useState<string | null>(null);
  const googleBtnRef = useRef<HTMLDivElement | null>(null);

  // Farmer fields
  const [farmName, setFarmName] = useState("");
  const [village, setVillage] = useState("");
  const [district, setDistrict] = useState("");
  const [stateName, setStateName] = useState("Tamil Nadu");
  const [primaryCrops, setPrimaryCrops] = useState("");

  // Buyer fields
  const [businessName, setBusinessName] = useState("");
  const [city, setCity] = useState("");
  const [preferredCrops, setPreferredCrops] = useState("");
  const [monthlyVolume, setMonthlyVolume] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [deliveryPreference, setDeliveryPreference] = useState("pickup");

  // Storage / transport provider fields
  const [providerCompany, setProviderCompany] = useState("");
  const [serviceAreas, setServiceAreas] = useState("");
  const [baseRate, setBaseRate] = useState("18");
  const [minCharge, setMinCharge] = useState("500");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ google_enabled: boolean; google_client_id: string | null }>("/auth/providers")
      .then((p) => {
        if (p.google_enabled && p.google_client_id) setGoogleClientId(p.google_client_id);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!googleClientId || !googleBtnRef.current) return;
    const renderBtn = () => {
      if (!window.google?.accounts?.id || !googleBtnRef.current) return;
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: async (response: { credential?: string }) => {
          if (!response.credential) return;
          setBusy(true);
          setError("");
          try {
            const auth = await api<AuthResponse>("/auth/google", {
              method: "POST",
              body: { id_token: response.credential, role, preferred_language: language, allow_signup: true },
            });
            const u = setSession(auth);
            navigate(homeForRole(u.role), { replace: true });
          } catch (err) {
            setError(errorMessage(err));
          } finally {
            setBusy(false);
          }
        },
      });
      googleBtnRef.current.innerHTML = "";
      window.google.accounts.id.renderButton(googleBtnRef.current, { theme: "outline", size: "large", text: "signup_with", width: 320 });
    };
    if (window.google?.accounts?.id) {
      renderBtn();
      return;
    }
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = renderBtn;
    document.head.appendChild(script);
  }, [googleClientId, role, language, navigate, setSession]);

  const isSeller = role === "farmer" || role === "fpo_admin";
  const isBuyer = BUYER_ROLE_SET.has(role);
  const isStorageProvider = role === "storage_provider";
  const isTransportProvider = role === "transport_provider";
  const isProvider = isStorageProvider || isTransportProvider;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const payload: RegisterPayload = {
      role,
      email: email.trim(),
      password,
      full_name: fullName.trim(),
      phone: "",
      preferred_language: language,
    };
    if (isSeller) {
      payload.farmer_profile = {
        farm_name: farmName.trim(),
        village: village.trim(),
        district: district.trim(),
        state: stateName.trim(),
        primary_crops: primaryCrops.trim(),
      };
    }
    if (isBuyer) {
      payload.buyer_profile = {
        business_name: businessName.trim(),
        buyer_type: role,
        city: city.trim(),
        district: district.trim(),
        state: stateName.trim(),
        preferred_crops: preferredCrops.trim(),
        monthly_volume_kg: monthlyVolume ? Number(monthlyVolume) : 0,
        max_price_per_kg: maxPrice ? Number(maxPrice) : null,
        delivery_preference: deliveryPreference,
      };
    }
    if (isStorageProvider) {
      payload.storage_profile = {
        company_name: providerCompany.trim(),
        contact_person: fullName.trim(),
        contact_phone: "",
        district: district.trim(),
        state: stateName.trim(),
        service_areas: serviceAreas.split(",").map((item) => item.trim()).filter(Boolean),
      };
    }
    if (isTransportProvider) {
      payload.transport_profile = {
        company_name: providerCompany.trim(),
        service_areas: serviceAreas.split(",").map((item) => item.trim()).filter(Boolean),
        base_rate_per_km: Number(baseRate) || 18,
        min_charge: Number(minCharge) || 0,
      };
    }
    try {
      const created = await register(payload);
      navigate(homeForRole(created.role), { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (user) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <p className="text-sm text-stone-600">
          {t("You are already signed in as")} <span className="font-semibold text-forest-950">{user.full_name}</span>.
        </p>
        <Link to={homeForRole(user.role)} className="btn-primary mt-4">
          {t("Go to my dashboard")}
        </Link>
      </div>
    );
  }

  return (
    <div className="relative isolate overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-96 bg-[radial-gradient(ellipse_at_top_left,rgba(47,99,61,0.10),transparent_58%)]"
      />
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <div className="max-w-2xl">
          <p className="inline-flex items-center gap-2 rounded-full border border-forest-200 bg-forest-50 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.18em] text-forest-700">
            <span className="h-1.5 w-1.5 rounded-full bg-forest-600" />
            {t("Create your account")}
          </p>
          <h1 className="mt-4 text-3xl font-bold tracking-tight text-forest-950 sm:text-4xl">
            {t("Join HarvestAI")}
          </h1>
          <p className="mt-2.5 text-sm leading-6 text-stone-600 sm:text-base">
            {t("One account per person. Your role decides which workspace you get — farmers list produce, buyers discover and request it.")}
          </p>
        </div>

        <div className="mt-8 grid items-start gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,0.7fr)] lg:gap-8">
          <form onSubmit={submit} className="space-y-6 rounded-[1.75rem] border border-stone-200/80 bg-white/95 p-6 shadow-[0_20px_60px_-32px_rgba(13,28,18,0.22)] sm:p-8" noValidate>
            <div>
              <label className="label" htmlFor="reg-role">
                {t("I am registering as")}
              </label>
              <select id="reg-role" className="input !h-12 font-medium" value={role} onChange={(e) => setRole(e.target.value)}>
                {ROLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {t(opt.label)}
                  </option>
                ))}
              </select>
            </div>

            {googleClientId && (
              <div className="rounded-2xl border border-stone-200/80 bg-stone-50/70 p-4">
                <p className="mb-2.5 text-xs font-semibold text-forest-900">
                  {t("Instant sign-up with Google (uses your selected role above)")}
                </p>
                <div ref={googleBtnRef} />
                <div className="relative mt-4 flex items-center">
                  <div className="flex-grow border-t border-stone-200" />
                  <span className="mx-3 shrink-0 text-[11px] font-medium uppercase tracking-wider text-stone-400">
                    {t("Or register with email")}
                  </span>
                  <div className="flex-grow border-t border-stone-200" />
                </div>
              </div>
            )}

        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-3 text-sm font-bold text-forest-900">{t("Account details")}</legend>
          <div>
            <label className="label" htmlFor="reg-name">
              {t("Full name")}
            </label>
            <input id="reg-name" className="input" required minLength={2} value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="e.g. Murugan Selvam" />
          </div>
          <div>
            <label className="label" htmlFor="reg-email">
              {t("Email")}
            </label>
            <input id="reg-email" type="email" className="input" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" />
          </div>
          <div>
            <label className="label" htmlFor="reg-password">
              {t("Password")}
            </label>
            <input id="reg-password" type="password" className="input" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" autoComplete="new-password" />
          </div>
          <div>
            <label className="label" htmlFor="reg-language">
              {t("Preferred language")}
            </label>
            <select
              id="reg-language"
              className="input"
              value={language}
              onChange={(e) => setLanguage(e.target.value as typeof language)}
            >
              {LANGUAGES.map((option) => (
                <option key={option.code} value={option.code}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </fieldset>

        {isSeller && (
          <fieldset className="grid gap-4 border-t border-stone-100 pt-6 sm:grid-cols-2">
            <legend className="mb-3 text-sm font-bold text-forest-900">{t(role === "fpo_admin" ? "Farm / FPO details" : "Farm details")}</legend>
            <div>
              <label className="label" htmlFor="reg-farm">
                {t(role === "fpo_admin" ? "FPO / organisation name" : "Farm name")}
              </label>
              <input id="reg-farm" className="input" required value={farmName} onChange={(e) => setFarmName(e.target.value)} placeholder="e.g. Murugan Farms" />
            </div>
            <div>
              <label className="label" htmlFor="reg-village">
                {t("Village / town")}
              </label>
              <input id="reg-village" className="input" value={village} onChange={(e) => setVillage(e.target.value)} placeholder="e.g. Thiruvaiyaru" />
            </div>
            <div>
              <label className="label" htmlFor="reg-district">
                {t("District")}
              </label>
              <input id="reg-district" className="input" required value={district} onChange={(e) => setDistrict(e.target.value)} placeholder="e.g. Thanjavur" />
            </div>
            <div>
              <label className="label" htmlFor="reg-state">
                {t("State")}
              </label>
              <input id="reg-state" className="input" value={stateName} onChange={(e) => setStateName(e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="reg-crops">
                {t("Primary crops")}
              </label>
              <input id="reg-crops" className="input" value={primaryCrops} onChange={(e) => setPrimaryCrops(e.target.value)} placeholder="e.g. Paddy, Banana, Black Gram" />
              <p className="mt-1 text-xs text-stone-500">{t("Comma-separated. Shown on your profile to help buyers.")}</p>
            </div>
          </fieldset>
        )}

        {isBuyer && (
          <fieldset className="grid gap-4 border-t border-stone-100 pt-6 sm:grid-cols-2">
            <legend className="mb-3 text-sm font-bold text-forest-900">{t("Buying requirements")}</legend>
            <div>
              <label className="label" htmlFor="reg-business">
                {t("Business name")}
              </label>
              <input id="reg-business" className="input" required value={businessName} onChange={(e) => setBusinessName(e.target.value)} placeholder="e.g. Ravi Wholesale Traders" />
            </div>
            <div>
              <label className="label" htmlFor="reg-city">
                {t("City / town")}
              </label>
              <input id="reg-city" className="input" value={city} onChange={(e) => setCity(e.target.value)} placeholder="e.g. Chennai" />
            </div>
            <div>
              <label className="label" htmlFor="reg-bdistrict">
                {t("District")}
              </label>
              <input id="reg-bdistrict" className="input" value={district} onChange={(e) => setDistrict(e.target.value)} placeholder="e.g. Chennai" />
            </div>
            <div>
              <label className="label" htmlFor="reg-bstate">
                {t("State")}
              </label>
              <input id="reg-bstate" className="input" value={stateName} onChange={(e) => setStateName(e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="reg-pref">
                {t("Crops you buy")}
              </label>
              <input id="reg-pref" className="input" value={preferredCrops} onChange={(e) => setPreferredCrops(e.target.value)} placeholder="e.g. Tomato, Onion, Banana" />
              <p className="mt-1 text-xs text-stone-500">{t("Used by the matching engine. Leave blank to be treated as open to any crop.")}</p>
            </div>
            <div>
              <label className="label" htmlFor="reg-volume">
                {t("Monthly purchase volume (kg)")}
              </label>
              <input id="reg-volume" type="number" min={0} className="input" value={monthlyVolume} onChange={(e) => setMonthlyVolume(e.target.value)} placeholder="e.g. 15000" />
            </div>
            <div>
              <label className="label" htmlFor="reg-maxprice">
                {t("Maximum price per kg (₹)")}
              </label>
              <input id="reg-maxprice" type="number" min={0} step="0.5" className="input" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} placeholder="e.g. 35" />
            </div>
            <div>
              <label className="label" htmlFor="reg-delivery">
                {t("Delivery preference")}
              </label>
              <select id="reg-delivery" className="input" value={deliveryPreference} onChange={(e) => setDeliveryPreference(e.target.value)}>
                <option value="pickup">{t("Pickup from farm")}</option>
                <option value="delivery">{t("Delivery to my location")}</option>
              </select>
            </div>
          </fieldset>
        )}

        {isProvider && (
          <fieldset className="grid gap-4 border-t border-stone-100 pt-6 sm:grid-cols-2">
            <legend className="mb-3 text-sm font-bold text-forest-900">{t(isStorageProvider ? "Storage business details" : "Transport business details")}</legend>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="reg-provider-company">{t("Company name")}</label>
              <input id="reg-provider-company" className="input" required value={providerCompany} onChange={(e) => setProviderCompany(e.target.value)} placeholder={isStorageProvider ? "e.g. Cauvery Cold Chain" : "e.g. Cauvery Logistics"} />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="reg-service-areas">{t("Service areas (comma separated)")}</label>
              <input id="reg-service-areas" className="input" value={serviceAreas} onChange={(e) => setServiceAreas(e.target.value)} placeholder="Thanjavur, Chennai, Madurai" />
            </div>
            {isStorageProvider && (
              <>
                <div><label className="label" htmlFor="reg-provider-district">{t("District")}</label><input id="reg-provider-district" className="input" value={district} onChange={(e) => setDistrict(e.target.value)} /></div>
                <div><label className="label" htmlFor="reg-provider-state">{t("State")}</label><input id="reg-provider-state" className="input" value={stateName} onChange={(e) => setStateName(e.target.value)} /></div>
              </>
            )}
            {isTransportProvider && (
              <>
                <div><label className="label" htmlFor="reg-base-rate">{t("Base rate (₹/km)")}</label><input id="reg-base-rate" type="number" min={0.01} step="any" className="input" required value={baseRate} onChange={(e) => setBaseRate(e.target.value)} /></div>
                <div><label className="label" htmlFor="reg-min-charge">{t("Minimum charge (₹)")}</label><input id="reg-min-charge" type="number" min={0} step="any" className="input" required value={minCharge} onChange={(e) => setMinCharge(e.target.value)} /></div>
              </>
            )}
            <p className="text-xs text-stone-500 sm:col-span-2">
              {t("Your provider workspace lets you")} {t(isStorageProvider ? "add facilities and manage storage bookings" : "register vehicles and manage delivery bookings")}. {t("Administrator verification happens separately.")}
            </p>
          </fieldset>
        )}

            {error && <ErrorBanner message={error} />}

            <div className="flex flex-col-reverse gap-3 border-t border-stone-100 pt-6 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-stone-600">
                {t("Already have an account?")}{" "}
                <Link to="/login" className="font-semibold text-forest-700 underline decoration-forest-300 underline-offset-4 transition hover:text-forest-950">
                  {t("Log in")}
                </Link>
              </p>
              <button type="submit" className="btn-primary min-h-11 !rounded-xl px-6" disabled={busy}>
                {busy ? t("Creating account…") : t("Create account")}
              </button>
            </div>
          </form>

          <aside
            aria-label="Workspace preview"
            className="relative isolate overflow-hidden rounded-[1.75rem] bg-forest-950 p-6 text-white shadow-[0_20px_60px_-32px_rgba(13,28,18,0.5)] sm:p-7 lg:sticky lg:top-24"
            style={{
              backgroundImage:
                "radial-gradient(circle at 85% 15%, rgba(166, 199, 133, 0.24), transparent 45%), linear-gradient(150deg, #0d2117 0%, #163826 55%, #1f4b33 100%)",
            }}
          >
            <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.16em] text-forest-100">
              <span className="h-1.5 w-1.5 rounded-full bg-lime-300" />
              {t("Your workspace")}
            </p>
            <h2 className="mt-4 text-xl font-bold tracking-tight text-white">
              {t(
                isSeller
                  ? "Farmer & FPO Workspace"
                  : isBuyer
                    ? "Buyer & Procurement Desk"
                    : isStorageProvider
                      ? "Cold Storage & Warehouse Desk"
                      : "Fleet & Transport Dispatch",
              )}
            </h2>
            <p className="mt-2 text-xs leading-5 text-forest-100/80">
              {isSeller
                ? "List harvest lots, publish urgent surplus alerts, and review AI-ranked buyer matches before spoilage."
                : isBuyer
                  ? "Browse verified farm lots, compare regional mandi prices, send purchase requests, and track deliveries."
                  : isStorageProvider
                    ? "Publish facility capacity, manage crop-safe temperature slots, and accept farmer storage bookings."
                    : "Register refrigerated or standard vehicles, quote per-km rates, and update live delivery tracking."}
            </p>

            <ul className="mt-5 space-y-2.5">
              {(isSeller
                ? [
                    "Publish produce & urgent surplus lots",
                    "AI Price Intelligence & selling advice",
                    "Explainable buyer ranking & direct orders",
                    "Book nearby cold storage & transport",
                  ]
                : isBuyer
                  ? [
                      "Filter verified produce & surplus deals",
                      "Compare market-to-market crop prices",
                      "Bulk purchase requests & order tracking",
                      "Direct coordination with FPOs & farmers",
                    ]
                  : isStorageProvider
                    ? [
                        "List cold & ambient storage capacity",
                        "Approve or decline farmer bookings",
                        "Track utilization & facility revenue",
                        "Integrated map discovery for growers",
                      ]
                    : [
                        "Register trucks, tempos & reefers",
                        "Transparent per-km & minimum quotes",
                        "Accept dispatch requests & update status",
                        "Live route & delivery status tracking",
                      ]
              ).map((item) => (
                <li key={item} className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2.5 text-xs text-white/95">
                  <span className="mt-0.5 text-lime-300">✓</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>

            <div className="mt-6 border-t border-white/10 pt-4 text-[11px] text-forest-200/80">
              Strict 1-role-per-account isolation ensures every dashboard shows only tools authorized for your role.
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
