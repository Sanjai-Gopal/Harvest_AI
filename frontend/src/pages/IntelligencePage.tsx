import { useEffect, useMemo, useState, type FormEvent } from "react";
import { DemoTag, EmptyState, ErrorBanner, PageHeader, Spinner } from "../components/ui";
import { api, errorMessage, qs } from "../lib/api";
import { LANGUAGES, useI18n } from "../lib/i18n";
import { DEMO_TOOLS_ENABLED } from "../lib/runtime";
import { formatDate, inr, num } from "../lib/format";
import type {
  AssistantResponse,
  Crop,
  ForecastPoint,
  MarketInfo,
  PriceComparisonResponse,
  PriceForecastResponse,
  SellingRecommendationResponse,
} from "../types";

function fmtMetric(value: number | null | undefined, digits = 2, suffix = ""): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${value.toFixed(digits)}${suffix}`;
}

function PriceChart({ history, forecast, unit }: { history: ForecastPoint[]; forecast: ForecastPoint[]; unit: string }) {
  const points = useMemo(() => [...history, ...forecast], [history, forecast]);
  if (points.length === 0) return null;

  const W = 760;
  const H = 300;
  const padL = 56;
  const padR = 18;
  const padT = 18;
  const padB = 36;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const raw = points.flatMap((p) => [p.value, p.lower, p.upper]);
  let lo = Math.min(...raw);
  let hi = Math.max(...raw);
  if (hi - lo < 0.01) {
    hi += 1;
    lo = Math.max(0, lo - 1);
  }
  const pad = (hi - lo) * 0.06;
  lo = Math.max(0, lo - pad);
  hi = hi + pad;

  const xAt = (i: number) => padL + (points.length === 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
  const yAt = (v: number) => padT + (1 - (v - lo) / (hi - lo)) * innerH;

  const histLine = history.map((p, i) => `${i === 0 ? "M" : "L"} ${xAt(i).toFixed(1)} ${yAt(p.value).toFixed(1)}`).join(" ");
  const fStart = history.length;
  const fcLine = forecast
    .map((p, i) => {
      const idx = fStart + i;
      const cmd = i === 0 && history.length === 0 ? "M" : "L";
      return `${cmd} ${xAt(idx).toFixed(1)} ${yAt(p.value).toFixed(1)}`;
    })
    .join(" ");
  const fcConnected =
    history.length > 0 && forecast.length > 0
      ? `M ${xAt(history.length - 1).toFixed(1)} ${yAt(history[history.length - 1].value).toFixed(1)} ${fcLine.replace(/^M/, "L")}`
      : fcLine;

  const upper = forecast.map((p, i) => `${xAt(fStart + i).toFixed(1)},${yAt(p.upper).toFixed(1)}`);
  const lower = [...forecast].reverse().map((p, i) => `${xAt(fStart + forecast.length - 1 - i).toFixed(1)},${yAt(p.lower).toFixed(1)}`);
  const band = forecast.length > 0 ? [...upper, ...lower].join(" ") : "";

  const ticks = [0, 1, 2, 3, 4].map((i) => lo + ((hi - lo) * i) / 4);
  const lastAll = points[points.length - 1];
  const dateMarks: { idx: number; label: string }[] = [];
  if (history.length > 0) dateMarks.push({ idx: 0, label: formatDate(history[0].date) });
  if (forecast.length > 0) {
    if (history.length > 0) dateMarks.push({ idx: Math.max(0, fStart - 1), label: formatDate(history[history.length - 1].date) });
    dateMarks.push({ idx: points.length - 1, label: formatDate(lastAll.date) });
  } else if (points.length > 0) {
    dateMarks.push({ idx: points.length - 1, label: formatDate(lastAll.date) });
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-4 text-xs text-stone-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-5 bg-forest-700" /> Historical modal price
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-5 border-t-2 border-dashed border-amber-500" /> Forecast (estimate)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-4 rounded-sm bg-amber-200" /> 80% interval
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Price history and forecast in rupees per ${unit}`}>
        {ticks.map((t, i) => {
          const y = yAt(t);
          return (
            <g key={i}>
              <line x1={padL} x2={W - padR} y1={y} y2={y} stroke="#e7e5e4" strokeWidth="1" />
              <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="11" fill="#78716c">
                ₹{t.toFixed(1)}
              </text>
            </g>
          );
        })}
        {band && <polygon points={band} fill="#fde68a" fillOpacity="0.45" />}
        {histLine && <path d={histLine} fill="none" stroke="#274f32" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />}
        {fcConnected && (
          <path d={fcConnected} fill="none" stroke="#d97706" strokeWidth="2.2" strokeDasharray="6 5" strokeLinejoin="round" strokeLinecap="round" />
        )}
        {forecast.length > 0 && (
          <circle cx={xAt(fStart)} cy={yAt(forecast[0].value)} r="3.5" fill="#d97706" />
        )}
        {dateMarks.map((m, i) => (
          <text
            key={`${m.idx}-${i}`}
            x={xAt(m.idx)}
            y={H - 10}
            textAnchor={m.idx === 0 ? "start" : m.idx === points.length - 1 ? "end" : "middle"}
            fontSize="11"
            fill="#78716c"
          >
            {m.label}
          </text>
        ))}
      </svg>
    </div>
  );
}

const EXAMPLE_PROMPTS = [
  "What is the price of tomato?",
  "How do I sell my surplus?",
  "வணக்கம்",
  "Show open orders",
];

export default function IntelligencePage() {
  const { language, setLanguage, t } = useI18n();
  const [crops, setCrops] = useState<Crop[]>([]);
  const [markets, setMarkets] = useState<MarketInfo[]>([]);
  const [initLoading, setInitLoading] = useState(true);
  const [initError, setInitError] = useState("");

  const [cropId, setCropId] = useState("");
  const [market, setMarket] = useState("");
  const [horizon, setHorizon] = useState("14");
  const [reloadKey, setReloadKey] = useState(0);

  const [forecast, setForecast] = useState<PriceForecastResponse | null>(null);
  const [comparison, setComparison] = useState<PriceComparisonResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [adviceQuantity, setAdviceQuantity] = useState(0);
  const [quantityInput, setQuantityInput] = useState("");
  const [selling, setSelling] = useState<SellingRecommendationResponse | null>(null);
  const [sellingLoading, setSellingLoading] = useState(false);

  const [message, setMessage] = useState("");
  const [asking, setAsking] = useState(false);
  const [assistant, setAssistant] = useState<AssistantResponse | null>(null);
  const [assistantError, setAssistantError] = useState("");

  useEffect(() => {
    let cancelled = false;
    Promise.all([api<Crop[]>("/catalog/crops"), api<MarketInfo[]>("/ai/markets")])
      .then(([cropList, marketList]) => {
        if (cancelled) return;
        setCrops(cropList);
        setMarkets(marketList);
        const tomato = cropList.find((c) => c.name.toLowerCase() === "tomato");
        const first = tomato ?? cropList[0];
        if (first) setCropId(String(first.id));
      })
      .catch((err) => {
        if (!cancelled) setInitError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setInitLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!cropId) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    Promise.all([
      api<PriceForecastResponse>(`/ai/price-forecast${qs({ crop_id: cropId, market, horizon_days: horizon })}`),
      api<PriceComparisonResponse>(`/ai/price-comparison${qs({ crop_id: cropId, days: 30 })}`),
    ])
      .then(([forecastRes, comparisonRes]) => {
        if (cancelled) return;
        setForecast(forecastRes);
        setComparison(comparisonRes);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cropId, market, horizon, reloadKey]);

  useEffect(() => {
    if (!cropId) return;
    let cancelled = false;
    setSellingLoading(true);
    api<SellingRecommendationResponse>(`/ai/selling-recommendations${qs({ crop_id: cropId, quantity: adviceQuantity })}`)
      .then((res) => {
        if (!cancelled) setSelling(res);
      })
      .catch(() => {
        if (!cancelled) setSelling(null);
      })
      .finally(() => {
        if (!cancelled) setSellingLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cropId, adviceQuantity, reloadKey]);

  const selectedCrop = crops.find((c) => String(c.id) === cropId) ?? null;
  const selectedMarketLabel = useMemo(() => {
    if (!market) return forecast?.market ?? "Best available market";
    return market;
  }, [market, forecast]);

  async function ask(text: string) {
    const trimmed = text.trim();
    if (!trimmed) {
      setAssistantError("Type a question first.");
      return;
    }
    setAsking(true);
    setAssistantError("");
    try {
      const res = await api<AssistantResponse>("/ai/assistant", {
        method: "POST",
        body: { message: trimmed, language },
      });
      setAssistant(res);
    } catch (err) {
      setAssistantError(errorMessage(err));
    } finally {
      setAsking(false);
    }
  }

  function submitAssistant(e: FormEvent) {
    e.preventDefault();
    void ask(message);
  }

  const historyPoints = forecast?.available ? (forecast.history ?? []) : [];
  const forecastPoints = forecast?.available ? (forecast.forecast ?? []) : [];
  const hasChart = historyPoints.length > 0 || forecastPoints.length > 0;
  const metrics = forecast?.metrics;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader
        eyebrow="Price intelligence"
        title="Prices, forecasts and a grounded assistant"
        subtitle="Inspect price history, compare markets, read a statistical forecast and get rule-based selling guidance. Every observation carries its source, market, date and unit."
      />

      {DEMO_TOOLS_ENABLED && (
        <div className="flex flex-wrap items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm text-amber-900">
          <DemoTag label="Synthetic demo data" />
          <p className="max-w-4xl flex-1 leading-relaxed">
            Prices and forecasts on this page currently come from a seeded synthetic demonstration dataset, not live Agmarknet or eNAM
            quotes. Forecasts are statistical estimates and decision support only — never guaranteed prices. Confirm with an official
            market source before trading.
          </p>
        </div>
      )}

      {initLoading ? (
        <Spinner label="Loading crops and markets…" />
      ) : initError ? (
        <div className="mt-6">
          <ErrorBanner message={initError} onRetry={() => window.location.reload()} />
        </div>
      ) : crops.length === 0 ? (
        <div className="mt-6">
          <EmptyState title="No crops or price records available" hint="Seed the database or import price data before using price intelligence." />
        </div>
      ) : (
        <>
          {/* Controls */}
          <div className="card mt-6 grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4 sm:p-5">
            <div>
              <label className="label" htmlFor="intel-crop">
                Crop
              </label>
              <select id="intel-crop" className="input" value={cropId} onChange={(e) => setCropId(e.target.value)}>
                {crops.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="intel-market">
                Market
              </label>
              <select id="intel-market" className="input" value={market} onChange={(e) => setMarket(e.target.value)}>
                <option value="">Auto — strongest dataset</option>
                {markets.map((m) => (
                  <option key={m.market} value={m.market}>
                    {m.market} ({m.district})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="intel-horizon">
                Forecast horizon
              </label>
              <select id="intel-horizon" className="input" value={horizon} onChange={(e) => setHorizon(e.target.value)}>
                <option value="7">Next 7 days</option>
                <option value="14">Next 14 days</option>
                <option value="30">Next 30 days</option>
                <option value="60">Next 60 days</option>
              </select>
            </div>
            <div className="flex items-end">
              <button type="button" className="btn-secondary w-full" onClick={() => setReloadKey((k) => k + 1)}>
                Refresh data
              </button>
            </div>
          </div>

          {error && (
            <div className="mt-5">
              <ErrorBanner message={error} onRetry={() => setReloadKey((k) => k + 1)} />
            </div>
          )}

          {loading && !forecast ? (
            <Spinner label="Loading price history and forecasts…" />
          ) : (
            <div className="mt-6 space-y-6">
              {/* Chart */}
              <section className="card p-5 sm:p-6" aria-label="Price history and forecast chart">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-[0.18em] text-forest-600">Price history & forecast</p>
                    <h2 className="mt-1 text-2xl text-forest-950">
                      {selectedCrop?.name ?? forecast?.crop ?? "Crop"} · {selectedMarketLabel}
                    </h2>
                    <p className="mt-1 text-sm text-stone-600">
                      Unit: ₹ per {forecast?.unit ?? selectedCrop?.unit ?? "kg"}
                      {forecast?.data_source ? ` · source: ${forecast.data_source}` : ""}
                      {forecast?.is_demo ? " (synthetic demo records)" : ""}
                    </p>
                  </div>
                  {loading && <span className="text-xs text-stone-500">Refreshing…</span>}
                </div>
                <div className="mt-5">
                  {hasChart ? (
                    <PriceChart history={historyPoints} forecast={forecastPoints} unit={forecast?.unit ?? "kg"} />
                  ) : (
                    <EmptyState
                      title="No price records for this selection"
                      hint={forecast?.reason ?? "Try another crop or market. Imported or seeded price observations are needed before a chart can be drawn."}
                    />
                  )}
                </div>
              </section>

              <div className="grid gap-6 lg:grid-cols-2">
                {/* Forecast */}
                <section className="card p-5 sm:p-6" aria-label="Price forecast">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-[0.18em] text-forest-600">Price forecast</p>
                      <h2 className="mt-1 text-xl text-forest-950">Statistical estimate</h2>
                    </div>
                    {forecast?.is_demo && <DemoTag label="Synthetic demo" />}
                  </div>

                  {forecast && !forecast.available ? (
                    <p className="mt-4 rounded-xl border border-stone-200 bg-cream-50 px-4 py-3 text-sm text-stone-600">
                      {forecast.reason ?? "Forecast is not available for this crop and market yet."}
                    </p>
                  ) : forecast?.available ? (
                    <div className="mt-4 space-y-4">
                      <p className="text-sm leading-relaxed text-stone-700">{forecast.summary}</p>
                      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                        <div className="rounded-xl bg-cream-50 px-3 py-2.5">
                          <dt className="text-[11px] uppercase tracking-wide text-stone-500">Direction</dt>
                          <dd className="mt-0.5 font-semibold capitalize text-forest-950">
                            {forecast.direction} ({typeof forecast.change_pct === "number" ? `${forecast.change_pct > 0 ? "+" : ""}${forecast.change_pct.toFixed(1)}%` : "—"})
                          </dd>
                        </div>
                        <div className="rounded-xl bg-cream-50 px-3 py-2.5">
                          <dt className="text-[11px] uppercase tracking-wide text-stone-500">Suggested range</dt>
                          <dd className="mt-0.5 font-semibold text-forest-950">
                            {forecast.suggested_range ? `${inr(forecast.suggested_range.low, 2)} – ${inr(forecast.suggested_range.high, 2)}` : "—"}
                          </dd>
                        </div>
                        <div className="rounded-xl bg-cream-50 px-3 py-2.5">
                          <dt className="text-[11px] uppercase tracking-wide text-stone-500">Model</dt>
                          <dd className="mt-0.5 text-sm font-semibold text-forest-950">{forecast.model}</dd>
                        </div>
                      </dl>
                      <div>
                        <p className="label">Backtest metrics</p>
                        <p className="text-sm text-stone-700">
                          MAE {fmtMetric(metrics?.mae)} · RMSE {fmtMetric(metrics?.rmse)} · MAPE {fmtMetric(metrics?.mape, 2, "%")} · n ={" "}
                          {metrics?.sample_size ?? "—"}
                        </p>
                        <p className="mt-1 text-xs text-stone-500">Metrics come from a chronological in-sample holdout on the seeded dataset; they are not a guarantee of future accuracy.</p>
                      </div>
                      <p className="rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-xs leading-relaxed text-stone-600">
                        {forecast.confidence_note}
                      </p>
                      <p className="text-xs text-amber-800">{forecast.source_note}</p>
                    </div>
                  ) : (
                    <p className="mt-4 text-sm text-stone-500">Loading forecast…</p>
                  )}
                </section>

                {/* Comparison */}
                <section className="card p-5 sm:p-6" aria-label="Market price comparison">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-[0.18em] text-forest-600">Market comparison</p>
                      <h2 className="mt-1 text-xl text-forest-950">Latest price across markets</h2>
                    </div>
                    <DemoTag label="Synthetic demo" />
                  </div>

                  {comparison && !comparison.available ? (
                    <p className="mt-4 rounded-xl border border-stone-200 bg-cream-50 px-4 py-3 text-sm text-stone-600">
                      {comparison.reason ?? "No comparison data is available for this crop in the last 30 days."}
                    </p>
                  ) : comparison?.available && comparison.markets && comparison.markets.length > 0 ? (
                    <div className="mt-4 space-y-3">
                      <p className="text-sm text-stone-700">
                        Spread between best and lowest latest price:{" "}
                        <span className="font-semibold text-forest-950">
                          {inr(comparison.spread ?? 0, 2)}/{comparison.unit ?? selectedCrop?.unit ?? "kg"} ({fmtMetric(comparison.spread_pct, 1, "%")})
                        </span>
                      </p>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                          <thead className="text-xs uppercase tracking-wide text-stone-500">
                            <tr>
                              <th className="pb-2 pr-3 font-semibold">Market</th>
                              <th className="pb-2 pr-3 text-right font-semibold">Latest</th>
                              <th className="pb-2 pr-3 text-right font-semibold">30-day avg</th>
                              <th className="pb-2 pr-3 text-right font-semibold">Min–max</th>
                              <th className="pb-2 text-right font-semibold">Records</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-stone-100">
                            {comparison.markets.map((m) => (
                              <tr key={m.market}>
                                <td className="py-2 pr-3">
                                  <span className="block font-medium text-forest-950">{m.market}</span>
                                  <span className="block text-xs text-stone-500">
                                    {m.district}, {m.state} · {formatDate(m.latest_date)} · {m.source}
                                  </span>
                                </td>
                                <td className="py-2 pr-3 text-right font-semibold text-forest-950">{inr(m.latest_price, 2)}</td>
                                <td className="py-2 pr-3 text-right text-stone-700">{inr(m.average_price, 2)}</td>
                                <td className="py-2 pr-3 text-right text-stone-600">
                                  {inr(m.min_price, 2)}–{inr(m.max_price, 2)}
                                </td>
                                <td className="py-2 text-right text-stone-600">{m.records}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      {comparison.note && <p className="text-xs text-stone-500">{comparison.note}</p>}
                    </div>
                  ) : (
                    <p className="mt-4 text-sm text-stone-500">Loading market comparison…</p>
                  )}
                </section>
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                {/* Selling recommendation */}
                <section className="card p-5 sm:p-6" aria-label="Selling recommendation">
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-forest-600">Selling guidance</p>
                  <h2 className="mt-1 text-xl text-forest-950">Suggested price band for your lot</h2>

                  <form
                    className="mt-4 flex flex-wrap items-end gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const q = Number(quantityInput);
                      if (!Number.isFinite(q) || q < 0) return;
                      setAdviceQuantity(q);
                    }}
                  >
                    <div>
                      <label className="label" htmlFor="intel-qty">
                        Lot quantity ({selectedCrop?.unit ?? "kg"}, optional)
                      </label>
                      <input
                        id="intel-qty"
                        type="number"
                        min={0}
                        step="any"
                        className="input !w-44"
                        placeholder="e.g. 500"
                        value={quantityInput}
                        onChange={(e) => setQuantityInput(e.target.value)}
                      />
                    </div>
                    <button type="submit" className="btn-secondary">
                      Update advice
                    </button>
                  </form>

                  {sellingLoading ? (
                    <p className="mt-4 text-sm text-stone-500">Updating recommendation…</p>
                  ) : selling && !selling.available ? (
                    <p className="mt-4 rounded-xl border border-stone-200 bg-cream-50 px-4 py-3 text-sm text-stone-600">
                      {selling.reason ?? "No price history or peer listings are available for this crop yet."}
                    </p>
                  ) : selling?.available ? (
                    <div className="mt-4 space-y-4">
                      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                        <div className="rounded-xl bg-forest-50 px-3 py-2.5">
                          <dt className="text-[11px] uppercase tracking-wide text-forest-700">Anchor price</dt>
                          <dd className="mt-0.5 font-display text-xl text-forest-950">{inr(selling.anchor_price, 2)}</dd>
                        </div>
                        <div className="rounded-xl bg-forest-50 px-3 py-2.5">
                          <dt className="text-[11px] uppercase tracking-wide text-forest-700">Suggested band</dt>
                          <dd className="mt-0.5 font-semibold text-forest-950">
                            {inr(selling.suggested_low, 2)} – {inr(selling.suggested_high, 2)}
                          </dd>
                        </div>
                        <div className="rounded-xl bg-forest-50 px-3 py-2.5">
                          <dt className="text-[11px] uppercase tracking-wide text-forest-700">Peer listings</dt>
                          <dd className="mt-0.5 font-semibold text-forest-950">
                            {selling.peer_average ? `${inr(selling.peer_average, 2)} avg` : "None yet"}
                            <span className="block text-xs font-normal text-stone-500">{selling.peer_listings ?? 0} active lots</span>
                          </dd>
                        </div>
                      </dl>
                      {selling.reasons && selling.reasons.length > 0 && (
                        <ul className="space-y-2 text-sm text-stone-700">
                          {selling.reasons.map((reason, i) => (
                            <li key={i} className="flex gap-2">
                              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-forest-500" />
                              <span>{reason}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      {selling.disclaimer && <p className="text-xs text-amber-800">{selling.disclaimer}</p>}
                    </div>
                  ) : (
                    <p className="mt-4 text-sm text-stone-500">Loading selling guidance…</p>
                  )}
                </section>

                {/* Assistant */}
                <section className="card p-5 sm:p-6" aria-label="HarvestAI assistant">
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-forest-600">Grounded assistant</p>
                  <h2 className="mt-1 text-xl text-forest-950">Ask about prices, selling or orders</h2>
                  <p className="mt-1 text-sm text-stone-600">
                    {t("Answers come from stored database records using rule-based logic — no free-form AI provider is configured. English, Tamil, Hindi and Bengali are supported.")}
                  </p>

                  <form onSubmit={submitAssistant} className="mt-4 space-y-3">
                    <div>
                      <label className="label" htmlFor="assistant-message">
                        {t("Your question")}
                      </label>
                      <textarea
                        id="assistant-message"
                        className="input min-h-20"
                        maxLength={1000}
                        placeholder={t("e.g. What is the price of tomato?")}
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                      />
                    </div>
                    <div className="flex flex-wrap items-end gap-2">
                      <div>
                        <label className="label" htmlFor="assistant-language">
                          {t("Language")}
                        </label>
                        <select
                          id="assistant-language"
                          className="input !w-32"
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
                      <button type="submit" className="btn-primary" disabled={asking}>
                        {asking && (
                          <span
                            className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
                            aria-hidden="true"
                          />
                        )}
                        {asking ? t("Thinking…") : t("Ask assistant")}
                      </button>
                    </div>
                  </form>

                  <div className="mt-3 flex flex-wrap gap-2">
                    {EXAMPLE_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        className="chip whitespace-normal bg-stone-100 text-left text-[11px] normal-case tracking-normal text-stone-700 hover:bg-forest-100"
                        onClick={() => {
                          setMessage(prompt);
                          void ask(prompt);
                        }}
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>

                  {assistantError && (
                    <div className="mt-4">
                      <ErrorBanner message={assistantError} />
                    </div>
                  )}

                  {asking && (
                    <div className="mt-4 rounded-2xl border border-forest-200 bg-forest-50/50 p-4" role="status" aria-live="polite">
                      <div className="flex items-center gap-3 text-sm font-medium text-forest-800">
                        <span className="h-4 w-4 animate-spin rounded-full border-2 border-forest-200 border-t-forest-700" aria-hidden="true" />
                        <span>{t("Thinking…")}</span>
                      </div>
                    </div>
                  )}

                  {assistant && !asking && (
                    <div className="mt-4 rounded-2xl border border-forest-200 bg-forest-50/70 p-4" aria-live="polite">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="chip bg-forest-100 text-forest-800">Intent: {assistant.intent}</span>
                        <span className="chip bg-white text-stone-600">Engine: {assistant.engine ?? "grounded"}</span>
                        {assistant.crop && <span className="chip bg-white capitalize text-stone-600">Crop: {assistant.crop}</span>}
                      </div>
                      <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-forest-950">{assistant.reply}</p>
                      {assistant.suggested_actions && assistant.suggested_actions.length > 0 && (
                        <p className="mt-3 text-xs text-stone-600">
                          Related sections: {assistant.suggested_actions.map((a) => a.label).join(" · ")}
                        </p>
                      )}
                      {assistant.disclaimer && <p className="mt-3 border-t border-forest-200 pt-2 text-xs text-stone-600">{assistant.disclaimer}</p>}
                    </div>
                  )}

                  <p className="mt-4 text-xs text-stone-500">
                    Assistant answers are grounded in this instance&apos;s database ({num(crops.length)} crops, {num(markets.length)} reference markets).
                  </p>
                </section>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
