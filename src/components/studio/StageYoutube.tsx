import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Sparkles, Copy, Check, Music, Youtube, Loader2, Tag, MessageSquare } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { DocumentaryProject, SoundCueItem, YoutubePackage } from "@/lib/documentary-types";
import { generateYoutubeAndCueSheet } from "@/lib/skill-ai.functions";

interface StageYoutubeProps {
  project: DocumentaryProject;
  onUpdatePackage: (cueSheet: SoundCueItem[], youtube: YoutubePackage) => void;
}

export function StageYoutube({ project, onUpdatePackage }: StageYoutubeProps) {
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const generatePkgFn = useServerFn(generateYoutubeAndCueSheet);

  async function copyText(id: string, text: string, label: string) {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
    toast.success(`${label} copiado.`);
  }

  async function handleRegenerate() {
    if (!project.voiceoverScript.trim()) {
      toast.info("Escreva ou gere a narração na etapa 2 antes de criar o pacote YouTube.");
      return;
    }
    setLoading(true);
    try {
      const shotsSummary = project.shots
        .map((s) => `${s.t0}s-${s.t1}s: ${s.preset} (${s.focal}mm)`)
        .join("; ");
      const res = await generatePkgFn({
        data: {
          title: project.title || "Meu Documentário 3D",
          voiceover: project.voiceoverScript,
          shotsSummary,
        },
      });
      if (res.cueSheet && res.youtube) {
        onUpdatePackage(res.cueSheet, res.youtube);
        toast.success("Folha de áudio e pacote YouTube atualizados.");
      } else {
        toast.error("Não foi possível atualizar agora.");
      }
    } catch {
      toast.error("Erro ao gerar pacote de publicação.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="mx-auto flex w-full max-w-4xl flex-col items-center gap-6">
      <div className="text-center">
        <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          Roteiro de Áudio e Pacote YouTube
        </h2>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Marcações prontas para sonorização no seu editor e textos otimizados para publicar seu curta.
        </p>
      </div>

      <Button
        type="button"
        onClick={() => void handleRegenerate()}
        disabled={loading}
        className="neon-btn-primary h-11 gap-2 rounded-xl px-6 font-semibold"
      >
        {loading ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
        {loading ? "Gerando pacote..." : "Gerar áudio e pacote YouTube"}
      </Button>

      {project.cueSheet.length === 0 && project.youtube.titles.length === 0 ? (
        <div className="neon-panel flex w-full flex-col items-center gap-2 rounded-2xl px-6 py-10 text-center">
          <Youtube className="size-7 text-neon-magenta" />
          <p className="text-sm font-medium text-foreground">Pacote pronto para ser gerado</p>
          <p className="max-w-md text-xs text-muted-foreground">
            Assim que seu roteiro estiver pronto, clique no botão acima para criar a folha de efeitos sonoros e os textos completos para o YouTube.
          </p>
        </div>
      ) : (
        <>
      {/* Sound Cue Sheet */}
      <div className="neon-panel w-full rounded-2xl p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-primary">
            <Music className="size-4" />
            Folha de Efeitos Sonoros
          </h3>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              void copyText(
                "cues",
                project.cueSheet.map((c) => `[${c.time}] ${c.sound} — ${c.notes}`).join("\n"),
                "Roteiro de áudio",
              )
            }
            className="gap-1.5 border-border bg-background/60"
          >
            {copiedId === "cues" ? <Check className="size-3.5 text-neon-emerald" /> : <Copy className="size-3.5" />}
            Copiar marcações
          </Button>
        </div>

        <div className="space-y-2">
          {project.cueSheet.map((cue, idx) => (
            <div
              key={`${cue.time}-${idx}`}
              className="flex flex-col gap-1.5 rounded-xl border border-border/60 bg-background/50 p-3.5 sm:flex-row sm:items-center sm:gap-4"
            >
              <span className="w-16 shrink-0 font-mono text-xs font-semibold text-neon-amber">
                {cue.time}
              </span>
              <div className="flex-1">
                <p className="text-sm font-medium text-foreground">{cue.sound}</p>
                <p className="text-xs text-muted-foreground">{cue.notes}</p>
              </div>
              <Badge variant="outline" className="w-fit border-border font-mono text-[11px] text-muted-foreground">
                {cue.loop ? `${cue.durationSec}s • loop` : `${cue.durationSec}s`}
              </Badge>
            </div>
          ))}
        </div>
      </div>

      {/* YouTube Package */}
      <div className="neon-panel flex w-full flex-col gap-5 rounded-2xl p-5">
        <h3 className="flex items-center justify-center gap-2 text-sm font-semibold uppercase tracking-wider text-primary sm:justify-start">
          <Youtube className="size-4 text-neon-magenta" />
          Títulos sugeridos
        </h3>

        <div className="grid gap-3 md:grid-cols-3">
          {project.youtube.titles.map((item, idx) => (
            <div
              key={`${item.angle}-${idx}`}
              className={`flex flex-col justify-between gap-2 rounded-xl border p-4 ${
                item.recommended
                  ? "border-primary/60 bg-primary/10"
                  : "border-border/60 bg-background/50"
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] uppercase text-muted-foreground">
                    {item.angle}
                  </span>
                  {item.recommended && (
                    <Badge className="bg-primary/20 text-[10px] text-primary">Recomendado</Badge>
                  )}
                </div>
                <p className="text-sm font-semibold text-foreground">{item.text}</p>
                {item.why && <p className="text-xs text-muted-foreground">{item.why}</p>}
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => void copyText(`title-${idx}`, item.text, "Título")}
                className="mt-1 h-8 justify-start gap-1.5 px-2 text-xs text-primary"
              >
                {copiedId === `title-${idx}` ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                Copiar título
              </Button>
            </div>
          ))}
        </div>

        <div className="space-y-2 border-t border-border/60 pt-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Descrição pronta
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void copyText("desc", project.youtube.description, "Descrição")}
              className="gap-1.5 border-border bg-background/60"
            >
              {copiedId === "desc" ? <Check className="size-3.5 text-neon-emerald" /> : <Copy className="size-3.5" />}
              Copiar descrição
            </Button>
          </div>
          <pre className="whitespace-pre-wrap rounded-xl border border-border/60 bg-background/60 p-4 font-sans text-xs leading-relaxed text-foreground/90">
            {project.youtube.description}
          </pre>
        </div>

        <div className="grid gap-4 border-t border-border/60 pt-4 md:grid-cols-2">
          <div className="space-y-2">
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Tag className="size-3.5 text-primary" />
              Tags ({project.youtube.tags.length})
            </p>
            <div className="flex flex-wrap gap-1.5">
              {project.youtube.tags.map((tag) => (
                <Badge key={tag} variant="outline" className="border-border bg-background/50 text-xs">
                  {tag}
                </Badge>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div className="rounded-xl border border-border/60 bg-background/50 p-3.5">
              <p className="text-xs font-semibold text-neon-amber">
                Texto da capa: {project.youtube.thumbnailText}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{project.youtube.thumbnailFrameReason}</p>
            </div>
            <div className="rounded-xl border border-border/60 bg-background/50 p-3.5">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                <MessageSquare className="size-3.5" />
                Comentário fixado
              </p>
              <p className="mt-1 text-xs text-foreground/90">{project.youtube.pinnedComment}</p>
            </div>
          </div>
        </div>

        <p className="rounded-xl border border-neon-amber/30 bg-neon-amber/5 px-4 py-3 text-center text-xs text-muted-foreground">
          {project.youtube.disclosureNote}
        </p>
      </div>
        </>
      )}
    </section>
  );
}