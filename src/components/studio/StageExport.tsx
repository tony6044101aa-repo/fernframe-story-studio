import { useRef, useState } from "react";
import { Video, Download, Images, Loader2, ArrowRight, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import type { DocumentaryProject } from "@/lib/documentary-types";

interface CapturedStill {
  time: number;
  shotName: string;
  dataUrl: string;
}

interface StageExportProps {
  project: DocumentaryProject;
  audioUrl: string | null;
  stills: CapturedStill[];
  onAddStills: (next: CapturedStill[]) => void;
  onNext: () => void;
}

export function StageExport({
  project,
  audioUrl,
  stills,
  onAddStills,
  onNext,
}: StageExportProps) {
  const hiddenCanvasRef = useRef<HTMLCanvasElement>(null);
  const [rendering, setRendering] = useState(false);
  const [capturingStills, setCapturingStills] = useState(false);
  const [progress, setProgress] = useState(0);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);

  const totalDuration = Number(
    ((project.shots[project.shots.length - 1]?.t1 ?? 20) + project.scene.blackTailSec).toFixed(2),
  );

  async function handleGenerateAllStills() {
    const canvas = hiddenCanvasRef.current;
    if (!canvas) return;
    setCapturingStills(true);
    try {
      const mod = await import("@/lib/scene-engine/documentary-engine");
      const engine = new mod.Documentary3DEngine(
        canvas,
        { shots: project.shots, scene: project.scene, assets: project.assets },
        1280,
        720,
      );
      await engine.syncCastAssets(project.assets, true);

      const batch: CapturedStill[] = [];
      for (const shot of project.shots) {
        const mid = Number(((shot.t0 + shot.t1) / 2).toFixed(2));
        const dataUrl = engine.captureJpeg(mid, 0.92);
        batch.push({ time: mid, shotName: shot.name, dataUrl });
      }
      engine.dispose();
      onAddStills(batch);
      toast.success(`${batch.length} quadros de referência gerados.`);
    } catch {
      toast.error("Não foi possível gerar os quadros agora.");
    } finally {
      setCapturingStills(false);
    }
  }

  async function handleRecordVideo() {
    const canvas = hiddenCanvasRef.current;
    if (!canvas || typeof MediaRecorder === "undefined") {
      toast.error("Gravação direta de vídeo não é suportada neste navegador.");
      return;
    }

    setRendering(true);
    setProgress(2);
    if (recordedUrl) {
      URL.revokeObjectURL(recordedUrl);
      setRecordedUrl(null);
    }

    try {
      const mod = await import("@/lib/scene-engine/documentary-engine");
      const engine = new mod.Documentary3DEngine(
        canvas,
        { shots: project.shots, scene: project.scene, assets: project.assets },
        1280,
        720,
      );
      await engine.syncCastAssets(project.assets, true);

      const canvasStream = canvas.captureStream(30);
      const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

      let audioEl: HTMLAudioElement | null = null;
      let audioCtx: AudioContext | null = null;
      if (audioUrl) {
        audioEl = new Audio(audioUrl);
        audioEl.crossOrigin = "anonymous";
        audioCtx = new AudioContext();
        const src = audioCtx.createMediaElementSource(audioEl);
        const dest = audioCtx.createMediaStreamDestination();
        src.connect(dest);
        src.connect(audioCtx.destination);
        const audioTrack = dest.stream.getAudioTracks()[0];
        if (audioTrack) tracks.push(audioTrack);
      }

      const combined = new MediaStream(tracks);
      const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp9,opus")
        ? "video/webm;codecs=vp9,opus"
        : "video/webm";
      const recorder = new MediaRecorder(combined, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const donePromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mime }));
      });

      recorder.start(250);
      if (audioEl) {
        await audioEl.play().catch(() => undefined);
      }

      const startTs = performance.now();
      await new Promise<void>((resolve) => {
        const step = () => {
          const elapsed = (performance.now() - startTs) / 1000;
          if (elapsed >= totalDuration) {
            engine.renderAt(totalDuration);
            setProgress(100);
            resolve();
            return;
          }
          engine.renderAt(elapsed);
          setProgress(Math.min(99, Math.round((elapsed / totalDuration) * 100)));
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });

      recorder.stop();
      audioEl?.pause();
      await audioCtx?.close().catch(() => undefined);
      const blob = await donePromise;
      engine.dispose();

      const url = URL.createObjectURL(blob);
      setRecordedUrl(url);
      toast.success("Vídeo pronto para download!");
    } catch {
      toast.error("Não foi possível concluir a exportação do vídeo.");
    } finally {
      setRendering(false);
    }
  }

  return (
    <section className="mx-auto flex w-full max-w-4xl flex-col items-center gap-6">
      <div className="text-center">
        <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          Exportar Vídeo e Quadros
        </h2>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Gere o vídeo completo em formato cinema 2.39:1 com sua narração sincronizada ou capture quadros em alta definição.
        </p>
      </div>

      <canvas ref={hiddenCanvasRef} className="hidden" />

      <div className="neon-panel flex w-full flex-col items-center gap-5 rounded-2xl p-6 text-center">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Badge variant="outline" className="border-primary/40 font-mono text-xs text-primary">
            Duração: {totalDuration.toFixed(1)}s
          </Badge>
          <Badge variant="outline" className="border-neon-amber/40 font-mono text-xs text-neon-amber">
            {project.shots.length} planos • 2.39:1
          </Badge>
          <Badge
            variant="outline"
            className={
              audioUrl
                ? "border-neon-emerald/50 bg-neon-emerald/10 text-neon-emerald"
                : "border-border text-muted-foreground"
            }
          >
            {audioUrl ? "Narração anexada" : "Sem áudio anexado (opcional)"}
          </Badge>
        </div>

        {rendering && (
          <div className="w-full max-w-md space-y-2">
            <Progress value={progress} className="h-2.5" />
            <p className="font-mono text-xs text-primary">Gravando cena completa... {progress}%</p>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button
            type="button"
            disabled={rendering}
            onClick={() => void handleRecordVideo()}
            className="neon-btn-primary h-11 gap-2 rounded-xl px-6 font-semibold"
          >
            {rendering ? <Loader2 className="size-4 animate-spin" /> : <Video className="size-4" />}
            {rendering ? "Exportando vídeo..." : "Exportar vídeo completo"}
          </Button>

          <Button
            type="button"
            variant="outline"
            disabled={capturingStills}
            onClick={() => void handleGenerateAllStills()}
            className="h-11 gap-2 rounded-xl border-primary/40 bg-background/60 px-5"
          >
            {capturingStills ? <Loader2 className="size-4 animate-spin" /> : <Images className="size-4 text-primary" />}
            Gerar galeria de quadros
          </Button>
        </div>

        {recordedUrl && (
          <div className="mt-2 flex w-full max-w-xl flex-col items-center gap-3 border-t border-border/60 pt-5">
            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-neon-emerald">
              <CheckCircle2 className="size-4" />
              Vídeo concluído
            </span>
            <video src={recordedUrl} controls className="cinema-viewport w-full rounded-xl" />
            <a
              href={recordedUrl}
              download={`${project.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "video-3d"}.webm`}
              className="neon-btn-amber inline-flex h-10 items-center gap-2 rounded-xl px-5 text-sm font-semibold"
            >
              <Download className="size-4" />
              Baixar vídeo (.webm)
            </a>
          </div>
        )}
      </div>

      {stills.length > 0 && (
        <div className="neon-panel w-full rounded-2xl p-5">
          <h3 className="mb-4 text-center text-sm font-semibold uppercase tracking-wider text-primary">
            Galeria de quadros ({stills.length})
          </h3>
          <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
            {stills.map((still, idx) => (
              <div
                key={`${still.time}-${idx}`}
                className="group overflow-hidden rounded-xl border border-border/60 bg-background/60"
              >
                <img
                  src={still.dataUrl}
                  alt={`Quadro ${idx + 1} em ${still.time}s`}
                  className="aspect-video w-full object-cover"
                />
                <div className="flex items-center justify-between px-3 py-2 text-xs">
                  <span className="font-mono text-muted-foreground">{still.time.toFixed(1)}s</span>
                  <a
                    href={still.dataUrl}
                    download={`quadro_${idx + 1}_${still.time}s.jpg`}
                    className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                  >
                    <Download className="size-3" />
                    Baixar
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <Button onClick={onNext} className="neon-btn-primary h-11 gap-2 rounded-xl px-7 font-semibold">
        Continuar para Trilha e YouTube
        <ArrowRight className="size-4" />
      </Button>
    </section>
  );
}