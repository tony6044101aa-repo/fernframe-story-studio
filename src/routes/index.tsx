import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  Sparkles,
  FileText,
  Box,
  Film,
  Video,
  Youtube,
  Plug,
  CheckCircle2,
  RotateCcw,
} from "lucide-react";
import { toast } from "sonner";
import {
  TRIVERSE_DEFAULTS,
  buildShotsFromBeats,
  createDefaultProject,
  ensureUniqueIdeaIds,
  mergeIdeaCandidates,
  type AssetSlot,
  type AssetSlotKey,
  type DocumentaryProject,
  type IdeaCandidate,
  type SceneSettings,
  type ShotSpec,
  type SoundCueItem,
  type StudioPhase,
  type TriverseConnectionState,
  type YoutubePackage,
} from "@/lib/documentary-types";
import { estimateBeatsFromScript, parseSrtToBeats } from "@/lib/srt-beats";
import { StageIdea } from "@/components/studio/StageIdea";
import { StageScript } from "@/components/studio/StageScript";
import { StageTriverse } from "@/components/studio/StageTriverse";
import { StageStoryPreview } from "@/components/studio/StageStoryPreview";
import { StoryControls } from "@/components/studio/StoryControls";
import { storyToProject } from "@/lib/story";
import { Button } from "@/components/ui/button";
import { StageExport } from "@/components/studio/StageExport";
import { StageYoutube } from "@/components/studio/StageYoutube";

const STORAGE_KEY = "tonny_studio_project_v2";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Tonny Studio — Rick Clips, Fern e Zelva" },
      {
        name: "description",
        content:
          "Crie histórias animadas em Rick Clips, Fern e Zelva com roteiro, personagens e direção de cena no Tonny Studio.",
      },
      { property: "og:title", content: "Tonny Studio — Rick Clips, Fern e Zelva" },
      {
        property: "og:description",
        content:
          "Seu estúdio de histórias animadas em Rick Clips, Fern e Zelva, da ideia ao vídeo.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: StudioPage,
});

const PHASES: { id: StudioPhase; label: string; icon: typeof Sparkles }[] = [
  { id: 1, label: "Ideia", icon: Sparkles },
  { id: 2, label: "Roteiro", icon: FileText },
  { id: 3, label: "Modelos 3D", icon: Box },
  { id: 4, label: "Cena", icon: Film },
  { id: 5, label: "Exportar", icon: Video },
  { id: 6, label: "YouTube", icon: Youtube },
];

function createInitialConnection(): TriverseConnectionState {
  return {
    mcpUrl: TRIVERSE_DEFAULTS.mcpUrl,
    clientId: TRIVERSE_DEFAULTS.clientId,
    callbackUrl: TRIVERSE_DEFAULTS.callbackUrl,
    scopes: [...TRIVERSE_DEFAULTS.scopes],
    accessToken: "",
    sessionId: "",
    status: "disconnected",
    tools: [],
  };
}

function StudioPage() {
  const [phase, setPhase] = useState<StudioPhase>(1);
  const [project, setProject] = useState<DocumentaryProject>(() => createDefaultProject());
  const [hydrated, setHydrated] = useState(false);
  const [connection, setConnection] = useState<TriverseConnectionState>(createInitialConnection);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioFileName, setAudioFileName] = useState<string | null>(null);
  const [stills, setStills] = useState<{ time: number; shotName: string; dataUrl: string }[]>([]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<DocumentaryProject>;
        if (parsed && parsed.scene && Array.isArray(parsed.shots)) {
          const defaults = createDefaultProject();
          setProject({
            ...defaults,
            ...parsed,
            scene: { ...defaults.scene, ...(parsed.scene as any) },
            assets: {
              vehicle: { ...defaults.assets.vehicle, ...(parsed.assets?.vehicle as any) },
              person: { ...defaults.assets.person, ...(parsed.assets?.person as any) },
              grass: { ...defaults.assets.grass, ...(parsed.assets?.grass as any) },
              trees: { ...defaults.assets.trees, ...(parsed.assets?.trees as any) },
            },
            youtube: { ...defaults.youtube, ...(parsed.youtube as any) },
          } as DocumentaryProject);
        }
      }
    } catch {
      // Ignore malformed stored state
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      const compact: DocumentaryProject = {
        ...project,
        assets: {
          vehicle: { ...project.assets.vehicle, glbDataUrl: "" },
          person: { ...project.assets.person, glbDataUrl: "" },
          grass: { ...project.assets.grass, glbDataUrl: "" },
          trees: { ...project.assets.trees, glbDataUrl: "" },
        },
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // Ignore quota errors
    }
  }, [project, hydrated]);

  function handleSelectIdea(idea: IdeaCandidate) {
    setProject((prev) => ({ ...prev, selectedIdea: idea }));
  }

  function handleUpdateScript(script: string) {
    const est = estimateBeatsFromScript(script, 2.5);
    setProject((prev) => ({
      ...prev,
      voiceoverScript: script,
      beats: prev.srtRaw ? prev.beats : est.beats,
      voDuration: prev.srtRaw ? prev.voDuration : est.totalDuration,
      shots: prev.srtRaw ? prev.shots : buildShotsFromBeats(est.beats, est.totalDuration),
    }));
  }

  function handleApplyGeneratedScript(payload: {
    title?: string;
    voiceover: string;
    titleLine1?: string;
    titleLine2?: string;
    prompts?: { vehicle?: string; person?: string; grass?: string; trees?: string };
  }) {
    const est = estimateBeatsFromScript(payload.voiceover, 2.5);
    setProject((prev) => ({
      ...prev,
      title: payload.title ?? prev.title,
      voiceoverScript: payload.voiceover,
      srtRaw: "",
      beats: est.beats,
      voDuration: est.totalDuration,
      shots: buildShotsFromBeats(est.beats, est.totalDuration),
      scene: {
        ...prev.scene,
        titleLine1: payload.titleLine1 ?? prev.scene.titleLine1,
        titleLine2: payload.titleLine2 ?? prev.scene.titleLine2,
      },
      assets: {
        vehicle: { ...prev.assets.vehicle, prompt: payload.prompts?.vehicle ?? prev.assets.vehicle.prompt },
        person: { ...prev.assets.person, prompt: payload.prompts?.person ?? prev.assets.person.prompt },
        grass: { ...prev.assets.grass, prompt: payload.prompts?.grass ?? prev.assets.grass.prompt },
        trees: { ...prev.assets.trees, prompt: payload.prompts?.trees ?? prev.assets.trees.prompt },
      },
    }));
  }

  function handleApplySrt(rawSrt: string) {
    const parsed = parseSrtToBeats(rawSrt);
    setProject((prev) => ({
      ...prev,
      srtRaw: rawSrt,
      beats: parsed.beats,
      voDuration: parsed.totalDuration,
      shots: buildShotsFromBeats(parsed.beats, parsed.totalDuration),
    }));
  }

  function handleUploadAudio(file: File) {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioUrl(URL.createObjectURL(file));
    setAudioFileName(file.name);
  }

  function handleUpdateAsset(key: AssetSlotKey, patch: Partial<AssetSlot>) {
    setProject((prev) => ({
      ...prev,
      assets: { ...prev.assets, [key]: { ...prev.assets[key], ...patch } },
    }));
  }

  function handleUpdateScene(patch: Partial<SceneSettings>) {
    setProject((prev) => ({ ...prev, scene: { ...prev.scene, ...patch } }));
  }

  function handleUpdateShot(shotId: string, patch: Partial<ShotSpec>) {
    setProject((prev) => ({
      ...prev,
      shots: prev.shots.map((s) => (s.id === shotId ? { ...s, ...patch } : s)),
    }));
  }

  function handleUpdatePackage(cueSheet: SoundCueItem[], youtube: YoutubePackage) {
    setProject((prev) => ({ ...prev, cueSheet, youtube }));
  }

  function handleResetProject() {
    const fresh = createDefaultProject();
    setProject(fresh);
    setStills([]);
    setPhase(1);
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioUrl(null);
    setAudioFileName(null);
    localStorage.removeItem(STORAGE_KEY);
    toast.success("Novo projeto restaurado.");
  }

  return (
    <div className="min-h-screen w-full overflow-x-clip px-4 py-6 sm:px-6 sm:py-8">
      <div className="mx-auto flex w-full max-w-5xl flex-col items-center gap-7">
        {/* Centered Neon Header */}
        <header className="flex w-full flex-col items-center gap-4 text-center">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button
              variant="ghost"
              type="button"
              onClick={() => setPhase(3)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1 text-xs font-medium transition-colors ${
                connection.status === "verified"
                  ? "border-neon-emerald/50 bg-neon-emerald/15 text-neon-emerald"
                  : "border-primary/35 bg-primary/10 text-primary hover:border-primary/70"
              }`}
            >
              {connection.status === "verified" ? (
                <CheckCircle2 className="size-3.5" />
              ) : (
                <Plug className="size-3.5" />
              )}
              {connection.status === "verified" ? "Triverse AI conectada" : "Conectar Triverse AI"}
            </Button>

            <Button
              variant="ghost"
              type="button"
              onClick={handleResetProject}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card/70 px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
            >
              <RotateCcw className="size-3" />
              Reiniciar projeto
            </Button>
          </div>

          <div className="space-y-2">
            <h1 className="neon-glow-title text-4xl font-bold tracking-tight text-foreground sm:text-6xl">
              Tonny <span className="text-primary">Studio</span>
            </h1>
            <p className="mx-auto max-w-xl text-sm text-muted-foreground sm:text-base">
              Histórias animadas em Rick Clips, Fern e Zelva — da ideia ao vídeo final.
            </p>
          </div>

          {/* Centered 6-Step Navigation */}
          <nav
            aria-label="Etapas do estúdio"
            className="neon-panel flex w-full max-w-3xl flex-wrap items-center justify-center gap-1.5 rounded-2xl p-1.5"
          >
            {PHASES.map((step) => {
              const Icon = step.icon;
              const active = phase === step.id;
              return (
                <Button
                  variant="ghost"
                  key={step.id}
                  type="button"
                  onClick={() => setPhase(step.id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium transition-all sm:px-3.5 sm:text-sm ${
                    active
                      ? "neon-btn-primary font-semibold"
                      : "text-muted-foreground hover:bg-secondary/70 hover:text-foreground"
                  }`}
                >
                  <Icon className="size-3.5" />
                  <span>
                    {step.id}. {step.id === 3 && project.style === "zelva" ? "Arte e clipes" : step.label}
                  </span>
                </Button>
              );
            })}
          </nav>
        </header>

        {/* Centered Active Workspace */}
        <main className="w-full pb-10">
          <div className="mb-6"><StoryControls project={project} onChange={patch => setProject(prev => ({ ...prev, ...patch }))} onImport={story => { setProject(storyToProject(story)); setStills([]); setPhase(4); }} /></div>
          {phase === 1 && (
            <StageIdea
              ideas={project.ideaCandidates}
              selectedIdea={project.selectedIdea}
              onIdeasGenerated={(ideas) =>
                setProject((prev) => ({ ...prev, ideaCandidates: ensureUniqueIdeaIds(ideas) }))
              }
              onIdeasAppended={(ideas) =>
                setProject((prev) => ({
                  ...prev,
                  ideaCandidates: mergeIdeaCandidates(prev.ideaCandidates, ideas),
                }))
              }
              onSelectIdea={handleSelectIdea}
              onNext={() => setPhase(2)}
            />
          )}

          {phase === 2 && (
            <StageScript
              project={project}
              audioFileName={audioFileName}
              onUpdateScript={handleUpdateScript}
              onApplyGeneratedScript={handleApplyGeneratedScript}
              onApplySrt={handleApplySrt}
              onUploadAudio={handleUploadAudio}
              onNext={() => setPhase(3)}
            />
          )}

          {phase === 3 && (
            <StageTriverse
              assets={project.assets}
              connection={connection}
              onUpdateConnection={(patch) => setConnection((prev) => ({ ...prev, ...patch }))}
              onUpdateAsset={handleUpdateAsset}
              onNext={() => setPhase(4)}
            />
          )}

          {phase === 4 && (
            <StageStoryPreview
              project={project}
              onStoryChange={story => setProject(storyToProject(story))}
              onCapturedStill={(still) => setStills((prev) => [still, ...prev])}
              onNext={() => setPhase(5)}
            />
          )}

          {phase === 5 && (
            <StageExport
              project={project}
              audioUrl={audioUrl}
              stills={stills}
              onAddStills={(batch) => setStills(batch)}
              onNext={() => setPhase(6)}
            />
          )}

          {phase === 6 && (
            <StageYoutube project={project} onUpdatePackage={handleUpdatePackage} />
          )}
        </main>
      </div>
    </div>
  );
}