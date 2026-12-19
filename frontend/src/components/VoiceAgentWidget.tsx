import { createElement, useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Mic, MicOff, PhoneCall, Send, Volume2, X } from "lucide-react";
import { api, errorMessage, getToken } from "../lib/api";
import { useI18n, type Language } from "../lib/i18n";
import { detectCurrentLocation, loadSavedLocation } from "../lib/location";

export default function VoiceAgentWidget() {
  const navigate = useNavigate();
  const { setLanguage } = useI18n();
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [signedUrl, setSignedUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [cmdInput, setCmdInput] = useState("");
  const [listening, setListening] = useState(false);
  const [cmdBusy, setCmdBusy] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [speakBack, setSpeakBack] = useState(true);
  const [micLevel, setMicLevel] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const rafRef = useRef<number>(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    api<{ configured: boolean; agent_ready: boolean }>("/elevenlabs/status")
      .then((s) => setReady(Boolean(s.configured && s.agent_ready)))
      .catch(() => setReady(false));
  }, []);

  useEffect(() => {
    const el = hostRef.current;
    if (!el || !signedUrl) return;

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
        set_language: async ({ language }: { language: string }) => {
          const lang = (["en", "ta", "hi", "bn"].includes(language) ? language : "en") as Language;
          setLanguage(lang);
          return `Language switched to ${lang}`;
        },
        detect_location: async () => {
          try {
            const loc = await detectCurrentLocation();
            return `Location detected: ${loc.label} (lat ${loc.latitude}, lng ${loc.longitude})`;
          } catch (err) {
            return errorMessage(err);
          }
        },
        search_listings: async ({ query, district, max_price, surplus_only }: { query?: string; district?: string; max_price?: number; surplus_only?: boolean }) => {
          const params = new URLSearchParams({ status: "available" });
          if (query) params.set("q", query);
          if (district) params.set("district", district);
          if (max_price) params.set("max_price", String(max_price));
          if (surplus_only) params.set("surplus", "true");
          const res = await api<{ items?: any[] }>(`/listings?${params.toString()}`);
          const items = (res.items || []).slice(0, 5).map((i) => `#${i.id} ${i.title} (${i.quantity_remaining}${i.unit} at ₹${i.expected_price}/${i.unit} in ${i.district})`);
          return items.length ? items.join("; ") : "No matching produce listings found.";
        },
        create_listing: async (args: { crop_name: string; title?: string; quantity: number; expected_price: number; district: string; village?: string; quality_grade?: string; is_surplus?: boolean }) => {
          try {
            const crops = await api<any[]>("/catalog/crops");
            const match = crops.find((c) => c.name.toLowerCase().includes((args.crop_name || "").toLowerCase())) || crops[0];
            if (!match) return "Crop catalog unavailable.";
            const saved = loadSavedLocation();
            const created = await api<any>("/listings", {
              method: "POST",
              body: {
                crop_id: match.id,
                title: args.title || `${match.name} Lot (${args.district})`,
                quantity_available: Number(args.quantity),
                unit: match.unit || "kg",
                quality_grade: ["A", "B", "C"].includes(args.quality_grade || "") ? args.quality_grade : "A",
                expected_price: Number(args.expected_price),
                min_order_quantity: Math.min(10, Number(args.quantity)),
                village: args.village || saved?.village || "",
                district: args.district || saved?.district || "",
                state: saved?.state || "Tamil Nadu",
                latitude: saved?.latitude ?? null,
                longitude: saved?.longitude ?? null,
                is_surplus: Boolean(args.is_surplus),
              },
            });
            navigate("/farmer");
            return `Created listing #${created.id}: ${created.title} (${created.quantity_available} ${created.unit} at ₹${created.expected_price}/${created.unit}).`;
          } catch (err) {
            return `Could not create listing: ${errorMessage(err)}`;
          }
        },
        get_my_listings: async () => {
          const res = await api<{ items?: any[] }>("/listings/mine?page_size=10");
          const items = (res.items || []).slice(0, 5).map((i) => `#${i.id} ${i.title} (${i.quantity_remaining}/${i.quantity_available} ${i.unit} at ₹${i.expected_price})`);
          return items.length ? items.join("; ") : "You have no active listings.";
        },
        create_surplus_alert: async ({ listing_id, discounted_price, urgency_hours }: { listing_id: number; discounted_price: number; urgency_hours?: number }) => {
          try {
            const created = await api<any>("/surplus", {
              method: "POST",
              body: { listing_id: Number(listing_id), discounted_price: Number(discounted_price), urgency_hours: urgency_hours || 24 },
            });
            navigate("/surplus");
            return `Urgent surplus alert #${created.id} posted at ₹${discounted_price}.`;
          } catch (err) {
            return `Could not create surplus alert: ${errorMessage(err)}`;
          }
        },
        send_purchase_request: async ({ listing_id, quantity, offered_price, delivery_location, message }: { listing_id: number; quantity: number; offered_price: number; delivery_location: string; message?: string }) => {
          try {
            const created = await api<any>("/purchase-requests", {
              method: "POST",
              body: {
                listing_id: Number(listing_id),
                requested_quantity: Number(quantity),
                offered_price: Number(offered_price),
                delivery_location,
                message: message || "Requested via HarvestAI Voice Assistant",
              },
            });
            navigate("/buyer");
            return `Purchase request #${created.id} sent for listing #${listing_id} (${quantity} units at ₹${offered_price}).`;
          } catch (err) {
            return `Could not send purchase request: ${errorMessage(err)}`;
          }
        },
        get_my_requests: async () => {
          const res = await api<{ items?: any[] }>("/purchase-requests?page_size=10");
          const items = (res.items || []).slice(0, 5).map((r) => `#${r.id} ${r.listing_title || "Lot"} (${r.requested_quantity} units, status: ${r.status})`);
          return items.length ? items.join("; ") : "No purchase requests found.";
        },
        get_my_orders: async () => {
          const res = await api<{ items?: any[] }>("/orders?page_size=10");
          const items = (res.items || []).slice(0, 5).map((o) => `${o.order_number} (₹${o.total_amount}, status: ${o.status})`);
          return items.length ? items.join("; ") : "No orders found.";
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
          const items = (res.items || []).slice(0, 4).map((f) => `#${f.id} ${f.name} (${f.available_capacity_tonnes}t free at ₹${f.price_per_tonne_month}/t/mo in ${f.district})`);
          return items.length ? items.join("; ") : "No storage facilities matched.";
        },
        book_storage: async ({ facility_id, quantity_tonnes, crop_name, days }: { facility_id: number; quantity_tonnes: number; crop_name: string; days?: number }) => {
          try {
            const start = new Date().toISOString().slice(0, 10);
            const end = new Date(Date.now() + (days || 14) * 86400000).toISOString().slice(0, 10);
            const b = await api<any>("/storage/bookings", {
              method: "POST",
              body: { facility_id: Number(facility_id), crop_name, quantity_tonnes: Number(quantity_tonnes), start_date: start, end_date: end },
            });
            navigate("/storage");
            return `Storage booking #${b.id} confirmed for ${quantity_tonnes}t of ${crop_name}.`;
          } catch (err) {
            return `Could not book storage: ${errorMessage(err)}`;
          }
        },
        find_transport: async ({ district }: { district?: string }) => {
          const res = await api<{ items?: any[] }>(`/transport/vehicles${district ? `?district=${encodeURIComponent(district)}` : ""}`);
          const items = (res.items || []).slice(0, 4).map((v) => `#${v.id} ${v.vehicle_type} (${v.capacity_kg}kg, ₹${v.rate_per_km}/km)`);
          return items.length ? items.join("; ") : "No transport vehicles matched.";
        },
        book_transport: async ({ vehicle_id, pickup_location, drop_location, distance_km }: { vehicle_id: number; pickup_location: string; drop_location: string; distance_km?: number }) => {
          try {
            const b = await api<any>("/transport/bookings", {
              method: "POST",
              body: { vehicle_id: Number(vehicle_id), pickup_location, drop_location, distance_km: Number(distance_km || 50) },
            });
            navigate("/transport");
            return `Transport booking #${b.id} created from ${pickup_location} to ${drop_location}.`;
          } catch (err) {
            return `Could not book transport: ${errorMessage(err)}`;
          }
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
        get_notifications: async () => {
          const res = await api<{ items?: any[] }>("/notifications/my?page_size=5");
          const items = (res.items || []).slice(0, 5).map((n) => `${n.title}: ${n.message}`);
          return items.length ? items.join("; ") : "You have no notifications.";
        },
        ask_agronomy_ai: async ({ question }: { question: string }) => {
          const res = await api<{ reply?: string; answer?: string }>("/ai/assistant", { method: "POST", body: { message: question } });
          return res.reply || res.answer || "No answer available.";
        },
      };
    };

    el.addEventListener("elevenlabs-convai:call", onCall);
    return () => el.removeEventListener("elevenlabs-convai:call", onCall);
  }, [signedUrl, navigate, setLanguage]);

  if (!ready) return null;

  function speakReply(text: string) {
    if (!speakBack || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    window.speechSynthesis.speak(utter);
  }

  async function runCommand(rawText: string) {
    const text = rawText.trim();
    if (!text) return;
    const lower = text.toLowerCase();
    setErr("");

    const langMap: Array<[string, Language, string]> = [
      ["tamil", "ta", "Switched language to Tamil."],
      ["hindi", "hi", "Switched language to Hindi."],
      ["bengali", "bn", "Switched language to Bengali."],
      ["english", "en", "Switched language to English."],
    ];
    if (lower.includes("language") || lower.includes("switch to") || lower.includes("speak in")) {
      for (const [kw, code, msg] of langMap) {
        if (lower.includes(kw)) {
          setLanguage(code);
          setReplyText(msg);
          speakReply(msg);
          return;
        }
      }
    }

    const navRoutes: Array<[string[], string, string]> = [
      [["add listing", "new listing", "create listing", "list produce"], "/farmer/listings/new", "Opening New Produce Listing."],
      [["marketplace", "browse produce", "buy produce"], "/marketplace", "Opening Marketplace."],
      [["surplus", "urgent surplus", "rescue board"], "/surplus", "Opening Surplus Board."],
      [["storage", "cold storage", "warehouse"], "/storage", "Opening Cold Storage."],
      [["transport", "truck", "vehicle", "delivery"], "/transport", "Opening Transport Booking."],
      [["price intelligence", "market price", "intelligence", "forecast"], "/intelligence", "Opening Price Intelligence."],
      [["crop recommendation", "crop & weather", "weather"], "/ai/crop-recommendation", "Opening Crop & Weather."],
      [["profit calculator", "profit calc", "profit"], "/ai/profit-calculator", "Opening Profit Calculator."],
      [["spoilage", "leaf scan", "crop health"], "/ai/crop-health", "Opening Spoilage Guard."],
      [["npk", "schemes", "msp"], "/ai/npk-advisor", "Opening NPK & Govt Schemes."],
      [["dashboard", "my dashboard"], "/farmer", "Opening Dashboard."],
      [["notifications", "alerts"], "/notifications", "Opening Notifications."],
      [["home"], "/", "Opening Home page."],
    ];

    if (/^(open|go to|show|navigate|take me|visit)\b/.test(lower) || navRoutes.some(([kws]) => kws.some((k) => lower === k))) {
      for (const [kws, path, msg] of navRoutes) {
        if (kws.some((k) => lower.includes(k))) {
          navigate(path);
          setReplyText(msg);
          speakReply(msg);
          return;
        }
      }
    }

    setCmdBusy(true);
    try {
      const res = await api<{ reply?: string }>("/ai/assistant", {
        method: "POST",
        body: { message: text },
      });
      const ans = res.reply || "No answer available.";
      setReplyText(ans);
      speakReply(ans);
    } catch (e: any) {
      setErr(e?.message || "Could not process voice command.");
    } finally {
      setCmdBusy(false);
    }
  }

  function stopAudioMeter() {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
    setMicLevel(0);
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }

  async function toggleBrowserMic() {
    if (listening && recorderRef.current) {
      recorderRef.current.stop();
      setListening(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setErr("Microphone recording is unavailable in this browser. Type your command below.");
      return;
    }
    setErr("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];

      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          analyser.getByteFrequencyData(data);
          const avg = data.reduce((s, v) => s + v, 0) / data.length;
          setMicLevel(Math.min(100, Math.round((avg / 64) * 100)));
          rafRef.current = requestAnimationFrame(tick);
        };
        tick();
      }

      const mimeType = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "";
      const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = async () => {
        stopAudioMeter();
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || "audio/webm" });
        if (blob.size < 400) {
          setErr("Recording was too short. Tap the mic, speak, then tap again to send.");
          return;
        }
        setCmdBusy(true);
        try {
          const form = new FormData();
          form.append("file", blob, "voice-command.webm");
          const token = getToken();
          const resp = await fetch("/api/elevenlabs/transcribe", {
            method: "POST",
            headers: token ? { Authorization: `Bearer ${token}` } : undefined,
            body: form,
          });
          if (!resp.ok) {
            const errJson = await resp.json().catch(() => ({}));
            throw new Error(errJson?.detail || "Could not transcribe audio.");
          }
          const json = (await resp.json()) as { text?: string };
          const text = (json.text || "").trim();
          if (!text) {
            setErr("No speech detected in recording. Please speak closer to the mic.");
            return;
          }
          setCmdInput(text);
          await runCommand(text);
        } catch (e: any) {
          setErr(e?.message || "Transcription failed.");
        } finally {
          setCmdBusy(false);
        }
      };
      recorderRef.current = rec;
      rec.start();
      setListening(true);
    } catch (e: any) {
      stopAudioMeter();
      setListening(false);
      setErr(e?.message || "Could not access microphone.");
    }
  }

  function toggleOpen() {
    setOpen((v) => !v);
    setErr("");
  }

  async function startElevenLabsCall() {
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

  function handleCmdSubmit(e: FormEvent) {
    e.preventDefault();
    void runCommand(cmdInput);
  }

  if (signedUrl) {
    return (
      <div ref={hostRef} className="fixed bottom-5 right-5 z-50 flex flex-col items-end gap-2">
        <button
          type="button"
          onClick={() => setSignedUrl("")}
          className="rounded-full border border-stone-200 bg-white px-3 py-1 text-xs font-semibold text-forest-900 shadow-sm hover:bg-forest-50"
        >
          ← Back to Quick Voice
        </button>
        {createElement("elevenlabs-convai", { "signed-url": signedUrl })}
      </div>
    );
  }

  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col items-end gap-2">
      {open && (
        <div ref={hostRef} className="w-80 rounded-2xl border border-stone-200 bg-white p-4 shadow-2xl">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-forest-800">HarvestAI Voice Control</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                title={speakBack ? "Voice reply on" : "Voice reply muted"}
                onClick={() => setSpeakBack((v) => !v)}
                className={`rounded p-1 text-xs ${speakBack ? "bg-forest-50 text-forest-700" : "text-stone-400"}`}
              >
                <Volume2 className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={() => setOpen(false)} className="rounded p-1 text-stone-500 hover:bg-stone-100">
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
          <p className="mb-3 text-xs text-stone-600">
            Tap mic to record, speak (e.g. <strong>&ldquo;Open marketplace&rdquo;</strong> or <strong>&ldquo;Tomato price?&rdquo;</strong>), then tap again to send.
          </p>

          <form onSubmit={handleCmdSubmit} className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void toggleBrowserMic()}
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition ${
                listening ? "animate-pulse bg-red-600 text-white" : "bg-forest-100 text-forest-800 hover:bg-forest-200"
              }`}
              title={listening ? "Tap to stop & send" : "Tap to speak"}
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <input
              type="text"
              value={cmdInput}
              onChange={(e) => setCmdInput(e.target.value)}
              placeholder={listening ? "Recording… tap mic to send" : "Speak or type command…"}
              className="input !h-9 !py-1.5 text-xs"
            />
            <button
              type="submit"
              disabled={cmdBusy || !cmdInput.trim()}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-forest-700 text-white transition hover:bg-forest-800 disabled:opacity-50"
              title="Run command"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>

          {listening && (
            <div className="mt-2 flex items-center gap-2">
              <span className="text-[11px] font-medium text-red-600">Mic live</span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-stone-200">
                <div
                  className="h-full rounded-full bg-forest-600 transition-all duration-75"
                  style={{ width: `${Math.max(8, micLevel)}%` }}
                />
              </div>
            </div>
          )}

          {cmdBusy && <p className="mt-2.5 text-xs text-forest-700">Thinking…</p>}
          {replyText && !cmdBusy && (
            <p className="mt-2.5 rounded-xl border border-forest-200 bg-forest-50 p-2.5 text-xs leading-relaxed text-forest-950">
              {replyText}
            </p>
          )}
          {err && <p className="mt-2 text-xs text-red-600">{err}</p>}

          <div className="mt-3 border-t border-stone-100 pt-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void startElevenLabsCall()}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-forest-900 transition hover:bg-forest-50 disabled:opacity-60"
            >
              <PhoneCall className="h-3.5 w-3.5" />
              {busy ? "Connecting ElevenLabs…" : "Launch ElevenLabs Live Call"}
            </button>
          </div>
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
