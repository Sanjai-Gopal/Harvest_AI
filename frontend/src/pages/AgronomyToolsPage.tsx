import { useEffect, useState, type FormEvent } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, errorMessage } from "../lib/api";
import { ErrorBanner } from "../components/ui";

export function CropRecommendationPage() {
  const [soil, setSoil] = useState("Red Loam");
  const [season, setSeason] = useState("Kharif");
  const [temp, setTemp] = useState(28);
  const [rainfall] = useState(750);
  const [location, setLocation] = useState("Tamil Nadu");
  const [recs, setRecs] = useState<any[]>([]);
  const [disclaimer, setDisclaimer] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(e?: FormEvent) {
    if (e) e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await api<any>("/ai/crop-recommendation", {
        method: "POST",
        body: { soil_type: soil, season, temperature_c: Number(temp), rainfall_mm: Number(rainfall), location },
      });
      setRecs(res.recommendations || []);
      setDisclaimer(res.disclaimer || "");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void run();
  }, []);

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-forest-600">Farmer Agronomy</p>
        <h1 className="mt-1 text-3xl text-forest-950">Crop & Weather Suitability Planner</h1>
        <p className="mt-1 text-sm text-stone-600">Match soil, season, and temperature with live mandi prices.</p>
      </div>
      {error && <ErrorBanner message={error} />}
      <form onSubmit={run} className="card grid gap-4 p-5 sm:grid-cols-5">
        <div>
          <label className="label">Soil Type</label>
          <select className="input" value={soil} onChange={(e) => setSoil(e.target.value)}>
            <option>Red Loam</option><option>Alluvial</option><option>Black Cotton</option><option>Sandy Loam</option>
          </select>
        </div>
        <div>
          <label className="label">Season</label>
          <select className="input" value={season} onChange={(e) => setSeason(e.target.value)}>
            <option>Kharif</option><option>Rabi</option><option>Zaid</option>
          </select>
        </div>
        <div>
          <label className="label">Temp (°C)</label>
          <input type="number" className="input" value={temp} onChange={(e) => setTemp(Number(e.target.value))} />
        </div>
        <div>
          <label className="label">Location</label>
          <input className="input" value={location} onChange={(e) => setLocation(e.target.value)} />
        </div>
        <div className="flex items-end">
          <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? "Analyzing…" : "Recommend"}</button>
        </div>
      </form>
      <div className="grid gap-4 md:grid-cols-3">
        {recs.map((r) => (
          <div key={r.crop_name} className="card p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-forest-950">{r.crop_name}</h2>
              <span className="rounded-full bg-forest-100 px-2.5 py-0.5 text-xs font-bold text-forest-800">{r.suitability_score}/100</span>
            </div>
            <p className="mt-2 text-xs text-stone-600">Storage: {r.recommended_storage}</p>
            {r.latest_market_price_inr != null && (
              <p className="mt-1 text-sm font-semibold text-forest-700">Latest Mandi: ₹{r.latest_market_price_inr}/kg</p>
            )}
            <ul className="mt-3 space-y-1 text-xs text-stone-600">
              {(r.reasons || []).map((reason: string, i: number) => <li key={i}>• {reason}</li>)}
            </ul>
          </div>
        ))}
      </div>
      {disclaimer && <p className="text-xs text-stone-500">{disclaimer}</p>}
    </div>
  );
}

export function SpoilageGuardPage() {
  const [cropName, setCropName] = useState("Tomato");
  const [temp, setTemp] = useState(28);
  const [humidity, setHumidity] = useState(78);
  const [days, setDays] = useState(3);
  const [packaging, setPackaging] = useState("Plastic Crate");
  const [result, setResult] = useState<any>(null);
  const [leafRes, setLeafRes] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function assess(e?: FormEvent) {
    if (e) e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await api<any>("/ai/spoilage-risk", {
        method: "POST",
        body: { crop_name: cropName, storage_temp_c: temp, humidity_pct: humidity, days_since_harvest: days, packaging_type: packaging },
      });
      setResult(res);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function uploadLeaf(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const token = localStorage.getItem("harvestai_token");
      const r = await fetch("/api/ai/leaf-scan", {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: fd,
      });
      const json = await r.json();
      if (!r.ok) throw new Error(json.detail || "Scan failed");
      setLeafRes(json);
    } catch (err: any) {
      setError(err.message || "Scan failed");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void assess();
  }, []);

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-forest-600">Post-Harvest Protection</p>
        <h1 className="mt-1 text-3xl text-forest-950">Spoilage Guard & Visual Produce Scanner</h1>
      </div>
      {error && <ErrorBanner message={error} />}
      <div className="grid gap-6 lg:grid-cols-2">
        <form onSubmit={assess} className="card space-y-4 p-5">
          <h2 className="text-lg font-semibold text-forest-950">Shelf-Life & Spoilage Risk</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Crop</label>
              <select className="input" value={cropName} onChange={(e) => setCropName(e.target.value)}>
                <option>Tomato</option><option>Onion</option><option>Potato</option><option>Mango</option><option>Paddy</option><option>Turmeric</option>
              </select>
            </div>
            <div>
              <label className="label">Packaging</label>
              <select className="input" value={packaging} onChange={(e) => setPackaging(e.target.value)}>
                <option>Plastic Crate</option><option>Cold Box</option><option>Jute Sack</option><option>Open Basket</option>
              </select>
            </div>
            <div><label className="label">Storage Temp (°C)</label><input type="number" className="input" value={temp} onChange={(e) => setTemp(Number(e.target.value))} /></div>
            <div><label className="label">Humidity (%)</label><input type="number" className="input" value={humidity} onChange={(e) => setHumidity(Number(e.target.value))} /></div>
            <div><label className="label">Days Since Harvest</label><input type="number" className="input" value={days} onChange={(e) => setDays(Number(e.target.value))} /></div>
          </div>
          <button type="submit" className="btn-primary" disabled={busy}>Calculate Risk</button>
          {result && (
            <div className="rounded-xl border border-stone-200 bg-stone-50 p-4 text-sm">
              <p className="font-semibold text-forest-950">Risk Score: {result.risk_score}% ({result.risk_level.toUpperCase()})</p>
              <p className="mt-1 text-stone-700">Estimated Remaining Shelf Life: {result.estimated_remaining_shelf_life_days} days</p>
              <p className="mt-1 text-forest-800">{result.recommended_action}</p>
            </div>
          )}
        </form>

        <div className="card space-y-4 p-5">
          <h2 className="text-lg font-semibold text-forest-950">Gemini Vision Produce / Leaf Scanner</h2>
          <p className="text-sm text-stone-600">Upload a crop leaf or harvested lot photo (JPEG, PNG, WEBP up to 5 MB).</p>
          <input type="file" accept="image/jpeg,image/png,image/webp" className="input" onChange={(e) => void uploadLeaf(e.target.files?.[0])} />
          {leafRes && (
            <div className="rounded-xl border border-stone-200 bg-stone-50 p-4 text-sm">
              <p className="text-xs font-bold uppercase text-forest-700">{leafRes.engine}</p>
              <p className="mt-2 whitespace-pre-line text-stone-800">{leafRes.analysis}</p>
              <p className="mt-2 text-xs text-stone-500">{leafRes.disclaimer}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function ProfitCalculatorPage() {
  const [cropName, setCropName] = useState("Tomato");
  const [qty, setQty] = useState(1000);
  const [dist, setDist] = useState(80);
  const [storageDays, setStorageDays] = useState(3);
  const [scenarios, setScenarios] = useState<any[]>([]);
  const [error, setError] = useState("");

  async function calc(e?: FormEvent) {
    if (e) e.preventDefault();
    setError("");
    try {
      const res = await api<any>("/ai/profit-calculator", {
        method: "POST",
        body: { crop_name: cropName, quantity_kg: qty, distance_km: dist, storage_days: storageDays },
      });
      setScenarios(res.scenarios || []);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  useEffect(() => {
    void calc();
  }, []);

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-forest-600">Net Margin Simulator</p>
        <h1 className="mt-1 text-3xl text-forest-950">Mandi Profit Calculator</h1>
      </div>
      {error && <ErrorBanner message={error} />}
      <form onSubmit={calc} className="card grid gap-4 p-5 sm:grid-cols-5">
        <div>
          <label className="label">Crop</label>
          <select className="input" value={cropName} onChange={(e) => setCropName(e.target.value)}>
            <option>Tomato</option><option>Onion</option><option>Potato</option><option>Paddy</option><option>Mango</option>
          </select>
        </div>
        <div><label className="label">Quantity (kg)</label><input type="number" className="input" value={qty} onChange={(e) => setQty(Number(e.target.value))} /></div>
        <div><label className="label">Distance (km)</label><input type="number" className="input" value={dist} onChange={(e) => setDist(Number(e.target.value))} /></div>
        <div><label className="label">Storage (days)</label><input type="number" className="input" value={storageDays} onChange={(e) => setStorageDays(Number(e.target.value))} /></div>
        <div className="flex items-end"><button type="submit" className="btn-primary w-full">Simulate</button></div>
      </form>
      {scenarios.length > 0 && (
        <div className="card p-5">
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={scenarios.slice(0, 6)}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="market_name" />
                <YAxis />
                <Tooltip />
                <Bar dataKey="net_profit_inr" fill="#2D6A4F" name="Net Profit (₹)" />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead><tr className="border-b text-xs uppercase text-stone-500"><th className="py-2">Market</th><th>Price/kg</th><th>Gross (₹)</th><th>Transport + Storage</th><th>Net Profit (₹)</th></tr></thead>
              <tbody>
                {scenarios.map((s) => (
                  <tr key={s.market_name} className="border-b last:border-0">
                    <td className="py-2 font-medium">{s.market_name}</td>
                    <td>₹{s.price_per_kg}</td>
                    <td>₹{s.gross_revenue_inr}</td>
                    <td>₹{s.transport_cost_inr + s.storage_cost_inr}</td>
                    <td className="font-semibold text-forest-800">₹{s.net_profit_inr}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export function NPKAdvisorPage() {
  const [n, setN] = useState(75);
  const [p, setP] = useState(35);
  const [k, setK] = useState(45);
  const [ph, setPh] = useState(6.5);
  const [rain, setRain] = useState(700);
  const [res, setRes] = useState<any>(null);

  async function submit(e?: FormEvent) {
    if (e) e.preventDefault();
    const data = await api<any>("/ai/npk-advisor", {
      method: "POST",
      body: { nitrogen: n, phosphorus: p, potassium: k, ph, rainfall_mm: rain },
    });
    setRes(data);
  }

  useEffect(() => {
    void submit();
  }, []);

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-forest-600">Soil Health</p>
        <h1 className="mt-1 text-3xl text-forest-950">NPK & Soil pH Advisor</h1>
      </div>
      <form onSubmit={submit} className="card grid gap-4 p-5 sm:grid-cols-6">
        <div><label className="label">Nitrogen (N)</label><input type="number" className="input" value={n} onChange={(e) => setN(Number(e.target.value))} /></div>
        <div><label className="label">Phosphorus (P)</label><input type="number" className="input" value={p} onChange={(e) => setP(Number(e.target.value))} /></div>
        <div><label className="label">Potassium (K)</label><input type="number" className="input" value={k} onChange={(e) => setK(Number(e.target.value))} /></div>
        <div><label className="label">Soil pH</label><input type="number" step="0.1" className="input" value={ph} onChange={(e) => setPh(Number(e.target.value))} /></div>
        <div><label className="label">Rainfall (mm)</label><input type="number" className="input" value={rain} onChange={(e) => setRain(Number(e.target.value))} /></div>
        <div className="flex items-end"><button type="submit" className="btn-primary w-full">Analyze</button></div>
      </form>
      {res && (
        <div className="card space-y-4 p-5">
          <div className="grid gap-3 sm:grid-cols-3">
            {(res.nutrients || []).map((item: any) => (
              <div key={item.nutrient} className="rounded-xl border border-stone-200 p-3">
                <p className="text-xs text-stone-500">{item.nutrient}</p>
                <p className="text-lg font-bold text-forest-950">{item.value} — {item.status}</p>
              </div>
            ))}
          </div>
          <p className="text-sm text-stone-700"><strong>pH Assessment:</strong> {res.ph_assessment}</p>
          <p className="text-sm text-stone-700"><strong>Recommended Crops:</strong> {(res.recommended_crops || []).join(", ")}</p>
          <ul className="space-y-1 text-sm text-forest-900">
            {(res.action_plan || []).map((a: string, i: number) => <li key={i}>• {a}</li>)}
          </ul>
          <p className="text-xs text-stone-500">{res.disclaimer}</p>
        </div>
      )}
    </div>
  );
}

export function GovtSchemesPage() {
  const [search, setSearch] = useState("");
  const [data, setData] = useState<any>({ schemes: [], msp_comparison: [] });

  useEffect(() => {
    api<any>(`/ai/govt-schemes${search ? `?search=${encodeURIComponent(search)}` : ""}`).then(setData).catch(() => {});
  }, [search]);

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-forest-600">Farmer Support</p>
          <h1 className="mt-1 text-3xl text-forest-950">Government Schemes & MSP Benchmarks</h1>
        </div>
        <input className="input max-w-xs" placeholder="Filter schemes…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {(data.schemes || []).map((s: any) => (
          <div key={s.code} className="card p-5">
            <span className="rounded-full bg-forest-100 px-2.5 py-0.5 text-xs font-bold text-forest-800">{s.code} · {s.category}</span>
            <h2 className="mt-2 text-lg font-semibold text-forest-950">{s.name}</h2>
            <p className="mt-1 text-sm text-stone-600">{s.benefit}</p>
            <a href={s.portal} target="_blank" rel="noreferrer" className="mt-3 inline-block text-xs font-semibold text-forest-700 underline">Official Portal →</a>
          </div>
        ))}
      </div>
      <div className="card p-5">
        <h2 className="text-lg font-semibold text-forest-950">MSP / Benchmark vs Latest Mandi Price</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead><tr className="border-b text-xs uppercase text-stone-500"><th className="py-2">Crop</th><th>Season</th><th>Benchmark (₹/kg)</th><th>Latest Mandi (₹/kg)</th><th>Spread</th></tr></thead>
            <tbody>
              {(data.msp_comparison || []).map((m: any) => (
                <tr key={m.crop} className="border-b last:border-0">
                  <td className="py-2 font-medium">{m.crop}</td>
                  <td>{m.season}</td>
                  <td>₹{m.benchmark_inr_per_kg}</td>
                  <td>{m.latest_mandi_inr_per_kg != null ? `₹${m.latest_mandi_inr_per_kg}` : "N/A"}</td>
                  <td className={m.spread_inr != null && m.spread_inr >= 0 ? "font-semibold text-forest-700" : "font-semibold text-amber-700"}>
                    {m.spread_inr != null ? `${m.spread_inr >= 0 ? "+" : ""}₹${m.spread_inr}` : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
