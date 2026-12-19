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

export function VerifyProfilePage() {
  const { user } = useAuth();
  const [note, setNote] = useState("");
  const [docUrl, setDocUrl] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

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
    <div className="mx-auto max-w-2xl px-4 py-10">
      <div className="card p-6 space-y-4">
        <h1 className="text-2xl text-forest-950">Profile Verification</h1>
        <p className="text-sm text-stone-600">Account: {user?.full_name} ({user?.role_label})</p>
        <form onSubmit={submit} className="space-y-4">
          <div><label className="label">Verification Note / Farm or Business ID</label><textarea required className="input" value={note} onChange={(e) => setNote(e.target.value)} /></div>
          <div><label className="label">Document Link (optional)</label><input className="input" value={docUrl} onChange={(e) => setDocUrl(e.target.value)} /></div>
          {error && <ErrorBanner message={error} />}
          {msg && <p className="rounded-lg bg-forest-50 p-3 text-sm text-forest-800">{msg}</p>}
          <button type="submit" className="btn-primary">Submit Verification</button>
        </form>
      </div>
    </div>
  );
}
