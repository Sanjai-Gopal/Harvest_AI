import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { EmptyState, ErrorBanner, GradeBadge, PageHeader, Spinner } from "../components/ui";
import { api, errorMessage } from "../lib/api";
import { FACTOR_HINTS, FACTOR_LABELS, formatDateTime, inr, num } from "../lib/format";
import { useI18n } from "../lib/i18n";
import type { Listing, MatchResponse, MatchRecommendation } from "../types";

function scoreTone(score: number): string {
  if (score >= 70) return "bg-forest-500";
  if (score >= 45) return "bg-amber-400";
  return "bg-stone-400";
}

function FactorBreakdown({ rec, weights }: { rec: MatchRecommendation; weights: Record<string, number> }) {
  const keys = Object.keys(weights);
  return (
    <div className="mt-4 grid gap-x-6 gap-y-3 border-t border-stone-100 pt-4 sm:grid-cols-2">
      {keys.map((key) => {
        const weight = weights[key] ?? 0;
        const value = rec.factors[key] ?? 0;
        const pct = weight > 0 ? Math.max(0, Math.min(100, (value / weight) * 100)) : 0;
        return (
          <div key={key} title={FACTOR_HINTS[key] ?? ""}>
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="font-semibold text-forest-950">{FACTOR_LABELS[key] ?? key}</span>
              <span className="tabular-nums text-stone-500">
                {value.toFixed(1)} / {weight}
              </span>
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-stone-100" aria-hidden>
              <div className={`h-full rounded-full ${scoreTone(pct)}`} style={{ width: `${pct}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function MatchesPage() {
  const { id } = useParams();
  const { t } = useI18n();
  const [listing, setListing] = useState<Listing | null>(null);
  const [matches, setMatches] = useState<MatchResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<number | null>(null);
  const [persisting, setPersisting] = useState(false);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError("");
    try {
      const [listingData, matchData] = await Promise.all([
        api<Listing>(`/listings/${id}`),
        api<MatchResponse>(`/listings/${id}/buyer-matches?limit=10`),
      ]);
      setListing(listingData);
      setMatches(matchData);
      setExpanded(matchData.recommendations[0]?.buyer_id ?? null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  async function saveMatches() {
    if (!id) return;
    setPersisting(true);
    setActionError("");
    setNotice("");
    try {
      const fresh = await api<MatchResponse>(`/listings/${id}/buyer-matches?limit=10&persist=true`);
      setMatches(fresh);
      setNotice("Ranking snapshot saved to the database and written to the audit log.");
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setPersisting(false);
    }
  }

  if (loading) return <Spinner label="Scoring buyers against this lot…" />;

  if (error || !listing || !matches) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6">
        <ErrorBanner message={error || "Listing not found"} onRetry={() => setReloadKey((k) => k + 1)} />
        <Link to="/farmer" className="btn-secondary mt-5">
          ← Back to farmer dashboard
        </Link>
      </div>
    );
  }

  const weights = matches.weights;
  const maxScore = Object.values(weights).reduce((sum, n) => sum + n, 0);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <Link to="/farmer" className="text-sm font-semibold text-forest-700 hover:underline">
        ← {t("Back to farmer dashboard")}
      </Link>

      <div className="mt-4">
        <PageHeader
          eyebrow={t("Explainable buyer matching")}
          title={t("Ranked buyers for this lot")}
          subtitle={matches.method}
          actions={
            <button type="button" className="btn-primary" onClick={() => void saveMatches()} disabled={persisting}>
              {persisting ? t("Saving snapshot…") : t("Save ranking snapshot")}
            </button>
          }
        />
      </div>

      {/* Listing summary */}
      <div className="card p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">{t("Listing")} #{listing.id}</p>
            <h2 className="mt-1 text-xl text-forest-950">{listing.title}</h2>
            <p className="mt-1 text-sm text-stone-600">
              {listing.crop?.name ? t(listing.crop.name) : ""} · {num(listing.quantity_remaining)} {t(listing.unit)} {t("remaining")} ·{" "}
              {inr(listing.expected_price, 2)}/{t(listing.unit)} · {[listing.village, listing.district].filter(Boolean).join(", ")}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <GradeBadge grade={listing.quality_grade} />
            <span className="chip bg-forest-100 text-forest-800">
              {matches.eligible_count} {t("eligible")} · {matches.ineligible_count} {t("excluded")}
            </span>
            <Link to={`/marketplace/${listing.id}`} className="btn-secondary !px-3 !py-1.5 text-xs">
              {t("View public listing")}
            </Link>
          </div>
        </div>

        <div className="mt-5 grid gap-3 border-t border-stone-100 pt-4 sm:grid-cols-3">
          <div>
            <p className="label">{t("Scoring scale")}</p>
            <p className="text-sm text-stone-700">{matches.scale}</p>
          </div>
          <div>
            <p className="label">{t("Candidates considered")}</p>
            <p className="text-sm text-stone-700">
              {matches.candidates_considered} {t("buyer accounts evaluated")} · {matches.eligible_count} {t("eligible after hard filters")}
            </p>
          </div>
          <div>
            <p className="label">{t("Generated")}</p>
            <p className="text-sm text-stone-700">{formatDateTime(matches.generated_at)}</p>
            <p className="mt-1 text-xs text-stone-500">{t("Deterministic: no randomness, ties break by distance then buyer ID.")}</p>
          </div>
        </div>

        {notice && (
          <p role="status" className="mt-4 rounded-xl border border-forest-200 bg-forest-50 px-4 py-2.5 text-sm text-forest-800">
            {notice}
          </p>
        )}
        {actionError && (
          <div className="mt-4">
            <ErrorBanner message={actionError} />
          </div>
        )}
      </div>

      {/* Recommendations */}
      <section className="mt-8" aria-label="Buyer recommendations">
        <h2 className="text-2xl text-forest-950">Recommendations</h2>
        {matches.recommendations.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              title="No eligible buyers for this lot yet"
              hint="Every buyer account was excluded by a hard filter (see the excluded list below). Ask a buyer to register with matching crop preferences, or review the lot details."
            />
          </div>
        ) : (
          <ol className="mt-4 space-y-4">
            {matches.recommendations.map((rec) => {
              const open = expanded === rec.buyer_id;
              const pct = maxScore > 0 ? Math.min(100, (rec.score / maxScore) * 100) : 0;
              return (
                <li key={rec.buyer_id} className="card overflow-hidden">
                  <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between sm:p-6">
                    <div className="flex min-w-0 items-start gap-4">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-forest-100 font-display text-lg font-semibold text-forest-800">
                        #{rec.rank}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-lg font-semibold text-forest-950">{rec.business_name}</h3>
                          {rec.is_verified ? (
                            <span className="chip bg-forest-100 text-forest-800">✓ Verified</span>
                          ) : (
                            <span className="chip bg-stone-100 text-stone-600">Unverified</span>
                          )}
                          <span className="chip bg-stone-100 capitalize text-stone-600">{rec.buyer_type.replace(/_/g, " ")}</span>
                        </div>
                        <p className="mt-1 text-sm text-stone-600">
                          {rec.contact_name} · {[rec.city, rec.district, rec.state].filter(Boolean).join(", ") || "Location not recorded"}
                          {rec.distance_km !== null ? ` · ~${num(rec.distance_km, 0)} km away` : " · distance not available"}
                        </p>
                        {rec.reasons.length > 0 && (
                          <ul className="mt-3 flex flex-wrap gap-2">
                            {rec.reasons.map((reason, i) => (
                              <li key={i} className="chip max-w-full whitespace-normal bg-forest-50 text-left text-[11px] normal-case tracking-normal text-forest-900">
                                {reason}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-row items-center gap-4 sm:flex-col sm:items-end">
                      <div className="text-right">
                        <p className="font-display text-3xl leading-none text-forest-950">
                          {rec.score.toFixed(1)}
                          <span className="font-sans text-sm font-medium text-stone-500"> / {maxScore}</span>
                        </p>
                        <div className="mt-2 h-2 w-36 overflow-hidden rounded-full bg-stone-100" aria-hidden>
                          <div className={`h-full rounded-full ${scoreTone(pct)}`} style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn-secondary !px-3 !py-1.5 text-xs"
                        aria-expanded={open}
                        onClick={() => setExpanded(open ? null : rec.buyer_id)}
                      >
                        {open ? "Hide score breakdown" : "Show score breakdown"}
                      </button>
                    </div>
                  </div>
                  {open && (
                    <div className="bg-cream-50/60 px-5 pb-5 sm:px-6 sm:pb-6">
                      <FactorBreakdown rec={rec} weights={weights} />
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {/* Excluded */}
      <section className="mt-10" aria-label="Excluded buyers">
        <h2 className="text-2xl text-forest-950">Excluded by hard filters</h2>
        <p className="mt-1 text-sm text-stone-600">
          These buyers were not scored because a recorded requirement makes them incompatible with this lot. Reasons are shown so the
          ranking is fully auditable.
        </p>
        {matches.excluded.length === 0 ? (
          <p className="mt-4 rounded-xl border border-stone-200 bg-white/60 px-4 py-3 text-sm text-stone-600">
            No buyer accounts were excluded by hard filters for this lot.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200 bg-white">
            {matches.excluded.map((item) => (
              <li key={item.buyer_id} className="flex flex-col gap-1 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <span className="font-semibold text-forest-950">{item.business_name}</span>
                <span className="text-stone-600 sm:text-right">{item.reason}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <details className="mt-8 rounded-2xl border border-stone-200 bg-white/60 px-5 py-4 text-sm text-stone-600">
        <summary className="cursor-pointer font-semibold text-forest-900">What each factor measures</summary>
        <dl className="mt-3 grid gap-2 sm:grid-cols-2">
          {Object.keys(weights).map((key) => (
            <div key={key}>
              <dt className="font-semibold text-forest-950">
                {FACTOR_LABELS[key] ?? key} <span className="font-normal text-stone-500">({weights[key]} pts)</span>
              </dt>
              <dd className="text-xs leading-relaxed text-stone-600">{FACTOR_HINTS[key]}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}
