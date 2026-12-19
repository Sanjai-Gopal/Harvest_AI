import { createElement, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Mic, X } from "lucide-react";
import { api } from "../lib/api";

export default function VoiceAgentWidget() {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [signedUrl, setSignedUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    api<{ configured: boolean; agent_ready: boolean }>("/elevenlabs/status")
      .then((s) => setReady(Boolean(s.configured && s.agent_ready)))
      .catch(() => setReady(false));
  }, []);

  useEffect(() => {
    const el = hostRef.current;
    if (!el || !signedUrl) return;
    const widget = el.querySelector("elevenlabs-convai");
    if (!widget) return;

    const onCall = (event: Event) => {
      const custom = event as CustomEvent<{ config?: { clientTools?: Record<string, (params: any) => Promise<string>> } }>;
      if (!custom.detail) return;
      custom.detail.config = custom.detail.config || {};
      custom.detail.config.clientTools = {
        navigate_to: async ({ path }: { path: string }) => {
          const target = typeof path === "string" && path.startsWith("/") ? path : "/farmer";
          navigate(target);
          return `Navigated to ${target}`;
        },
        search_listings: async ({ query }: { query?: string }) => {
          const res = await api<{ items?: any[] }>(`/listings${query ? `?q=${encodeURIComponent(query)}` : ""}`);
          const items = (res.items || []).slice(0, 5).map((i) => `${i.title} at ₹${i.expected_price}/${i.unit} in ${i.district}`);
          return items.length ? items.join("; ") : "No matching produce listings found.";
        },
        get_market_prices: async ({ crop_name }: { crop_name?: string }) => {
          const crops = await api<any[]>("/catalog/crops");
          const match = crops.find((c) => !crop_name || c.name.toLowerCase().includes(crop_name.toLowerCase())) || crops[0];
          if (!match) return "No crop catalog found.";
          const comp = await api<{ markets?: any[] }>(`/ai/price-comparison?crop_id=${match.id}`);
          const top = (comp.markets || []).slice(0, 4).map((m) => `${m.market}: ₹${m.modal_price}/kg`);
          return top.length ? `${match.name} mandi prices: ${top.join(", ")}` : `No recent price records for ${match.name}.`;
        },
        find_storage: async ({ district }: { district?: string }) => {
          const res = await api<{ items?: any[] }>(`/storage/facilities${district ? `?district=${encodeURIComponent(district)}` : ""}`);
          const items = (res.items || []).slice(0, 4).map((f) => `${f.name} (${f.available_capacity_tonnes}t free at ₹${f.price_per_tonne_month}/t/mo)`);
          return items.length ? items.join("; ") : "No storage facilities matched.";
        },
        get_surplus: async () => {
          const res = await api<{ items?: any[] }>("/surplus/alerts");
          const items = (res.items || []).slice(0, 4).map((s) => `${s.title} (${s.quantity}${s.unit} at ₹${s.discounted_price})`);
          return items.length ? items.join("; ") : "No active urgent surplus alerts.";
        },
        get_govt_schemes: async () => {
          const res = await api<{ schemes?: any[] }>("/ai/govt-schemes");
          return (res.schemes || []).slice(0, 4).map((s) => `${s.code}: ${s.name}`).join("; ");
        },
      };
    };

    widget.addEventListener("elevenlabs-convai:call", onCall);
    return () => widget.removeEventListener("elevenlabs-convai:call", onCall);
  }, [signedUrl, navigate]);

  if (!ready) return null;

  async function toggleOpen() {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    if (signedUrl) return;
    setBusy(true);
    setErr("");
    try {
      const res = await api<{ signed_url: string }>("/elevenlabs/agent-session");
      setSignedUrl(res.signed_url);
      if (!document.querySelector('script[data-elevenlabs-convai="true"]')) {
        const script = document.createElement("script");
        script.src = "https://unpkg.com/@elevenlabs/convai-widget-embed";
        script.async = true;
        script.type = "text/javascript";
        script.dataset.elevenlabsConvai = "true";
        document.body.appendChild(script);
      }
    } catch (e: any) {
      setErr(e?.message || "Could not connect ElevenLabs Voice Agent.");
    } finally {
      setBusy(false);
    }
  }

  if (signedUrl) {
    return (
      <div ref={hostRef} className="fixed bottom-5 right-5 z-50">
        {createElement("elevenlabs-convai", { "signed-url": signedUrl })}
      </div>
    );
  }

  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col items-end gap-2">
      {open && (
        <div ref={hostRef} className="w-80 rounded-2xl border border-stone-200 bg-white p-4 shadow-2xl">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-forest-800">ElevenLabs Voice Control</span>
            <button type="button" onClick={() => setOpen(false)} className="rounded p-1 text-stone-500 hover:bg-stone-100">
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="mb-3 text-xs text-stone-600">
            Ask me to open any page, check mandi prices, search listings, find cold storage, or check surplus alerts.
          </p>
          {busy && <p className="text-xs text-stone-500">Connecting voice session…</p>}
          {err && <p className="text-xs text-red-600">{err}</p>}
        </div>
      )}
      <button
        type="button"
        onClick={() => void toggleOpen()}
        className="group relative flex items-center gap-3 rounded-full border border-lime-300/25 bg-gradient-to-br from-forest-800 via-forest-900 to-forest-950 py-2 pl-2 pr-4 text-left text-white shadow-[0_14px_32px_-10px_rgba(16,37,26,0.55)] ring-4 ring-cream-50/90 transition duration-200 hover:-translate-y-0.5 hover:border-lime-300/45 hover:shadow-[0_18px_38px_-10px_rgba(16,37,26,0.68)] active:translate-y-0"
      >
        <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-lime-300/20 text-lime-200 ring-1 ring-lime-300/35 transition group-hover:bg-lime-300/30">
          <Mic className="h-4 w-4" />
          <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-forest-900 bg-lime-300" />
        </span>
        <span className="leading-tight">
          <span className="block text-xs font-bold tracking-wide text-white">Voice AI</span>
          <span className="block text-[10px] font-medium text-forest-200/85">Ask HarvestAI</span>
        </span>
        <span className="ml-0.5 flex items-end gap-0.5 opacity-80 transition group-hover:opacity-100" aria-hidden="true">
          <span className="h-2 w-0.5 rounded-full bg-lime-300" />
          <span className="h-3.5 w-0.5 rounded-full bg-lime-200" />
          <span className="h-2.5 w-0.5 rounded-full bg-lime-300" />
        </span>
      </button>
    </div>
  );
}
