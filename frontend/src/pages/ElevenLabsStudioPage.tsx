import { createElement, useEffect, useRef, useState, type ReactNode } from "react";
import { api, apiUrl, getToken } from "../lib/api";

type Voice = { voice_id: string; name: string; category?: string };
type Status = { configured: boolean; agent_ready: boolean };
type AudioSlot = "speech" | "sound" | "music" | "isolation" | "voice";

const controlClass = "input w-full";
const cardClass = "card p-5 sm:p-6";
const labelClass = "mb-1.5 block text-sm font-medium text-forest-900";

async function requestAudio(path: string, body: FormData | Record<string, unknown>): Promise<string> {
  const token = getToken();
  const response = await fetch(apiUrl(path), {
    method: "POST",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body instanceof FormData ? {} : { "Content-Type": "application/json" }),
    },
    body: body instanceof FormData ? body : JSON.stringify(body),
  });
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const data = await response.json();
      if (typeof data.detail === "string") message = data.detail;
    } catch {
      // Keep the status-based message when the API response is not JSON.
    }
    throw new Error(message);
  }
  return URL.createObjectURL(await response.blob());
}

function Section({ title, description, children }: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className={cardClass}>
      <div className="mb-5 border-b border-stone-100 pb-4">
        <h2 className="font-display text-lg text-forest-950">{title}</h2>
        <p className="mt-1 text-sm leading-5 text-stone-600">{description}</p>
      </div>
      {children}
    </section>
  );
}

function AudioResult({ src }: { src?: string }) {
  return src ? <audio controls src={src} className="h-10 min-w-0 flex-1" /> : null;
}

export default function ElevenLabsStudioPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [voices, setVoices] = useState<Voice[]>([]);
  const [voiceId, setVoiceId] = useState("");
  const [text, setText] = useState("");
  const [model, setModel] = useState("eleven_v4_turbo");
  const [soundPrompt, setSoundPrompt] = useState("");
  const [musicPrompt, setMusicPrompt] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [targetLanguage, setTargetLanguage] = useState("ta");
  const [dubbing, setDubbing] = useState<Record<string, unknown> | null>(null);
  const [transcript, setTranscript] = useState("");
  const [agentUrl, setAgentUrl] = useState("");
  const [retrainNotice, setRetrainNotice] = useState("");
  const [phoneNumbers, setPhoneNumbers] = useState<Array<{ phone_number?: string; label?: string; provider?: string }>>([]);
  const [outputs, setOutputs] = useState<Partial<Record<AudioSlot, string>>>({});
  const outputsRef = useRef(outputs);
  outputsRef.current = outputs;
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void api<Status>("/elevenlabs/status").then((result) => {
      if (!cancelled) setStatus(result);
    }).catch((reason: unknown) => {
      if (!cancelled) setError(reason instanceof Error ? reason.message : "Could not connect to HarvestAI.");
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!status?.configured) return;
    let cancelled = false;
    void api<{ voices?: Voice[] }>("/elevenlabs/voices").then((result) => {
      if (cancelled) return;
      const available = result.voices ?? [];
      setVoices(available);
      setVoiceId((current) => current || available[0]?.voice_id || "");
    }).catch((reason: unknown) => {
      if (!cancelled) setError(reason instanceof Error ? reason.message : "Could not load your voices.");
    });
    void api<{ phone_numbers?: Array<{ phone_number?: string; label?: string; provider?: string }> }>("/elevenlabs/phone-numbers")
      .then((res) => { if (!cancelled) setPhoneNumbers(res.phone_numbers ?? []); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [status?.configured]);

  useEffect(() => () => Object.values(outputsRef.current).forEach((url) => url && URL.revokeObjectURL(url)), []);

  const run = async (key: string, action: () => Promise<void>) => {
    setBusy(key);
    setError("");
    try { await action(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "The request could not be completed."); }
    finally { setBusy(""); }
  };

  const saveAudio = (slot: AudioSlot, url: string) => setOutputs((current) => {
    if (current[slot]) URL.revokeObjectURL(current[slot]!);
    return { ...current, [slot]: url };
  });

  const uploadAudio = (path: string, slot: AudioSlot, file?: File) => run(slot, async () => {
    if (!file) throw new Error("Choose a recording first.");
    const form = new FormData();
    form.append("file", file);
    saveAudio(slot, await requestAudio(path, form));
  });

  const transcribe = (file?: File) => run("transcribe", async () => {
    if (!file) throw new Error("Choose an audio or video file first.");
    const form = new FormData();
    form.append("file", file);
    const token = getToken();
    const response = await fetch(apiUrl("/elevenlabs/transcribe"), {
      method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {}, body: form,
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || "Transcription failed.");
    setTranscript(result.text || "");
  });

  const startDubbing = () => run("dubbing", async () => {
    const result = await api<Record<string, unknown>>("/elevenlabs/dubbing", {
      method: "POST", body: { source_url: sourceUrl, target_language: targetLanguage },
    });
    setDubbing(result);
  });

  const refreshDubbing = () => run("dubbing-refresh", async () => {
    const projectId = dubbing?.dubbing_id;
    if (typeof projectId !== "string") throw new Error("Start a dubbing job first.");
    setDubbing(await api<Record<string, unknown>>(`/elevenlabs/dubbing/${encodeURIComponent(projectId)}`));
  });

  const startAgent = () => run("agent", async () => {
    const result = await api<{ signed_url: string }>("/elevenlabs/agent-session");
    setAgentUrl(result.signed_url);
    if (!document.querySelector('script[data-elevenlabs-convai="true"]')) {
      const script = document.createElement("script");
      script.src = "https://unpkg.com/@elevenlabs/convai-widget-embed";
      script.async = true;
      script.type = "text/javascript";
      script.dataset.elevenlabsConvai = "true";
      document.body.appendChild(script);
    }
  });

  const configured = status?.configured === true;
  const dubbingId = typeof dubbing?.dubbing_id === "string" ? dubbing.dubbing_id : "";
  const dubbingTargets = Array.isArray(dubbing?.target_languages)
    ? dubbing.target_languages.map((entry) => Array.isArray(entry) ? entry[1] : entry).filter(Boolean) as Array<Record<string, unknown>>
    : [];

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <section className="relative mb-8 min-h-[300px] overflow-hidden rounded-3xl bg-forest-950 text-white shadow-lg sm:min-h-[340px]">
        <img src="/images/harvestai-logo-photo.webp" alt="A farmer working in a green field" className="absolute inset-0 h-full w-full object-cover object-center md:left-1/2 md:w-1/2" />
        <div className="absolute inset-0 bg-gradient-to-r from-forest-950 via-forest-950/90 to-forest-950/30 md:from-forest-950 md:via-forest-950/95 md:to-transparent" />
        <div className="relative z-10 flex min-h-[300px] max-w-3xl flex-col justify-center px-6 py-10 sm:min-h-[340px] sm:px-10 lg:px-12">
          <p className="mb-4 inline-flex w-fit items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-white/90 backdrop-blur-sm">HarvestAI <span className="h-1 w-1 rounded-full bg-lime-300" /> Voice workspace</p>
          <h1 className="max-w-xl font-display text-4xl leading-tight tracking-tight sm:text-5xl">Give your harvest a voice.</h1>
          <p className="mt-4 max-w-lg text-sm leading-6 text-white/80 sm:text-base">Create clear updates for farmers and buyers, in the languages your community speaks.</p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium ${status?.configured ? "bg-white/15 text-white" : "bg-amber-100 text-amber-950"}`}><span className={`h-2 w-2 rounded-full ${status?.configured ? "bg-lime-300" : "bg-amber-500"}`} />{status?.configured ? "ElevenLabs connected" : status === null ? "Checking connection…" : "Connect ElevenLabs to begin"}</span>
            {status?.agent_ready && <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-medium text-white/90">Voice agent ready</span>}
          </div>
        </div>
      </section>
      {status?.configured === false && <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Add <code>ELEVENLABS_API_KEY</code> to the backend environment and restart the API. Your key stays on the server.</div>}
      {error && <div role="alert" className="mb-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>}

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Text to speech" description="Create a natural voiceover with a voice from your ElevenLabs account.">
          <label className={labelClass} htmlFor="speech-script">Script</label>
          <textarea id="speech-script" className={`${controlClass} min-h-28 resize-y`} maxLength={4000} value={text} onChange={(event) => setText(event.target.value)} placeholder="Write a harvest update or produce listing description…" />
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <select aria-label="Voice" className={controlClass} value={voiceId} onChange={(event) => setVoiceId(event.target.value)}><option value="">Choose a voice</option>{voices.map((voice) => <option key={voice.voice_id} value={voice.voice_id}>{voice.name}{voice.category ? ` · ${voice.category}` : ""}</option>)}</select>
            <select aria-label="Speech model" className={controlClass} value={model} onChange={(event) => setModel(event.target.value)}><option value="eleven_v4_turbo">Eleven v4 Turbo · fast</option><option value="eleven_v4">Eleven v4 · expressive</option><option value="eleven_multilingual_v2">Multilingual v2</option></select>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3"><button className="btn-primary" onClick={() => run("speech", async () => { if (!voiceId) throw new Error("Choose a voice first."); saveAudio("speech", await requestAudio("/elevenlabs/speech", { text, voice_id: voiceId, model_id: model })); })} disabled={!configured || !text.trim() || !!busy}>{busy === "speech" ? "Generating…" : "Generate voice"}</button><AudioResult src={outputs.speech} /></div>
        </Section>

        <Section title="Transcribe a recording" description="Turn field audio into text with speaker labels and timestamps. Uploads are limited to 25 MB.">
          <label className={labelClass} htmlFor="transcription-file">Audio or video file</label>
          <input id="transcription-file" className={controlClass} type="file" accept="audio/*,video/*" onChange={(event) => transcribe(event.target.files?.[0])} disabled={!configured || !!busy} />
          {busy === "transcribe" && <p className="mt-3 text-sm text-stone-500">Transcribing recording…</p>}
          {transcript && <div className="mt-4 rounded-xl bg-forest-50 p-4"><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-forest-700">Transcript</p><p className="whitespace-pre-wrap text-sm leading-6 text-stone-700">{transcript}</p></div>}
        </Section>

        <Section title="Sound effects" description="Generate original audio for tutorials, training, and product media.">
          <label className={labelClass} htmlFor="sound-prompt">Describe the sound</label><input id="sound-prompt" className={controlClass} value={soundPrompt} onChange={(event) => setSoundPrompt(event.target.value)} placeholder="Morning birds beside a green field" />
          <div className="mt-4 flex flex-wrap items-center gap-3"><button className="btn-secondary" onClick={() => run("sound", async () => saveAudio("sound", await requestAudio("/elevenlabs/sound-effects", { prompt: soundPrompt, duration_seconds: 5 })))} disabled={!configured || !soundPrompt.trim() || !!busy}>{busy === "sound" ? "Creating…" : "Create sound"}</button><AudioResult src={outputs.sound} /></div>
        </Section>

        <Section title="Background music" description="Compose an original music bed for an explainer or training clip.">
          <label className={labelClass} htmlFor="music-prompt">Describe the music</label><input id="music-prompt" className={controlClass} value={musicPrompt} onChange={(event) => setMusicPrompt(event.target.value)} placeholder="Warm folk instrumental with flute and gentle percussion" />
          <div className="mt-4 flex flex-wrap items-center gap-3"><button className="btn-secondary" onClick={() => run("music", async () => saveAudio("music", await requestAudio("/elevenlabs/music", { prompt: musicPrompt, music_length_ms: 30000, model_id: "music_v2_5" })))} disabled={!configured || !musicPrompt.trim() || !!busy}>{busy === "music" ? "Composing…" : "Compose 30 seconds"}</button><AudioResult src={outputs.music} /></div>
        </Section>

        <Section title="Clean field audio" description="Reduce wind, traffic, and ambient noise in a recording.">
          <label className={labelClass} htmlFor="isolation-file">Choose a recording · up to 25 MB</label><input id="isolation-file" className={controlClass} type="file" accept="audio/*" onChange={(event) => uploadAudio("/elevenlabs/audio-isolation", "isolation", event.target.files?.[0])} disabled={!configured || !!busy} />
          {busy === "isolation" && <p className="mt-3 text-sm text-stone-500">Cleaning audio…</p>}<AudioResult src={outputs.isolation} />
        </Section>

        <Section title="Voice changer" description="Re-render a recording in a selected account voice.">
          <label className={labelClass} htmlFor="changer-voice">Output voice</label><select id="changer-voice" className={controlClass} value={voiceId} onChange={(event) => setVoiceId(event.target.value)}><option value="">Choose a voice</option>{voices.map((voice) => <option key={voice.voice_id} value={voice.voice_id}>{voice.name}</option>)}</select>
          <label className={`${labelClass} mt-3`} htmlFor="voice-file">Voice recording</label><input id="voice-file" className={controlClass} type="file" accept="audio/*" onChange={(event) => voiceId ? uploadAudio(`/elevenlabs/voice-changer/${encodeURIComponent(voiceId)}`, "voice", event.target.files?.[0]) : setError("Choose an output voice first.")} disabled={!configured || !!busy} />
          {busy === "voice" && <p className="mt-3 text-sm text-stone-500">Processing voice…</p>}<AudioResult src={outputs.voice} />
        </Section>

        <Section title="Dub into another language" description="Create a translated audio track from a public HTTPS media URL.">
          <label className={labelClass} htmlFor="dubbing-url">Public media URL</label><input id="dubbing-url" className={controlClass} type="url" value={sourceUrl} onChange={(event) => setSourceUrl(event.target.value)} placeholder="https://…" />
          <div className="mt-3 flex flex-wrap gap-3"><select aria-label="Target language" className={`${controlClass} sm:max-w-48`} value={targetLanguage} onChange={(event) => setTargetLanguage(event.target.value)}><option value="ta">Tamil</option><option value="hi">Hindi</option><option value="en">English</option><option value="te">Telugu</option><option value="kn">Kannada</option><option value="ml">Malayalam</option></select><button className="btn-secondary" onClick={startDubbing} disabled={!configured || !sourceUrl.startsWith("https://") || !!busy}>{busy === "dubbing" ? "Starting…" : "Start dubbing"}</button></div>
          {dubbing && <div className="mt-4 rounded-xl bg-forest-50 p-4 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><span>Job status: <strong>{String(dubbing.status || "queued")}</strong></span><button className="btn-ghost !px-3 !py-1.5 text-xs" onClick={refreshDubbing} disabled={!!busy}>Refresh</button></div>{dubbingId && <p className="mt-1 text-xs text-stone-600">Project {dubbingId}</p>}{dubbingTargets.map((target, index) => typeof target.language_id === "string" && <button key={index} className="btn-secondary mt-3 mr-2 !px-3 !py-1.5 text-xs" onClick={() => void run("dubbing-audio", async () => { const output = await api<Record<string, unknown>>(`/elevenlabs/dubbing/${encodeURIComponent(dubbingId)}?language_id=${encodeURIComponent(String(target.language_id))}`); const audioUrl = output.rendered_audio_url || (output.outputs as Record<string, unknown> | undefined)?.lossless_audio; if (typeof audioUrl === "string") window.open(audioUrl, "_blank", "noopener,noreferrer"); })}>Open dubbed audio</button>)}</div>}
          <p className="mt-3 text-xs leading-5 text-stone-500">Dubbing uses account credits. Submit only media you have rights to use. Private URLs and direct uploads are not supported.</p>
        </Section>

        <section className={`${cardClass} lg:col-span-2`}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-lg text-forest-950">HarvestAI voice agent</h2>
              <p className="mt-1 text-sm leading-5 text-stone-600">Start a browser voice session or retrain your ElevenLabs agent with all 19 HarvestAI voice actions.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-secondary"
                disabled={!status?.agent_ready || !!busy}
                onClick={() =>
                  void run("retrain", async () => {
                    setRetrainNotice("");
                    const res = await api<{ status: string; client_tools_count: number }>("/elevenlabs/retrain-agent", { method: "POST" });
                    setRetrainNotice(`Agent retrained and synced with ${res.client_tools_count} voice actions.`);
                  })
                }
              >
                {busy === "retrain" ? "Retraining…" : "Retrain Voice Agent"}
              </button>
              <button className="btn-primary" onClick={startAgent} disabled={!status?.agent_ready || !!busy}>{busy === "agent" ? "Connecting…" : "Start voice session"}</button>
            </div>
          </div>
          {retrainNotice && <p role="status" className="mt-3 rounded-xl border border-forest-200 bg-forest-50 px-3.5 py-2 text-xs font-medium text-forest-800">{retrainNotice}</p>}
          <div className="mt-4 rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs text-stone-700">
            <strong>Phone / Toll Calling:</strong>{" "}
            {phoneNumbers.length > 0
              ? phoneNumbers.map((p) => `${p.phone_number || "Number"} (${p.label || p.provider || "ElevenLabs"})`).join(", ")
              : "No phone/toll number is imported in your ElevenLabs account yet. Import a Twilio or SIP number under ElevenLabs → Agents → Phone Numbers to enable inbound/outbound voice calls."}
          </div>
          {!status?.agent_ready && <p className="mt-4 text-sm text-stone-500">Set <code>ELEVENLABS_AGENT_ID</code> in the backend environment after creating your agent in ElevenLabs.</p>}
          {agentUrl && <div className="mt-5 rounded-xl border border-stone-200 bg-cream-50 p-4"><p className="mb-3 text-sm text-stone-600">Allow microphone access when prompted.</p>{createElement("elevenlabs-convai", { "signed-url": agentUrl })}</div>}
        </section>
      </div>
      <p className="mt-5 text-xs text-stone-500">Generated audio, transcription, and dubbing are subject to your ElevenLabs plan and account permissions.</p>
    </div>
  );
}
