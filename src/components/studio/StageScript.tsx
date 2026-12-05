import { useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  Sparkles,
  Upload,
  FileText,
  Volume2,
  Square,
  ArrowRight,
  Loader2,
  Copy,
  Check,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import type { DocumentaryProject } from "@/lib/documentary-types";
import { parseSrtToBeats } from "@/lib/srt-beats";
import { generateFernScriptAndPrompts } from "@/lib/skill-ai.functions";

interface StageScriptProps {
  project: DocumentaryProject;
  audioFileName: string | null;
  onUpdateScript: (script: string) => void;
  onApplyGeneratedScript: (payload: {
    title?: string;
    voiceover: string;
    titleLine1?: string;
    titleLine2?: string;
    prompts?: { vehicle?: string; person?: string; grass?: string; trees?: string };
  }) => void;
  onApplySrt: (rawSrt: string) => void;
  onUploadAudio: (file: File) => void;
  onNext: () => void;
}

export function StageScript({
  project,
  audioFileName,
  onUpdateScript,
  onApplyGeneratedScript,
  onApplySrt,
  onUploadAudio,
  onNext,
}: StageScriptProps) {
  const [generating, setGenerating] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [copied, setCopied] = useState(false);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const srtInputRef = useRef<HTMLInputElement>(null);
  const generateScriptFn = useServerFn(generateFernScriptAndPrompts);

  const wordCount = project.voiceoverScript.trim().split(/\s+/).filter(Boolean).length;
  const paceOk = wordCount >= 55 && wordCount <= 95;

  async function handleGenerateScript() {
    if (!project.selectedIdea) {
      toast.info("Escolha uma ideia na etapa 1 primeiro, ou escreva seu roteiro diretamente abaixo.");
      return;
    }
    setGenerating(true);
    try {
      const res = await generateScriptFn({
        data: {
          yearAndTime: project.selectedIdea.yearAndTime,
          place: project.selectedIdea.place,
          character: project.selectedIdea.character,
          heroObject: project.selectedIdea.heroObject,
          hook: project.selectedIdea.hook,
        },
      });
      if (res.voiceover) {
        onApplyGeneratedScript({
          ...(res.title ? { title: res.title } : {}),
          voiceover: res.voiceover,
          ...(res.titleLine1 ? { titleLine1: res.titleLine1 } : {}),
          ...(res.titleLine2 ? { titleLine2: res.titleLine2 } : {}),
          ...(res.prompts ? { prompts: res.prompts } : {}),
        });
        toast.success("Roteiro e descrições 3D atualizados.");
      } else {
        toast.error("Não foi possível gerar o roteiro.");
      }
    } catch {
      toast.error("Erro ao gerar roteiro. Tente novamente.");
    } finally {
      setGenerating(false);
    }
  }

  function handleSpeakToggle() {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      toast.error("Leitura por voz não disponível neste navegador.");
      return;
    }
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    const utter = new SpeechSynthesisUtterance(project.voiceoverScript);
    utter.lang = "pt-BR";
    utter.rate = 0.94;
    utter.onend = () => setSpeaking(false);
    utter.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utter);
  }

  async function handleSrtFile(file: File) {
    const raw = await file.text();
    const parsed = parseSrtToBeats(raw);
    if (parsed.beats.length === 0) {
      toast.error("Arquivo .srt inválido ou sem marcações de tempo.");
      return;
    }
    onApplySrt(raw);
    toast.success(`Legendas sincronizadas: ${parsed.beats.length} tempos carregados.`);
  }

  async function handleCopy() {
    await navigator.clipboard.writeText(project.voiceoverScript);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
    toast.success("Texto da narração copiado.");
  }

  return (
    <section className="mx-auto flex w-full max-w-4xl flex-col items-center gap-6">
      <div className="text-center">
        <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          Roteiro, Narração e Ritmo
        </h2>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Abertura direta em cerca de 75 palavras. Envie sua narração MP3 e o arquivo SRT para sincronizar os cortes.
        </p>
      </div>

      <div className="neon-panel flex w-full flex-col gap-4 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="border-primary/40 font-mono text-xs text-primary">
              {wordCount} palavras
            </Badge>
            <Badge
              variant="outline"
              className={`font-mono text-xs ${
                paceOk
                  ? "border-neon-emerald/50 bg-neon-emerald/10 text-neon-emerald"
                  : "border-neon-amber/50 bg-neon-amber/10 text-neon-amber"
              }`}
            >
              ~{project.voDuration.toFixed(1)}s estimados
            </Badge>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleSpeakToggle}
              className="gap-1.5 border-border bg-background/60"
            >
              {speaking ? <Square className="size-3.5" /> : <Volume2 className="size-3.5" />}
              {speaking ? "Parar voz" : "Ouvir prévia"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleCopy()}
              className="gap-1.5 border-border bg-background/60"
            >
              {copied ? <Check className="size-3.5 text-neon-emerald" /> : <Copy className="size-3.5" />}
              Copiar texto
            </Button>
            <Button
              size="sm"
              onClick={() => void handleGenerateScript()}
              disabled={generating}
              className="neon-btn-primary gap-1.5"
            >
              {generating ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
              Gerar roteiro
            </Button>
          </div>
        </div>

        <Textarea
          value={project.voiceoverScript}
          onChange={(e) => onUpdateScript(e.target.value)}
          rows={6}
          className="resize-y border-border bg-background/70 text-base leading-relaxed text-foreground"
          placeholder="Escreva a narração da abertura..."
        />

        <div className="grid gap-3 pt-1 sm:grid-cols-2">
          <input
            ref={audioInputRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                onUploadAudio(f);
                toast.success(`Áudio "${f.name}" pronto para exportação.`);
              }
            }}
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => audioInputRef.current?.click()}
            className="h-12 justify-center gap-2 border-dashed border-primary/40 bg-background/50 hover:border-primary"
          >
            <Upload className="size-4 text-primary" />
            <span className="truncate text-sm">
              {audioFileName ? `Áudio: ${audioFileName}` : "Enviar narração (MP3 / WAV)"}
            </span>
          </Button>

          <input
            ref={srtInputRef}
            type="file"
            accept=".srt,text/plain"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleSrtFile(f);
            }}
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => srtInputRef.current?.click()}
            className="h-12 justify-center gap-2 border-dashed border-neon-amber/40 bg-background/50 hover:border-neon-amber"
          >
            <FileText className="size-4 text-neon-amber" />
            <span className="truncate text-sm">
              {project.srtRaw ? "SRT carregado (trocar arquivo)" : "Enviar marcações (.SRT)"}
            </span>
          </Button>
        </div>
      </div>

      <div className="neon-panel w-full rounded-2xl p-5">
        <h3 className="mb-3 text-center text-sm font-semibold uppercase tracking-wider text-primary">
          Divisão automática de tempos ({project.beats.length} frases)
        </h3>
        {project.beats.length === 0 ? (
          <p className="py-4 text-center text-xs text-muted-foreground">
            Digite ou gere sua narração acima — ou envie um arquivo .SRT — para calcular os tempos de cada cena.
          </p>
        ) : (
          <div className="space-y-2">
            {project.beats.map((beat) => (
              <div
                key={beat.id}
                className="flex flex-col gap-1 rounded-xl border border-border/60 bg-background/50 px-3.5 py-2.5 sm:flex-row sm:items-center sm:gap-4"
              >
                <span className="shrink-0 font-mono text-xs text-neon-amber">
                  {beat.start.toFixed(2)}s – {beat.end.toFixed(2)}s
                </span>
                <p className="text-sm text-foreground/90">{beat.text}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      <Button onClick={onNext} className="neon-btn-primary h-11 gap-2 rounded-xl px-7 font-semibold">
        Continuar para Modelos 3D
        <ArrowRight className="size-4" />
      </Button>
    </section>
  );
}