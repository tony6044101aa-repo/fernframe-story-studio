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
import { SCENE_ENVIRONMENT_PRESETS, applyEnvironmentPreset } from "@/lib/documentary-types";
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

  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(2.8);
  const [selectedShotId, setSelectedShotId] = useState<string>(project.shots[0]?.id ?? "shot-1");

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
    // Mount once for the canvas lifecycle; subsequent updates flow via updateParams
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
      if (next >= totalDuration) {
        next = 0;
      }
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

  const editingShot =
    project.shots.find((s) => s.id === selectedShotId) ?? activeShot ?? project.shots[0];

  return (
    <section className="mx-auto flex w-full max-w-5xl flex-col items-center gap-6">
      <div className="text-center">
        <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          Estúdio de Direção 3D
        </h2>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Escolha o tema do ambiente, ajuste câmeras, lentes, clima e legendas em tempo real no formato cinema 2.39:1.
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

      {/* Environment / Theme */}
      <div className="neon-panel w-full rounded-2xl p-5">
        <h3 className="mb-3 flex items-center justify-center gap-2 text-sm font-semibold uppercase tracking-wider text-primary sm:justify-start">
          <Sparkles className="size-4" />
          Tema do cenário 3D
        </h3>
        <p className="mb-4 text-center text-xs text-muted-foreground sm:text-left">
          Escolha um ambiente base para combinar com a história. Depois ajuste os detalhes abaixo.
        </p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {SCENE_ENVIRONMENT_PRESETS.map((preset) => {
            const active = (project.scene.environment ?? "night_road") === preset.key;
            return (
              <button
                key={preset.key}
                type="button"
                onClick={() => onUpdateScene(applyEnvironmentPreset(project.scene, preset.key))}
                className={`rounded-xl border px-3 py-3 text-left transition-all ${
                  active
                    ? "border-primary bg-primary/15 text-foreground shadow-[0_0_0_1px_rgba(34,211,238,0.25)]"
                    : "border-border/60 bg-background/50 text-muted-foreground hover:border-primary/40 hover:text-foreground"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-foreground">{preset.label}</span>
                  {active && <span className="rounded-full bg-primary/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">Ativo</span>}
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{preset.description}</p>
              </button>
            );
          })}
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
              <span className="text-xs text-foreground">Faróis no horizonte</span>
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