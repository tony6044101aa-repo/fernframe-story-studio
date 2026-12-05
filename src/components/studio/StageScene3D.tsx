import { useEffect, useRef, useState } from "react";
import {
  Play,
  Pause,
  Camera,
  RotateCcw,
  ArrowRight,
  Film,
  Sliders,
  Type,
  Sparkles,
  Upload,
  Wand2,
  Video,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import type {
  DocumentaryProject,
  SceneSettings,
  ShotPreset,
  ShotSpec,
} from "@/lib/documentary-types";
import type { Documentary3DEngine } from "@/lib/scene-engine/documentary-engine";

interface StageScene3DProps {
  project: DocumentaryProject;
  onUpdateScene: (patch: Partial<SceneSettings>) => void;
  onUpdateShot: (shotId: string, patch: Partial<ShotSpec>) => void;
  onCapturedStill: (still: { time: number; shotName: string; dataUrl: string }) => void;
  onNext: () => void;
}

const PRESET_LABELS: Record<ShotPreset, string> = {
  establish: "Abertura aérea",
  vehicle: "Plano do veículo",
  person: "Órbita no personagem",
  detail: "Detalhe do objeto",
  closeup: "Close-up dramático",
  over_shoulder: "Sobre o ombro",
  reveal: "Revelação final",
};

const LENS_OPTIONS = [24, 32, 35, 50, 70, 85];

function clamp(v: number, min: number, max: number) { return Math.min(max, Math.max(min, v)); }

function rgbToHex(r: number, g: number, b: number) {
  const h = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

function mixHex(hex: string, target: string, t: number) {
  const parse = (c: string) => {
    const m = c.replace("#", "");
    const full = m.length === 3 ? m.split("").map((x) => x + x).join("") : m;
    const n = parseInt(full, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  };
  try {
    const a = parse(hex); const b = parse(target);
    return rgbToHex(a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t);
  } catch { return hex; }
}

function deriveSceneFromTheme(theme: string): Partial<SceneSettings> {
  const t = theme.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const pick = (...words: string[]) => words.some((w) => t.includes(w));
  let base: Partial<SceneSettings> = {
    environment: "night_road",
    fogHex: "#172231", zenithHex: "#03060d", fogDensity: 0.02,
    moonIntensity: 1.18, moonColorHex: "#a9bfff", ambientIntensity: 0.72,
    vignette: 0.38, grain: 0.045, bloomStrength: 0.55,
    roadVisible: true, headlightsVisible: true, smokeVisible: true, distantRevealLights: true,
    vegetationColorHex: "#141d18", vegetationDensity: 1, exposureBias: 1,
  };

  if (pick("floresta", "mata", "selva", "bosque", "jungle", "forest", "wood")) base = {
    ...base, environment: "night_forest", fogHex: "#0f1a16", zenithHex: "#020805", fogDensity: 0.03,
    moonIntensity: 0.95, moonColorHex: "#9fd6b8", ambientIntensity: 0.55,
    vignette: 0.46, grain: 0.055, bloomStrength: 0.4,
    roadVisible: false, headlightsVisible: false, smokeVisible: false, distantRevealLights: false,
    vegetationColorHex: "#0f2318", vegetationDensity: 1.4,
  };
  if (pick("cidade", "urbano", "rua", "bairro", "beco", "city", "urban", "favela")) base = {
    ...base, environment: "night_city", fogHex: "#141b24", zenithHex: "#050810", fogDensity: 0.016,
    moonIntensity: 0.7, moonColorHex: "#c8d6ff", ambientIntensity: 0.9,
    vignette: 0.32, grain: 0.035, bloomStrength: 0.7,
    roadVisible: true, headlightsVisible: true, smokeVisible: false, distantRevealLights: true,
    vegetationColorHex: "#1a2220", vegetationDensity: 0.45, exposureBias: 1.05,
  };
  if (pick("deserto", "desert", "areia", "duna", "sert")) base = {
    ...base, environment: "night_desert", fogHex: "#1b1a1a", zenithHex: "#070708", fogDensity: 0.012,
    moonIntensity: 1.35, moonColorHex: "#d7d2c6", ambientIntensity: 0.62,
    vignette: 0.34, grain: 0.05, bloomStrength: 0.35,
    roadVisible: false, headlightsVisible: false, smokeVisible: false, distantRevealLights: false,
    vegetationColorHex: "#3a3426", vegetationDensity: 0.2, exposureBias: 1.05,
  };
  if (pick("praia", "mar", "oceano", "costa", "beach", "sea", "ocean", "lago", "rio")) base = {
    ...base, environment: "night_desert", fogHex: "#0e1a24", zenithHex: "#041018", fogDensity: 0.022,
    moonIntensity: 1.1, moonColorHex: "#b9d7ff", ambientIntensity: 0.7,
    vignette: 0.3, grain: 0.04, bloomStrength: 0.5,
    roadVisible: false, headlightsVisible: false, smokeVisible: false, distantRevealLights: false,
    vegetationColorHex: "#1a2a22", vegetationDensity: 0.15, exposureBias: 1.0,
  };
  if (pick("montanha", "serra", "neve", "snow", "mountain", "penhasco")) base = {
    ...base, environment: "foggy_forest", fogHex: "#2a3440", zenithHex: "#0a1018", fogDensity: 0.035,
    moonIntensity: 0.85, moonColorHex: "#d7e6f5", ambientIntensity: 0.75,
    vignette: 0.36, grain: 0.05, bloomStrength: 0.35,
    roadVisible: false, headlightsVisible: false, smokeVisible: false, distantRevealLights: false,
    vegetationColorHex: "#22303a", vegetationDensity: 0.6, exposureBias: 1.0,
  };
  if (pick("estrada", "rodovia", "highway", "road", "asfalto")) base = { ...base, roadVisible: true };

  if (pick("entardecer", "por do sol", "sunset", "dusk", "tarde")) base = {
    ...base, fogHex: "#5a3a2a", zenithHex: "#1a2238", fogDensity: Math.max(0.012, (base.fogDensity ?? 0.02) - 0.004),
    moonIntensity: 0.45, moonColorHex: "#ffcf9a", ambientIntensity: 1.0, bloomStrength: 0.45, exposureBias: 1.1,
  };
  if (pick("amanhecer", "nascer do sol", "dawn", "sunrise", "manha")) base = {
    ...base, fogHex: "#6a5a5a", zenithHex: "#2a3a5a", fogDensity: 0.014,
    moonIntensity: 0.35, moonColorHex: "#ffd8b0", ambientIntensity: 1.1, bloomStrength: 0.4, exposureBias: 1.15,
  };
  if (pick("dia ", "daylight", "meio dia", "ensolar")) base = {
    ...base, fogHex: "#7a8a9a", zenithHex: "#385a8a", fogDensity: 0.01,
    moonIntensity: 0.25, moonColorHex: "#fff2d8", ambientIntensity: 1.25, bloomStrength: 0.2, grain: 0.02, vignette: 0.2, exposureBias: 1.2,
  };
  if (pick("chuva", "rain", "tempestade", "storm")) base = {
    ...base, fogDensity: (base.fogDensity ?? 0.02) + 0.01, grain: 0.07, vignette: 0.48, bloomStrength: 0.25, exposureBias: 0.9,
  };
  if (pick("neblina", "fog", "nevoa", "mist", "fumaca")) base = { ...base, fogDensity: 0.04, vignette: 0.42, bloomStrength: 0.3 };
  if (pick("terror", "horror", "assust", "medo", "creepy", "sombrio")) base = { ...base, vignette: 0.52, grain: 0.065, bloomStrength: 0.35, exposureBias: 0.9 };
  if (pick("romance", "drama", "melancol")) base = { ...base, vignette: 0.34, bloomStrength: 0.5, grain: 0.035 };

  return base;
}

async function sampleVideoFrame(videoFile: File): Promise<{ avgHex: string; darkHex: string; brightHex: string; brightness: number } | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(videoFile);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.src = url;
    video.playsInline = true;
    const cleanup = () => URL.revokeObjectURL(url);
    video.onerror = () => { cleanup(); resolve(null); };
    video.onloadedmetadata = () => { video.currentTime = Math.min(1, Math.max(0, video.duration * 0.1)); };
    video.onseeked = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 64; canvas.height = 36;
        const ctx = canvas.getContext("2d");
        if (!ctx) { cleanup(); resolve(null); return; }
        ctx.drawImage(video, 0, 0, 64, 36);
        const data = ctx.getImageData(0, 0, 64, 36).data;
        let r = 0, g = 0, b = 0, count = 0;
        let dr = 0, dg = 0, db = 0, dcount = 0;
        let br = 0, bg = 0, bb = 0, bcount = 0;
        for (let i = 0; i < data.length; i += 4) {
          const rr = data[i], gg = data[i + 1], bb2 = data[i + 2];
          const lum = (rr + gg + bb2) / 3;
          r += rr; g += gg; b += bb2; count++;
          if (lum < 80) { dr += rr; dg += gg; db += bb2; dcount++; }
          if (lum > 150) { br += rr; bg += gg; bb += bb2; bcount++; }
        }
        const avg = (v: number) => v / Math.max(1, count);
        const avgD = (v: number, c: number) => (c > 0 ? v / c : avg(v));
        const brightness = (avg(r) + avg(g) + avg(b)) / 3 / 255;
        cleanup();
        resolve({
          avgHex: rgbToHex(avg(r), avg(g), avg(b)),
          darkHex: rgbToHex(avgD(dr, dcount), avgD(dg, dcount), avgD(db, dcount)),
          brightHex: rgbToHex(avgD(br, bcount), avgD(bg, bcount), avgD(bb, bcount)),
          brightness,
        });
      } catch { cleanup(); resolve(null); }
    };
  });
}

export function StageScene3D({
  project,
  onUpdateScene,
  onUpdateShot,
  onCapturedStill,
  onNext,
}: StageScene3DProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<Documentary3DEngine | null>(null);
  const rafRef = useRef<number>(0);
  const timeRef = useRef(2.8);
  const playingRef = useRef(false);
  const lastFrameTsRef = useRef(0);
  const videoInputRef = useRef<HTMLInputElement>(null);

  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(2.8);
  const [selectedShotId, setSelectedShotId] = useState<string>(project.shots[0]?.id ?? "shot-1");
  const [themeText, setThemeText] = useState(project.scene.themeText ?? "");
  const [referenceVideoName, setReferenceVideoName] = useState<string | null>(null);
  const [referenceVideoUrl, setReferenceVideoUrl] = useState<string | null>(null);
  const [analyzingRef, setAnalyzingRef] = useState(false);

  const totalDuration = Number(
    ((project.shots[project.shots.length - 1]?.t1 ?? 20) + project.scene.blackTailSec).toFixed(2),
  );

  const activeShot =
    project.shots.find((s) => currentTime >= s.t0 && currentTime < s.t1) ??
    project.shots.find((s) => s.id === selectedShotId) ??
    project.shots[0];

  useEffect(() => {
    let cancelled = false;
    async function mountEngine() {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const mod = await import("@/lib/scene-engine/documentary-engine");
      if (cancelled) return;
      const engine = new mod.Documentary3DEngine(
        canvas,
        { shots: project.shots, scene: project.scene, assets: project.assets },
        1280,
        720,
      );
      engineRef.current = engine;
      setReady(true);
      engine.renderAt(timeRef.current);
    }
    void mountEngine();
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafRef.current);
      engineRef.current?.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.updateParams({
      shots: project.shots,
      scene: project.scene,
      assets: project.assets,
    });
    if (!playingRef.current) {
      engine.renderAt(timeRef.current);
    }
  }, [project.shots, project.scene, project.assets]);

  useEffect(() => {
    playingRef.current = playing;
    if (!playing) {
      cancelAnimationFrame(rafRef.current);
      return;
    }
    lastFrameTsRef.current = performance.now();
    const tick = (now: number) => {
      if (!playingRef.current) return;
      const dt = Math.min(0.1, (now - lastFrameTsRef.current) / 1000);
      lastFrameTsRef.current = now;
      let next = timeRef.current + dt;
      if (next >= totalDuration) next = 0;
      timeRef.current = next;
      setCurrentTime(next);
      engineRef.current?.renderAt(next);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [playing, totalDuration]);

  function seekTo(t: number) {
    const clamped = Math.max(0, Math.min(totalDuration, t));
    timeRef.current = clamped;
    setCurrentTime(clamped);
    engineRef.current?.renderAt(clamped);
    const hit = project.shots.find((s) => clamped >= s.t0 && clamped < s.t1);
    if (hit) setSelectedShotId(hit.id);
  }

  function handleCaptureStill() {
    const engine = engineRef.current;
    if (!engine) return;
    const dataUrl = engine.captureJpeg(timeRef.current, 0.94);
    const label = activeShot ? PRESET_LABELS[activeShot.preset] : "Quadro";
    onCapturedStill({ time: Number(timeRef.current.toFixed(2)), shotName: label, dataUrl });
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `quadro_${timeRef.current.toFixed(1)}s.jpg`;
    a.click();
    toast.success(`Quadro em ${timeRef.current.toFixed(1)}s capturado.`);
  }

  function handleApplyTheme() {
    const text = themeText.trim();
    if (!text) {
      toast.info("Digite o tema do seu vídeo para aplicar o estilo ao cenário.");
      return;
    }
    const derived = deriveSceneFromTheme(text);
    onUpdateScene({ ...derived, themeText: text });
    toast.success("Tema aplicado ao cenário 3D.");
  }

  async function handleReferenceVideo(file: File) {
    if (referenceVideoUrl) URL.revokeObjectURL(referenceVideoUrl);
    const url = URL.createObjectURL(file);
    setReferenceVideoUrl(url);
    setReferenceVideoName(file.name);
    setAnalyzingRef(true);
    try {
      const sampled = await sampleVideoFrame(file);
      const themeDerived = themeText.trim() ? deriveSceneFromTheme(themeText) : {};
      if (sampled) {
        // Use reference video colors to tint the scene mood
        const fog = mixHex(sampled.darkHex, "#0a0f18", 0.35);
        const zenith = mixHex(sampled.darkHex, "#02050a", 0.7);
        const moon = mixHex(sampled.brightHex, "#cfd8ff", 0.5);
        const isDark = sampled.brightness < 0.35;
        onUpdateScene({
          ...themeDerived,
          themeText: themeText.trim() || project.scene.themeText || "",
          fogHex: fog,
          zenithHex: zenith,
          moonColorHex: moon,
          ambientIntensity: isDark ? 0.62 : 0.95,
          moonIntensity: isDark ? 1.1 : 0.55,
          exposureBias: isDark ? 0.98 : 1.08,
          grain: isDark ? 0.05 : 0.03,
          referenceVideoName: file.name,
        } as Partial<SceneSettings>);
        toast.success("Estilo do vídeo de referência aplicado ao cenário.");
      } else {
        onUpdateScene({ ...themeDerived, themeText: themeText.trim(), referenceVideoName: file.name } as Partial<SceneSettings>);
        toast.success("Vídeo de referência carregado.");
      }
    } finally {
      setAnalyzingRef(false);
    }
  }

  const editingShot =
    project.shots.find((s) => s.id === selectedShotId) ?? activeShot ?? project.shots[0];

  return (
    <section className="mx-auto flex w-full max-w-5xl flex-col items-center gap-6">
      <div className="text-center">
        <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          Estúdio de Direção 3D
        </h2>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Digite o tema do seu vídeo, envie um vídeo de referência de estilo e ajuste a cena 3D em tempo real.
        </p>
      </div>

      {/* Centered Cinema Monitor */}
      <div className="cinema-viewport relative w-full overflow-hidden rounded-2xl bg-background">
        <canvas
          ref={canvasRef}
          data-scene-ready={ready ? "true" : undefined}
          className="block aspect-video w-full bg-background"
        />

        <div className="pointer-events-none absolute top-3 left-3 flex items-center gap-2">
          <Badge className="bg-background/80 font-mono text-[11px] text-primary backdrop-blur-md">
            {activeShot ? `${PRESET_LABELS[activeShot.preset]} • ${activeShot.focal}mm` : "Corte final"}
          </Badge>
        </div>

        <div className="pointer-events-none absolute top-3 right-3">
          <Badge className="bg-background/80 font-mono text-[11px] text-neon-amber backdrop-blur-md">
            {currentTime.toFixed(1)}s / {totalDuration.toFixed(1)}s
          </Badge>
        </div>
      </div>

      {/* Centered Playback Bar */}
      <div className="neon-panel flex w-full flex-col gap-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-between">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              className="neon-btn-primary h-10 gap-2 rounded-xl px-5 font-semibold"
            >
              {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
              {playing ? "Pausar" : "Reproduzir"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Voltar ao início"
              onClick={() => {
                setPlaying(false);
                seekTo(0);
              }}
              className="h-10 w-10 rounded-xl border-border bg-background/60"
            >
              <RotateCcw className="size-4" />
            </Button>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {project.shots.map((shot, idx) => {
              const isCurrent = activeShot?.id === shot.id;
              return (
                <button
                  key={shot.id}
                  type="button"
                  onClick={() => {
                    setPlaying(false);
                    setSelectedShotId(shot.id);
                    seekTo(shot.t0 + Math.min(1.2, (shot.t1 - shot.t0) * 0.35));
                  }}
                  className={`rounded-lg border px-2.5 py-1.5 font-mono text-xs transition-all ${
                    isCurrent
                      ? "border-primary bg-primary/20 text-primary"
                      : "border-border/60 bg-background/50 text-muted-foreground hover:border-primary/40 hover:text-foreground"
                  }`}
                >
                  #{idx + 1} {shot.focal}mm
                </button>
              );
            })}
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={handleCaptureStill}
            className="h-10 gap-2 rounded-xl border-neon-amber/40 bg-background/60 text-neon-amber hover:border-neon-amber"
          >
            <Camera className="size-4" />
            Capturar quadro
          </Button>
        </div>

        <div className="px-1 pt-1">
          <Slider
            min={0}
            max={totalDuration}
            step={0.05}
            value={[currentTime]}
            onValueChange={([v]) => {
              if (typeof v === "number") {
                setPlaying(false);
                seekTo(v);
              }
            }}
          />
        </div>

        {activeShot?.caption && (
          <p className="text-center text-xs italic text-muted-foreground">“{activeShot.caption}”</p>
        )}
      </div>

      {/* Theme + Reference Video */}
      <div className="neon-panel w-full rounded-2xl p-5">
        <h3 className="mb-3 flex items-center justify-center gap-2 text-sm font-semibold uppercase tracking-wider text-primary sm:justify-start">
          <Sparkles className="size-4" />
          Tema e vídeo de referência
        </h3>
        <p className="mb-4 text-center text-xs text-muted-foreground sm:text-left">
          Digite o tema do seu vídeo e (opcionalmente) envie um vídeo de referência. O cenário usa o tema e o estilo/cores do vídeo enviado.
        </p>

        <div className="grid gap-4 lg:grid-cols-[1fr_auto]">
          <div className="space-y-3">
            <label className="block space-y-1.5">
              <span className="text-xs text-muted-foreground">Tema do seu vídeo</span>
              <Input
                value={themeText}
                onChange={(e) => setThemeText(e.target.value)}
                placeholder="Ex.: mistério real em floresta à noite, 1987 / viagem solitária no deserto ao amanhecer..."
                className="h-11 border-border bg-background/70 text-sm"
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={handleApplyTheme} className="neon-btn-primary h-10 gap-2 rounded-xl px-4">
                <Wand2 className="size-4" />
                Aplicar tema ao cenário
              </Button>
              <input
                ref={videoInputRef}
                type="file"
                accept="video/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleReferenceVideo(f);
                }}
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => videoInputRef.current?.click()}
                className="h-10 gap-2 rounded-xl border-dashed border-primary/40 bg-background/60"
              >
                <Upload className="size-4 text-primary" />
                {analyzingRef ? "Analisando vídeo..." : "Enviar vídeo de referência"}
              </Button>
            </div>
            {referenceVideoName && (
              <p className="text-xs text-muted-foreground">
                <span className="text-neon-emerald">Referência carregada:</span> {referenceVideoName}
              </p>
            )}
          </div>

          <div className="w-full lg:w-64">
            <div className="overflow-hidden rounded-xl border border-border/60 bg-background/50">
              {referenceVideoUrl ? (
                <video src={referenceVideoUrl} controls className="aspect-video w-full object-cover" />
              ) : (
                <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 p-4 text-center text-muted-foreground">
                  <Video className="size-7 opacity-60" />
                  <span className="text-[11px]">Prévia do vídeo de referência aparecerá aqui</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Centered Controls Grid */}
      <div className="grid w-full gap-4 lg:grid-cols-2">
        {/* Shot Camera Controls */}
        {editingShot && (
          <div className="neon-panel flex flex-col gap-4 rounded-2xl p-5">
            <h3 className="flex items-center justify-center gap-2 text-sm font-semibold uppercase tracking-wider text-primary sm:justify-start">
              <Film className="size-4" />
              Plano selecionado ({PRESET_LABELS[editingShot.preset]})
            </h3>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {(Object.keys(PRESET_LABELS) as ShotPreset[]).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onUpdateShot(editingShot.id, { preset })}
                  className={`rounded-xl border px-2.5 py-2 text-xs transition-all ${
                    editingShot.preset === preset
                      ? "border-primary bg-primary/15 font-medium text-primary"
                      : "border-border/60 bg-background/50 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {PRESET_LABELS[preset]}
                </button>
              ))}
            </div>

            <div className="space-y-2">
              <span className="text-xs text-muted-foreground">Lente da câmera</span>
              <div className="flex flex-wrap gap-1.5">
                {LENS_OPTIONS.map((mm) => (
                  <button
                    key={mm}
                    type="button"
                    onClick={() =>
                      onUpdateShot(editingShot.id, {
                        focal: mm,
                        useDof: mm >= 70,
                      })
                    }
                    className={`rounded-lg border px-3 py-1 font-mono text-xs ${
                      editingShot.focal === mm
                        ? "border-neon-amber bg-neon-amber/15 text-neon-amber"
                        : "border-border/60 bg-background/50 text-muted-foreground"
                    }`}
                  >
                    {mm}mm
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <div className="flex justify-between font-mono text-xs text-muted-foreground">
                  <span>Exposição</span>
                  <span>{editingShot.exposure.toFixed(2)}</span>
                </div>
                <Slider
                  min={0.75}
                  max={1.6}
                  step={0.05}
                  value={[editingShot.exposure]}
                  onValueChange={([v]) => {
                    if (typeof v === "number") onUpdateShot(editingShot.id, { exposure: v });
                  }}
                />
              </div>

              <div className="flex items-center justify-between rounded-xl border border-border/60 bg-background/50 px-3 py-2">
                <span className="text-xs text-foreground">Desfoque de fundo</span>
                <Switch
                  checked={editingShot.useDof}
                  onCheckedChange={(checked) => onUpdateShot(editingShot.id, { useDof: checked })}
                />
              </div>
            </div>
          </div>
        )}

        {/* Atmosphere & Typewriter Titles */}
        <div className="neon-panel flex flex-col gap-4 rounded-2xl p-5">
          <h3 className="flex items-center justify-center gap-2 text-sm font-semibold uppercase tracking-wider text-primary sm:justify-start">
            <Sliders className="size-4" />
            Atmosfera e Legendas de Abertura
          </h3>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <div className="flex justify-between font-mono text-xs text-muted-foreground">
                <span>Neblina</span>
                <span>{(project.scene.fogDensity * 1000).toFixed(0)}</span>
              </div>
              <Slider
                min={0.008}
                max={0.045}
                step={0.002}
                value={[project.scene.fogDensity]}
                onValueChange={([v]) => {
                  if (typeof v === "number") onUpdateScene({ fogDensity: v });
                }}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between font-mono text-xs text-muted-foreground">
                <span>Granulação</span>
                <span>{Math.round(project.scene.grain * 1000)}</span>
              </div>
              <Slider
                min={0}
                max={0.09}
                step={0.005}
                value={[project.scene.grain]}
                onValueChange={([v]) => {
                  if (typeof v === "number") onUpdateScene({ grain: v });
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex items-center justify-between rounded-xl border border-border/60 bg-background/50 px-3 py-2">
              <span className="text-xs text-foreground">Faróis piscando</span>
              <Switch
                checked={project.scene.headlightFlicker}
                onCheckedChange={(checked) => onUpdateScene({ headlightFlicker: checked })}
              />
            </div>
            <div className="flex items-center justify-between rounded-xl border border-border/60 bg-background/50 px-3 py-2">
              <span className="text-xs text-foreground">Luzes no horizonte</span>
              <Switch
                checked={project.scene.distantRevealLights}
                onCheckedChange={(checked) => onUpdateScene({ distantRevealLights: checked })}
              />
            </div>
          </div>

          <div className="space-y-2 border-t border-border/60 pt-3">
            <p className="flex items-center gap-1.5 text-xs font-medium text-neon-amber">
              <Type className="size-3.5" />
              Legenda datilografada na abertura
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <Input
                value={project.scene.titleLine1}
                onChange={(e) => onUpdateScene({ titleLine1: e.target.value })}
                placeholder="Linha 1 da legenda"
                className="h-9 border-border bg-background/70 font-mono text-xs"
              />
              <Input
                value={project.scene.titleLine2}
                onChange={(e) => onUpdateScene({ titleLine2: e.target.value })}
                placeholder="Linha 2 da legenda"
                className="h-9 border-border bg-background/70 font-mono text-xs"
              />
            </div>
          </div>
        </div>
      </div>

      <Button onClick={onNext} className="neon-btn-primary h-11 gap-2 rounded-xl px-7 font-semibold">
        <Sparkles className="size-4" />
        Ir para Exportação de Vídeo
        <ArrowRight className="size-4" />
      </Button>
    </section>
  );
}
