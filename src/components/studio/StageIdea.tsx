import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  Sparkles,
  CheckCircle2,
  Clock,
  MapPin,
  User,
  Box,
  ArrowRight,
  Loader2,
  Layers,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import type { IdeaCandidate } from "@/lib/documentary-types";
import { mergeIdeaCandidates } from "@/lib/documentary-types";
import { generateFernIdeas } from "@/lib/skill-ai.functions";

interface StageIdeaProps {
  ideas: IdeaCandidate[];
  selectedIdea: IdeaCandidate | null;
  onIdeasGenerated: (ideas: IdeaCandidate[]) => void;
  onIdeasAppended: (ideas: IdeaCandidate[]) => void;
  onSelectIdea: (idea: IdeaCandidate) => void;
  onNext: () => void;
}

type GenerateMode = "replace" | "more";

const IDEAS_PER_BATCH = 4;

export function StageIdea({
  ideas,
  selectedIdea,
  onIdeasGenerated,
  onIdeasAppended,
  onSelectIdea,
  onNext,
}: StageIdeaProps) {
  const [topic, setTopic] = useState("");
  const [busyMode, setBusyMode] = useState<GenerateMode | null>(null);
  const generateIdeasFn = useServerFn(generateFernIdeas);

  async function handleGenerate(mode: GenerateMode) {
    if (!topic.trim()) { toast.error("Escreva um tema para gerar ideias."); return; }
    setBusyMode(mode);
    try {
      const avoid =
        mode === "more"
          ? ideas
              .slice(-12)
              .map((idea) =>
                `${idea.place} | ${idea.character} | ${idea.heroObject} | ${idea.hook}`.slice(0, 250),
              )
          : [];

      const result = await generateIdeasFn({
        data: { topic: topic.trim(), count: IDEAS_PER_BATCH, avoid },
      });

      if (result.ideas.length === 0) {
        toast.error("Não foi possível criar ideias agora. Tente novamente.");
        return;
      }

      if (mode === "replace") {
        onIdeasGenerated(result.ideas);
        const rec = result.ideas.find((item) => item.isRecommended) ?? result.ideas[0];
        if (rec) onSelectIdea(rec);
        toast.success("Nova leva de aberturas pronta.");
        return;
      }

      const merged = mergeIdeaCandidates(ideas, result.ideas);
      if (merged.length === ideas.length) {
        toast.info("Nenhuma abertura nova dessa vez. Troque o tema e tente de novo.");
        return;
      }

      onIdeasAppended(result.ideas);
      toast.success(`${merged.length - ideas.length} aberturas novas no catálogo.`);
    } catch {
      toast.error("Erro ao criar ideias. Tente novamente em instantes.");
    } finally {
      setBusyMode(null);
    }
  }

  const loading = busyMode !== null;

  return (
    <section className="mx-auto flex w-full max-w-4xl flex-col items-center gap-6">
      <div className="text-center">
        <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          Escolha a história de abertura
        </h2>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Um lugar marcante, um horário exato, um objeto fora do comum e um gancho de 30 segundos.
        </p>
      </div>

      <div className="neon-panel flex w-full flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center sm:p-5">
        <Input
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder="Digite o tema da sua história…"
          className="h-11 flex-1 border-border bg-background/70 text-center sm:text-left"
          onKeyDown={(e) => {
            if (e.key === "Enter") void handleGenerate(ideas.length > 0 ? "more" : "replace");
          }}
        />
        <Button
          onClick={() => void handleGenerate(ideas.length > 0 ? "more" : "replace")}
          disabled={loading}
          className="neon-btn-primary h-11 shrink-0 gap-2 rounded-xl px-5 font-semibold"
        >
          {loading ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
          {loading
            ? "Criando ideias..."
            : ideas.length > 0
              ? "Gerar novas ideias"
              : `Gerar ${IDEAS_PER_BATCH} ideias`}
        </Button>
      </div>

      {ideas.length > 0 && (
        <div className="flex w-full flex-wrap items-center justify-center gap-2">
          <Button
            variant="outline"
            onClick={() => void handleGenerate("more")}
            disabled={loading}
            className="h-10 shrink-0 gap-2 rounded-xl border-primary/35 bg-primary/5 px-4 text-sm font-medium text-primary hover:border-primary/70 hover:bg-primary/10"
          >
            {busyMode === "more" ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Layers className="size-4" />
            )}
            Somar novas ao catálogo
          </Button>
          <Button
            variant="ghost"
            onClick={() => void handleGenerate("replace")}
            disabled={loading}
            className="h-10 shrink-0 gap-2 rounded-xl px-4 text-sm text-muted-foreground hover:text-foreground"
          >
            {busyMode === "replace" ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <RefreshCw className="size-4" />
            )}
            Trocar todas
          </Button>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card/70 px-3 py-1 text-xs text-muted-foreground">
            <CheckCircle2 className="size-3.5 text-primary/80" />
            {ideas.length} ideias no catálogo
          </span>
        </div>
      )}

      {ideas.length === 0 ? (
        <div className="neon-panel flex w-full flex-col items-center gap-2 rounded-2xl px-6 py-10 text-center">
          <Sparkles className="size-7 text-primary/80" />
          <p className="text-sm font-medium text-foreground">Nenhuma ideia criada ainda</p>
          <p className="max-w-md text-xs text-muted-foreground">
            Escreva um tema acima e clique em Gerar {IDEAS_PER_BATCH} ideias, ou avance para escrever seu próprio
            roteiro do zero.
          </p>
        </div>
      ) : (
        <div className="grid w-full gap-4 md:grid-cols-2">
          {ideas.map((idea) => {
            const isSelected = idea.id === selectedIdea?.id;
            return (
              <button
                key={idea.id}
                type="button"
                onClick={() => onSelectIdea(idea)}
                className={`neon-panel flex flex-col gap-3 rounded-2xl p-5 text-left transition-all ${
                  isSelected ? "neon-panel-active ring-1 ring-primary/50" : "hover:border-primary/45"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-mono text-xs font-medium text-primary">
                    <Clock className="size-3.5" />
                    {idea.yearAndTime}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {idea.isRecommended && (
                      <Badge variant="outline" className="border-neon-amber/50 bg-neon-amber/10 text-neon-amber">
                        Destaque
                      </Badge>
                    )}
                    {isSelected && (
                      <Badge className="bg-primary/20 text-primary">
                        <CheckCircle2 className="mr-1 size-3" />
                        Selecionada
                      </Badge>
                    )}
                  </div>
                </div>

                <p className="text-base font-semibold leading-snug text-foreground">{idea.hook}</p>

                <div className="space-y-1.5 text-xs text-muted-foreground">
                  <p className="flex items-center gap-2">
                    <MapPin className="size-3.5 shrink-0 text-primary/80" />
                    <span>{idea.place}</span>
                  </p>
                  <p className="flex items-center gap-2">
                    <User className="size-3.5 shrink-0 text-primary/80" />
                    <span>{idea.character}</span>
                  </p>
                  <p className="flex items-center gap-2">
                    <Box className="size-3.5 shrink-0 text-neon-amber" />
                    <span>{idea.heroObject}</span>
                  </p>
                </div>

                <p className="border-t border-border/60 pt-2.5 text-xs text-muted-foreground/90">
                  {idea.periodNote}
                </p>
              </button>
            );
          })}
        </div>
      )}

      <Button onClick={onNext} className="neon-btn-primary h-11 gap-2 rounded-xl px-7 font-semibold">
        Continuar para Roteiro e Voz
        <ArrowRight className="size-4" />
      </Button>
    </section>
  );
}
