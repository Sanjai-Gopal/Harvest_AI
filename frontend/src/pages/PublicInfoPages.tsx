import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { ErrorBanner } from "../components/ui";

export function AboutPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-12 sm:px-6 lg:px-8">
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-forest-600">About HarvestAI</p>
      <h1 className="text-3xl text-forest-950">From Farm Surplus to Profitable Sales</h1>
      <p className="text-stone-700 leading-7">
        HarvestAI connects farmers, FPOs, buyers, cold-storage operators, and transport providers on one unified agricultural supply-chain platform to cut post-harvest spoilage and improve price transparency.
      </p>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="card p-5"><h2 className="font-semibold text-forest-950">Direct Trade</h2><p className="mt-1 text-sm text-stone-600">Publish produce lots and negotiate directly with verified wholesale, retail, and processor buyers.</p></div>
        <div className="card p-5"><h2 className="font-semibold text-forest-950">AI Intelligence</h2><p className="mt-1 text-sm text-stone-600">Mandi price comparison, demand forecasts, spoilage guard, NPK advisor, and multilingual assistant.</p></div>
        <div className="card p-5"><h2 className="font-semibold text-forest-950">Cold Chain & Fleet</h2><p className="mt-1 text-sm text-stone-600">Book nearby cold storage with atomic capacity locks and track refrigerated transport deliveries.</p></div>
      </div>
    </div>
  );
}

export function HowItWorksPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-12 sm:px-6 lg:px-8">
      <h1 className="text-3xl text-forest-950">How HarvestAI Works</h1>
      <ol className="space-y-4">
        <li className="card p-5"><strong>1. List Produce or Surplus:</strong> Farmers and FPOs publish harvested lots with grade, quantity, and location.</li>
        <li className="card p-5"><strong>2. Match & Compare:</strong> Explainable buyer matching and mandi profit calculators highlight the best selling channels.</li>
        <li className="card p-5"><strong>3. Store & Transport Safely:</strong> Reserve capacity-checked cold storage and dispatch verified transport vehicles.</li>
        <li className="card p-5"><strong>4. Fulfill & Review:</strong> Track orders through Pending → Accepted → Dispatched → Delivered → Completed.</li>
      </ol>
    </div>
  );
}

export function FeaturesPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-12 sm:px-6 lg:px-8">
      <h1 className="text-3xl text-forest-950">Platform Features</h1>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {["Agricultural Marketplace", "Urgent Surplus Alerts", "Agmarknet & ML Price Intel", "Explainable Buyer Matching", "Cold Storage Booking", "Transport & Delivery Tracking", "Crop & Soil Agronomy Tools", "Multilingual AI Assistant", "Role-Isolated Workspaces"].map((f) => (
          <div key={f} className="card p-5 font-medium text-forest-950">{f}</div>
        ))}
      </div>
    </div>
  );
}

export function PricingPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-12 sm:px-6 lg:px-8">
      <h1 className="text-3xl text-forest-950">Plans & Pricing</h1>
      <div className="grid gap-6 md:grid-cols-3">
        <div className="card p-6"><h2 className="text-xl font-semibold">Farmer Starter</h2><p className="mt-2 text-2xl font-bold text-forest-700">Free</p><p className="mt-2 text-sm text-stone-600">Listings, surplus alerts, buyer matching, agronomy tools, and storage search.</p></div>
        <div className="card p-6 border-forest-400"><h2 className="text-xl font-semibold">FPO & Cooperative</h2><p className="mt-2 text-2xl font-bold text-forest-700">₹1,499/mo</p><p className="mt-2 text-sm text-stone-600">Multi-farmer aggregation, analytics, and bulk logistics coordination.</p></div>
        <div className="card p-6"><h2 className="text-xl font-semibold">Enterprise Buyer</h2><p className="mt-2 text-2xl font-bold text-forest-700">Custom</p><p className="mt-2 text-sm text-stone-600">Priority surplus alerts, bulk procurement, and regional supply insights.</p></div>
      </div>
    </div>
  );
}

export function ContactPage() {
  const [sent, setSent] = useState(false);
  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 py-12 sm:px-6 lg:px-8">
      <h1 className="text-3xl text-forest-950">Contact & Support</h1>
      {sent ? (
        <div className="card p-6 text-forest-800">Thank you! Your support inquiry has been recorded.</div>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); setSent(true); }} className="card space-y-4 p-6">
          <div><label className="label">Name</label><input required className="input" /></div>
          <div><label className="label">Email</label><input type="email" required className="input" /></div>
          <div><label className="label">Message</label><textarea required className="input" rows={4} /></div>
          <button type="submit" className="btn-primary">Send Message</button>
        </form>
      )}
    </div>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [step, setStep] = useState<"request" | "reset" | "done">("request");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  async function requestReset(e: FormEvent) {
    e.preventDefault();
    setError("");
    setMsg("");
    try {
      const res = await api<{ message?: string; reset_token?: string }>("/auth/forgot-password", {
        method: "POST",
        body: { email },
      });
      setMsg(res.message || "Reset instructions generated.");
      if (res.reset_token) setToken(res.reset_token);
      setStep("reset");
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function completeReset(e: FormEvent) {
    e.preventDefault();
    setError("");
    setMsg("");
    try {
      const res = await api<{ message?: string }>("/auth/reset-password", {
        method: "POST",
        body: { token: token.trim(), new_password: newPassword },
      });
      setMsg(res.message || "Password has been reset. You can now sign in.");
      setStep("done");
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <div className="card p-6">
        <h1 className="text-2xl text-forest-950">Reset Password</h1>
        {step === "request" && (
          <form onSubmit={requestReset} className="mt-4 space-y-4">
            <div>
              <label className="label" htmlFor="fp-email">Account Email</label>
              <input id="fp-email" type="email" required className="input" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            {error && <ErrorBanner message={error} />}
            <button type="submit" className="btn-primary w-full">Request Password Reset</button>
          </form>
        )}
        {step === "reset" && (
          <form onSubmit={completeReset} className="mt-4 space-y-4">
            {msg && <p className="rounded-lg bg-forest-50 p-3 text-sm text-forest-800">{msg}</p>}
            <div>
              <label className="label" htmlFor="fp-token">Reset Token</label>
              <input id="fp-token" type="text" required className="input" placeholder="Paste reset token" value={token} onChange={(e) => setToken(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="fp-newpass">New Password (min 8 characters)</label>
              <input id="fp-newpass" type="password" required minLength={8} className="input" placeholder="••••••••" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            </div>
            {error && <ErrorBanner message={error} />}
            <button type="submit" className="btn-primary w-full">Set New Password</button>
          </form>
        )}
        {step === "done" && (
          <div className="mt-4 space-y-4">
            <p className="rounded-lg bg-forest-50 p-3 text-sm text-forest-800">{msg}</p>
            <Link to="/login" className="btn-primary inline-block w-full text-center">Sign In Now</Link>
          </div>
        )}
        <p className="mt-4 text-sm"><Link to="/login" className="text-forest-700 underline">Back to Login</Link></p>
      </div>
    </div>
  );
}

const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

function isValidAadhaarClient(digits: string): boolean {
  if (!/^\d{12}$/.test(digits)) return false;
  if (digits[0] === "0" || digits[0] === "1") return false;
  if (new Set(digits.split("")).size === 1) return false;
  let c = 0;
  for (let i = 0; i < digits.length; i++) {
    c = VERHOEFF_D[c][VERHOEFF_P[i % 8][Number(digits[digits.length - 1 - i])]];
  }
  return c === 0;
}

export function VerifyProfilePage() {
  const { user, refresh } = useAuth();
  const [aadhaarRaw, setAadhaarRaw] = useState("");
  const [showAadhaar, setShowAadhaar] = useState(false);
  const [consent, setConsent] = useState(false);
  const [aadhaarBusy, setAadhaarBusy] = useState(false);
  const [aadhaarMsg, setAadhaarMsg] = useState("");
  const [aadhaarErr, setAadhaarErr] = useState("");

  const [note, setNote] = useState("");
  const [docUrl, setDocUrl] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const digits = aadhaarRaw.replace(/\D/g, "").slice(0, 12);
  const formattedAadhaar = digits.replace(/(\d{4})(?=\d)/g, "$1 ");
  const checksumOk = digits.length === 12 && isValidAadhaarClient(digits);

  async function submitAadhaar(e: FormEvent) {
    e.preventDefault();
    setAadhaarErr("");
    setAadhaarMsg("");
    if (!checksumOk) {
      setAadhaarErr("Please enter a valid 12-digit Aadhaar number (Verhoeff checksum failed).");
      return;
    }
    if (!consent) {
      setAadhaarErr("Please confirm privacy consent before verifying.");
      return;
    }
    setAadhaarBusy(true);
    try {
      const res = await api<{ message: string }>("/auth/verify-aadhaar", {
        method: "POST",
        body: { aadhaar_number: digits, consent },
      });
      setAadhaarMsg(res.message);
      setAadhaarRaw("");
      await refresh();
    } catch (err) {
      setAadhaarErr(errorMessage(err));
    } finally {
      setAadhaarBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    try {
      const res = await api<any>("/auth/verify-profile", { method: "POST", body: { note, document_url: docUrl } });
      setMsg(res.message);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 py-10">
      <div className="card space-y-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-forest-700">Identity & Duplicate Prevention</p>
            <h1 className="mt-1 text-2xl text-forest-950">Aadhaar Verification</h1>
          </div>
          {user?.aadhaar_verified ? (
            <span className="chip bg-forest-100 text-forest-800">Verified · {user.aadhaar_masked || "XXXX XXXX"}</span>
          ) : (
            <span className="chip bg-amber-100 text-amber-800">Required to Buy / Sell / Organize</span>
          )}
        </div>

        <p className="text-sm text-stone-600">
          Account: <span className="font-semibold text-forest-950" data-no-translate="true">{user?.full_name}</span> ({user?.role_label})
        </p>

        <div className="grid gap-2 rounded-xl border border-stone-200 bg-cream-50 p-3 text-xs text-stone-600 sm:grid-cols-3">
          <span>Zero raw Aadhaar storage</span>
          <span>HMAC-SHA256 duplicate block</span>
          <span>UIDAI Verhoeff checksum</span>
        </div>

        {user?.aadhaar_verified ? (
          <div className="rounded-xl border border-forest-200 bg-forest-50 p-4 text-sm text-forest-900">
            Your Aadhaar (<span className="font-mono font-semibold">{user.aadhaar_masked}</span>) is verified. You can buy, sell, and organize on HarvestAI.
          </div>
        ) : (
          <form onSubmit={submitAadhaar} className="space-y-4">
            <div>
              <div className="flex items-center justify-between">
                <label className="label" htmlFor="aadhaar-input">12-Digit Aadhaar Number</label>
                <button
                  type="button"
                  onClick={() => setShowAadhaar((v) => !v)}
                  className="text-xs font-semibold text-forest-700 hover:underline"
                >
                  {showAadhaar ? "Hide" : "Show"}
                </button>
              </div>
              <input
                id="aadhaar-input"
                type={showAadhaar ? "text" : "password"}
                inputMode="numeric"
                autoComplete="off"
                className="input font-mono tracking-widest"
                placeholder="XXXX XXXX XXXX"
                value={showAadhaar ? formattedAadhaar : digits}
                onChange={(e) => setAadhaarRaw(e.target.value)}
                required
              />
              {digits.length > 0 && (
                <p className={`mt-1 text-xs ${checksumOk ? "text-forest-700" : "text-amber-700"}`}>
                  {digits.length}/12 digits · {checksumOk ? "Valid Verhoeff checksum" : "Enter a valid 12-digit Aadhaar number"}
                </p>
              )}
            </div>

            <label className="flex items-start gap-2.5 text-xs leading-relaxed text-stone-600">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-stone-300 text-forest-700"
              />
              <span>
                I consent to one-way cryptographic Aadhaar verification to prevent duplicate accounts. My raw 12-digit Aadhaar number is never stored or shared.
              </span>
            </label>

            {aadhaarErr && <ErrorBanner message={aadhaarErr} />}
            {aadhaarMsg && <p className="rounded-lg bg-forest-50 p-3 text-sm text-forest-800">{aadhaarMsg}</p>}

            <button type="submit" className="btn-primary" disabled={aadhaarBusy}>
              {aadhaarBusy ? "Verifying…" : "Verify Aadhaar"}
            </button>
          </form>
        )}
      </div>

      <div className="card space-y-4 p-6">
        <h2 className="text-xl text-forest-950">Farm / Organization Details (Optional)</h2>
        <form onSubmit={submit} className="space-y-4">
          <div><label className="label">Verification Note / Farm or Business ID</label><textarea required className="input" value={note} onChange={(e) => setNote(e.target.value)} /></div>
          <div><label className="label">Document Link (optional)</label><input className="input" value={docUrl} onChange={(e) => setDocUrl(e.target.value)} /></div>
          {error && <ErrorBanner message={error} />}
          {msg && <p className="rounded-lg bg-forest-50 p-3 text-sm text-forest-800">{msg}</p>}
          <button type="submit" className="btn-secondary">Submit Organization Note</button>
        </form>
      </div>
    </div>
  );
}
