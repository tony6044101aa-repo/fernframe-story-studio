import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Camera, Pause, Play, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import type { DocumentaryProject } from "@/lib/documentary-types";
import { captionAt, CHARACTER_LABELS, CHARACTERS, projectToStory, STYLES, storyDuration, type StoryDocument } from "@/lib/story";
import type { StoryPreviewEngine } from "@/lib/scene-engine/story-preview";

interface Props { project: DocumentaryProject; onStoryChange: (story: StoryDocument) => void; onCapturedStill: (still: { time: number; shotName: string; dataUrl: string }) => void; onNext: () => void; }
export function StageStoryPreview({ project, onStoryChange, onCapturedStill, onNext }: Props) {
  const story = useMemo(() => projectToStory(project), [project]);
  const canvas = useRef<HTMLCanvasElement>(null); const overlay = useRef<HTMLCanvasElement>(null);
  const engine = useRef<StoryPreviewEngine | null>(null); const timeRef = useRef(0);
  const [time, setTime] = useState(0); const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(false); const [failed, setFailed] = useState(false);
  const duration = storyDuration(story);
  useEffect(() => {
    let cancelled = false; setReady(false); setFailed(false);
    async function mount() {
      if (!canvas.current || !story.shots.length) return;
      try {
        const mod = await import("@/lib/scene-engine/story-preview");
        if (cancelled || !canvas.current) return;
        const instance = new mod.StoryPreviewEngine(canvas.current, story);
        engine.current = instance; instance.renderAt(timeRef.current); copyOverlay(instance); setReady(true);
      } catch { if (!cancelled) { setFailed(true); toast.error("Não foi possível abrir a prévia neste dispositivo."); } }
    }
    void mount();
    return () => { cancelled = true; engine.current?.dispose(); engine.current = null; };
  }, [story]);
  function copyOverlay(instance: StoryPreviewEngine) {
    const target = overlay.current; if (!target) return;
    const source = instance.getOverlay(); target.width = source.width; target.height = source.height;
    target.getContext("2d")?.drawImage(source, 0, 0);
  }
  useEffect(() => {
    if (!playing || !ready) return;
    let frame = 0; let last = performance.now();
    function tick(now: number) {
      const next = timeRef.current + Math.min(.1, (now - last) / 1000); last = now;
      const value = next >= duration ? 0 : next; timeRef.current = value; setTime(value);
      const instance = engine.current; if (instance) { instance.renderAt(value); copyOverlay(instance); }
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick); return () => cancelAnimationFrame(frame);
  }, [playing, ready, duration]);
  function seek(value: number) { timeRef.current = value; setTime(value); const instance = engine.current; if (instance) { instance.renderAt(value); copyOverlay(instance); } }
  function changeShot(index: number, patch: Partial<StoryDocument["shots"][number]>) {
    onStoryChange({ ...story, shots: story.shots.map((shot, i) => i === index ? { ...shot, ...patch } : shot) });
  }
  return <section className="mx-auto flex w-full max-w-4xl flex-col items-center gap-5">
    <div className="text-center"><h2 className="text-2xl font-bold text-foreground">Cena e direção</h2><p className="mt-2 text-sm text-muted-foreground">{STYLES.find(s => s.id === story.style)?.label} · {story.format.width} × {story.format.height} · {story.format.fps} fps</p></div>
    {!story.shots.length ? <div className="w-full border-y border-border py-16 text-center text-muted-foreground">Seu roteiro aparecerá aqui quando estiver pronto.</div> : <>
      <div className={`story-frame cinema-viewport rounded-lg ${story.style === "fern" ? "story-frame-horizontal" : "story-frame-vertical"}`}>
        <canvas ref={canvas} key={story.style} data-scene-ready={ready} aria-label={`Prévia ${STYLES.find(s => s.id === story.style)?.label}`} />
        <canvas ref={overlay} className="story-captions" aria-hidden="true" />
        {!ready && <div className="absolute inset-0 flex items-center justify-center bg-background text-sm text-muted-foreground">{failed ? "Prévia indisponível" : "Preparando cena…"}</div>}
      </div>
      <p aria-live="off" className="sr-only">{captionAt(story, time)}</p>
      <div className="w-full space-y-3 border-y border-border py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2"><Button disabled={!ready} onClick={() => setPlaying(!playing)} className="gap-2">{playing ? <Pause className="size-4" /> : <Play className="size-4" />}{playing ? "Pausar" : "Reproduzir"}</Button><Button size="icon" variant="outline" aria-label="Voltar ao início" title="Voltar ao início" onClick={() => { setPlaying(false); seek(0); }}><RotateCcw className="size-4" /></Button></div>
          <span className="font-mono text-xs text-muted-foreground" data-testid="preview-time">{time.toFixed(1)}s / {duration.toFixed(1)}s</span>
          <Button variant="outline" disabled={!ready} className="gap-2" onClick={() => { const instance = engine.current; if (!instance) return; onCapturedStill({ time, shotName: "Cena", dataUrl: instance.captureJpeg(time) }); toast.success("Quadro salvo na galeria."); }}><Camera className="size-4" />Capturar quadro</Button>
        </div>
        <Slider aria-label="Tempo da prévia" value={[time]} max={duration} step={.05} onValueChange={values => seek(values[0] ?? 0)} />
        <p className="text-center text-xs text-muted-foreground">{story.voice.word_timings.length ? "Tempos da narração" : "Tempos estimados · narração não gerada"}</p>
      </div>
      <div className="grid w-full gap-3 sm:grid-cols-2">{story.shots.map((shot, i) => <div key={shot.id} className="space-y-3 rounded-lg border border-border bg-card p-4">
        <h3 className="text-sm font-semibold text-primary">Cena {i + 1}</h3><p className="text-sm text-foreground">{shot.narration}</p>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs text-muted-foreground">Luz<select className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-foreground" value={shot.look} onChange={e => changeShot(i, { look: e.target.value as typeof shot.look })}>{[["storm", "Tempestade"], ["gold", "Dourado"], ["day", "Dia"], ["dusk", "Entardecer"], ["night", "Noite"], ["cold", "Frio"]].map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
          <label className="text-xs text-muted-foreground">Câmera<select className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-foreground" value={shot.camera.beat} onChange={e => changeShot(i, { camera: { ...shot.camera, beat: e.target.value as typeof shot.camera.beat } })}>{[["push-in", "Aproximação"], ["aerial", "Aérea"], ["descend", "Descida"], ["pan", "Panorâmica"], ["hold", "Fixa"]].map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        </div>
        {story.style !== "fern" && <label className="block text-xs text-muted-foreground">Personagem<select className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-foreground" value={shot.actors[0]?.char ?? "ranger"} onChange={e => changeShot(i, { actors: [{ char: e.target.value, pose: shot.actors[0]?.pose ?? "point", face: shot.actors[0]?.face ?? "deadpan", pos: shot.actors[0]?.pos ?? [0, 0, 0], facing: shot.actors[0]?.facing ?? 1 }, ...shot.actors.slice(1)] })}>{CHARACTERS.map((char, index) => <option key={char} value={char}>{CHARACTER_LABELS[index]}</option>)}</select></label>}
      </div>)}</div>
    </>}
    <Button onClick={onNext} className="gap-2">Continuar para Exportar<ArrowRight className="size-4" /></Button>
  </section>;
}