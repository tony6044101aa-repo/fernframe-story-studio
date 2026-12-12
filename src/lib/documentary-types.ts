import type { SentenceBeat } from "./srt-beats";
import { estimateBeatsFromScript } from "./srt-beats";
import type { StoryDocument, StoryLanguage, StoryStyle } from "./story";

export type StudioPhase = 1 | 2 | 3 | 4 | 5 | 6;

export interface IdeaCandidate {
  id: string;
  yearAndTime: string;
  place: string;
  character: string;
  heroObject: string;
  hook: string;
  periodNote: string;
  isRecommended?: boolean;
  reason?: string;
}

export function normalizeIdeaText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function ideaFingerprint(idea: IdeaCandidate): string {
  return `${normalizeIdeaText(idea.hook)}|${normalizeIdeaText(idea.place)}`;
}

export function ensureUniqueIdeaIds(ideas: IdeaCandidate[]): IdeaCandidate[] {
  const used = new Set<string>();
  return ideas.map((idea, idx) => {
    let id = idea.id?.trim() || `idea-${idx + 1}`;
    if (used.has(id)) {
      let n = 2;
      while (used.has(`${id}-${n}`)) n += 1;
      id = `${id}-${n}`;
    }
    used.add(id);
    return { ...idea, id };
  });
}

export function mergeIdeaCandidates(
  existing: IdeaCandidate[],
  incoming: IdeaCandidate[],
  maxTotal = 12,
): IdeaCandidate[] {
  const seen = new Set(existing.map(ideaFingerprint));
  const merged = [...existing];
  for (const candidate of incoming) {
    if (!candidate.hook?.trim()) continue;
    const key = ideaFingerprint(candidate);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(candidate);
    if (merged.length >= maxTotal) break;
  }
  return ensureUniqueIdeaIds(merged);
}

export type AssetSlotKey = "vehicle" | "person" | "grass" | "trees";

export interface AssetSlot {
  key: AssetSlotKey;
  label: string;
  roleDescription: string;
  prompt: string;
  source: "procedural" | "upload" | "triverse";
  fileName: string;
  glbDataUrl?: string;
  triverseTaskId?: string;
  fitMode: "length" | "height";
  fitValue: number;
  yaw: number;
  matte: boolean;
}

export type ShotPreset =
  | "establish"
  | "vehicle"
  | "person"
  | "detail"
  | "closeup"
  | "over_shoulder"
  | "reveal";

export interface ShotSpec {
  id: string;
  name: string;
  preset: ShotPreset;
  t0: number;
  t1: number;
  focal: number;
  exposure: number;
  useDof: boolean;
  dofAperture: number;
  shiftX: number;
  shiftY: number;
  caption: string;
}

export type SceneEnvironment =
  | "night_road"
  | "night_forest"
  | "night_city"
  | "night_desert"
  | "dusk_road"
  | "foggy_forest";

export interface SceneEnvironmentPreset {
  key: SceneEnvironment;
  label: string;
  description: string;
  settings: Partial<SceneSettings>;
}

export interface SceneSettings {
  themeText?: string;
  referenceVideoName?: string;
  environment: SceneEnvironment;
  fogHex: string;
  fogDensity: number;
  vignette: number;
  grain: number;
  bloomStrength: number;
  headlightFlicker: boolean;
  distantRevealLights: boolean;
  seed: number;
  titleLine1: string;
  titleLine2: string;
  titleHideAfter: number;
  blackTailSec: number;
  zenithHex: string;
  ambientIntensity: number;
  moonIntensity: number;
  moonColorHex: string;
  roadVisible: boolean;
  headlightsVisible: boolean;
  smokeVisible: boolean;
  vegetationColorHex: string;
  vegetationDensity: number;
  exposureBias: number;
  skyVisible: boolean;
  vegetationVisible: boolean;
  vehicleVisible: boolean;
  personVisible: boolean;
}

export interface SoundCueItem {
  time: string;
  sound: string;
  notes: string;
  sfxPrompt: string;
  durationSec: number;
  loop: boolean;
}

export interface YoutubePackage {
  titles: { angle: string; text: string; recommended?: boolean; why?: string }[];
  description: string;
  tags: string[];
  thumbnailText: string;
  thumbnailFrameReason: string;
  pinnedComment: string;
  disclosureNote: string;
}

export interface TriverseToolInfo {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export interface TriverseConnectionState {
  mcpUrl: string;
  clientId: string;
  callbackUrl: string;
  scopes: string[];
  accessToken: string;
  sessionId: string;
  status: "disconnected" | "verified" | "error";
  lastVerifiedAt?: string;
  tools: TriverseToolInfo[];
  lastTasksResult?: string;
  lastError?: string;
}

export interface DocumentaryProject {
  style: StoryStyle;
  language: StoryLanguage;
  storySource?: StoryDocument;
  title: string;
  selectedIdea: IdeaCandidate | null;
  ideaCandidates: IdeaCandidate[];
  voiceoverScript: string;
  srtRaw: string;
  beats: SentenceBeat[];
  voDuration: number;
  assets: Record<AssetSlotKey, AssetSlot>;
  shots: ShotSpec[];
  scene: SceneSettings;
  cueSheet: SoundCueItem[];
  youtube: YoutubePackage;
}

export const TRIVERSE_DEFAULTS = {
  mcpUrl: "https://mcp.triverse.ai/mcp",
  authEndpoint: "https://api.triverse.ai/oauth/authorize",
  tokenEndpoint: "https://api.triverse.ai/oauth/token",
  clientId: "codex-prod-mcp",
  callbackUrl: "http://127.0.0.1/callback/pR_7FDi6yZM5",
  scopes: ["tasks:read", "assets:read", "assets:export", "inputs:write", "generations:create"],
} as const;

export function buildCodexConfigToml(): string {
  return `[mcp_servers.triverse]
url = "${TRIVERSE_DEFAULTS.mcpUrl}"

[mcp_servers.triverse.oauth]
client_id = "${TRIVERSE_DEFAULTS.clientId}"
callback_url = "${TRIVERSE_DEFAULTS.callbackUrl}"
scopes = [${TRIVERSE_DEFAULTS.scopes.map((s) => `"${s}"`).join(", ")}]`;
}

export function buildShotsFromBeats(beats: SentenceBeat[], voDuration: number): ShotSpec[] {
  const templates: {
    name: string;
    preset: ShotPreset;
    focal: number;
    exposure: number;
    useDof: boolean;
    shiftX: number;
    shiftY: number;
  }[] = [
    { name: "establish", preset: "establish", focal: 24, exposure: 1.15, useDof: false, shiftX: 0.3, shiftY: -0.28 },
    { name: "vehicle", preset: "vehicle", focal: 32, exposure: 1.12, useDof: false, shiftX: 0.3, shiftY: -0.1 },
    { name: "person", preset: "person", focal: 50, exposure: 1.16, useDof: false, shiftX: -0.3, shiftY: 0.2 },
    { name: "closeup", preset: "closeup", focal: 85, exposure: 1.18, useDof: true, shiftX: -0.32, shiftY: 0.26 },
    { name: "over_shoulder", preset: "over_shoulder", focal: 50, exposure: 1.12, useDof: false, shiftX: -0.26, shiftY: 0.14 },
    { name: "reveal", preset: "reveal", focal: 35, exposure: 1.15, useDof: false, shiftX: 0.24, shiftY: -0.14 },
  ];

  const total = Math.max(16, voDuration || 24);
  if (beats.length === 0) {
    const seg = total / templates.length;
    return templates.map((tpl, idx) => ({
      id: `shot-${idx + 1}`,
      name: tpl.name,
      preset: tpl.preset,
      t0: Number((idx * seg).toFixed(2)),
      t1: Number(((idx + 1) * seg).toFixed(2)),
      focal: tpl.focal,
      exposure: tpl.exposure,
      useDof: tpl.useDof,
      dofAperture: 2.0,
      shiftX: tpl.shiftX,
      shiftY: tpl.shiftY,
      caption: "",
    }));
  }

  const targetCount = Math.min(templates.length, Math.max(4, beats.length));
  const shots: ShotSpec[] = [];
  for (let i = 0; i < targetCount; i++) {
    const bStartIdx = Math.floor((i * beats.length) / targetCount);
    const bEndIdx = Math.max(bStartIdx, Math.floor(((i + 1) * beats.length) / targetCount) - 1);
    const firstBeat = beats[bStartIdx];
    const lastBeat = beats[bEndIdx];
    const tpl = templates[i % templates.length];
    if (!tpl) continue;
    const t0 = i === 0 ? 0 : (shots[i - 1]?.t1 ?? firstBeat?.start ?? 0);
    const t1 =
      i === targetCount - 1
        ? Number(total.toFixed(2))
        : Number((lastBeat?.end ?? ((i + 1) * total) / targetCount).toFixed(2));
    const caption = beats
      .slice(bStartIdx, bEndIdx + 1)
      .map((b) => b.text)
      .join(" ");
    shots.push({
      id: `shot-${i + 1}`,
      name: tpl.name,
      preset: tpl.preset,
      t0,
      t1: Math.max(t0 + 1.5, t1),
      focal: tpl.focal,
      exposure: tpl.exposure,
      useDof: tpl.useDof,
      dofAperture: 2.0,
      shiftX: tpl.shiftX,
      shiftY: tpl.shiftY,
      caption,
    });
  }
  return shots;
}

export function createDefaultProject(): DocumentaryProject {
  return {
    style: "rick-clips",
    language: "pt-BR",
    title: "",
    selectedIdea: null,
    ideaCandidates: [],
    voiceoverScript: "",
    srtRaw: "",
    beats: [],
    voDuration: 0,
    assets: {
      vehicle: {
        key: "vehicle",
        label: "Objeto principal (Prop)",
        roleDescription: "Objeto/veículo principal da cena. Descreva por prompt o que você quer.",
        prompt: "",
        source: "procedural",
        fileName: "Modelo base",
        fitMode: "length",
        fitValue: 4.3,
        yaw: 0,
        matte: false,
      },
      person: {
        key: "person",
        label: "Personagem",
        roleDescription: "Personagem da cena. Descreva por prompt aparência, roupa e época.",
        prompt: "",
        source: "procedural",
        fileName: "Modelo base",
        fitMode: "height",
        fitValue: 1.8,
        yaw: 0.1,
        matte: true,
      },
      grass: {
        key: "grass",
        label: "Vegetação / Detalhes",
        roleDescription: "Vegetação ou detalhes do ambiente. Descreva por prompt.",
        prompt: "",
        source: "procedural",
        fileName: "Modelo base",
        fitMode: "height",
        fitValue: 0.85,
        yaw: 0,
        matte: true,
      },
      trees: {
        key: "trees",
        label: "Cenário de fundo",
        roleDescription: "Elementos de fundo (árvores, prédios, rochas etc.). Descreva por prompt.",
        prompt: "",
        source: "procedural",
        fileName: "Modelo base",
        fitMode: "height",
        fitValue: 14,
        yaw: 0,
        matte: true,
      },
    },
    shots: buildShotsFromBeats([], 24),
    scene: {
      environment: "night_road",
      fogHex: "#172231",
      fogDensity: 0.02,
      vignette: 0.38,
      grain: 0.045,
      bloomStrength: 0.55,
      headlightFlicker: false,
      distantRevealLights: true,
      seed: 7,
      titleLine1: "",
      titleLine2: "",
      titleHideAfter: 4.9,
      blackTailSec: 1.5,
      zenithHex: "#03060d",
      ambientIntensity: 0.72,
      moonIntensity: 1.18,
      moonColorHex: "#a9bfff",
      roadVisible: true,
      headlightsVisible: true,
      smokeVisible: true,
      vegetationColorHex: "#141d18",
      vegetationDensity: 1,
      exposureBias: 1,
      skyVisible: true,
      vegetationVisible: true,
      vehicleVisible: true,
      personVisible: true,
    },
    cueSheet: [],
    youtube: {
      titles: [],
      description: "",
      tags: [],
      thumbnailText: "",
      thumbnailFrameReason: "",
      pinnedComment: "",
      disclosureNote: "",
    },
  };
}

export const SCENE_ENVIRONMENT_PRESETS: SceneEnvironmentPreset[] = [
  {
    key: "night_road",
    label: "Estrada noturna",
    description: "Clássico documental: estrada escura, lua e faróis.",
    settings: {
      environment: "night_road",
      fogHex: "#172231", zenithHex: "#03060d", fogDensity: 0.02,
      moonIntensity: 1.18, moonColorHex: "#a9bfff", ambientIntensity: 0.72,
      vignette: 0.38, grain: 0.045, bloomStrength: 0.55,
      roadVisible: true, headlightsVisible: true, smokeVisible: true, distantRevealLights: true,
      vegetationColorHex: "#141d18", vegetationDensity: 1, exposureBias: 1,
    },
  },
  {
    key: "night_forest",
    label: "Floresta noturna",
    description: "Mata fechada ao luar, clima de mistério.",
    settings: {
      environment: "night_forest",
      fogHex: "#0f1a16", zenithHex: "#020805", fogDensity: 0.03,
      moonIntensity: 0.95, moonColorHex: "#9fd6b8", ambientIntensity: 0.55,
      vignette: 0.46, grain: 0.055, bloomStrength: 0.4,
      roadVisible: false, headlightsVisible: false, smokeVisible: false, distantRevealLights: false,
      vegetationColorHex: "#0f2318", vegetationDensity: 1.35, exposureBias: 0.95,
    },
  },
  {
    key: "night_city",
    label: "Urbano noturno",
    description: "Tom urbano frio com contraste e brilho.",
    settings: {
      environment: "night_city",
      fogHex: "#141b24", zenithHex: "#050810", fogDensity: 0.016,
      moonIntensity: 0.7, moonColorHex: "#c8d6ff", ambientIntensity: 0.9,
      vignette: 0.32, grain: 0.035, bloomStrength: 0.7,
      roadVisible: true, headlightsVisible: true, smokeVisible: false, distantRevealLights: true,
      vegetationColorHex: "#1a2220", vegetationDensity: 0.45, exposureBias: 1.05,
    },
  },
  {
    key: "night_desert",
    label: "Deserto ao luar",
    description: "Aberto, seco e silencioso sob a lua.",
    settings: {
      environment: "night_desert",
      fogHex: "#1b1a1a", zenithHex: "#070708", fogDensity: 0.012,
      moonIntensity: 1.35, moonColorHex: "#d7d2c6", ambientIntensity: 0.62,
      vignette: 0.34, grain: 0.05, bloomStrength: 0.35,
      roadVisible: false, headlightsVisible: false, smokeVisible: false, distantRevealLights: false,
      vegetationColorHex: "#3a3426", vegetationDensity: 0.2, exposureBias: 1.05,
    },
  },
  {
    key: "dusk_road",
    label: "Estrada ao entardecer",
    description: "Luz quente de fim de tarde, clima de viagem.",
    settings: {
      environment: "dusk_road",
      fogHex: "#5a3a2a", zenithHex: "#1a2238", fogDensity: 0.014,
      moonIntensity: 0.45, moonColorHex: "#ffcf9a", ambientIntensity: 1.0,
      vignette: 0.28, grain: 0.03, bloomStrength: 0.45,
      roadVisible: true, headlightsVisible: true, smokeVisible: true, distantRevealLights: false,
      vegetationColorHex: "#2a2a1a", vegetationDensity: 0.9, exposureBias: 1.1,
    },
  },
  {
    key: "foggy_forest",
    label: "Mata com neblina",
    description: "Neblina densa, silhuetas e tensão.",
    settings: {
      environment: "foggy_forest",
      fogHex: "#2a3440", zenithHex: "#0a1018", fogDensity: 0.04,
      moonIntensity: 0.75, moonColorHex: "#b7c7d8", ambientIntensity: 0.65,
      vignette: 0.42, grain: 0.06, bloomStrength: 0.3,
      roadVisible: false, headlightsVisible: false, smokeVisible: false, distantRevealLights: false,
      vegetationColorHex: "#18221d", vegetationDensity: 1.5, exposureBias: 0.92,
    },
  },
];

export function applyEnvironmentPreset(scene: SceneSettings, presetKey: SceneEnvironment): SceneSettings {
  const preset = SCENE_ENVIRONMENT_PRESETS.find((p) => p.key === presetKey);
  if (!preset) return { ...scene, environment: presetKey };
  return { ...scene, ...preset.settings, environment: presetKey };
}

export function exportSkillSceneJs(project: DocumentaryProject): string {
  const endSec = Number(((project.shots[project.shots.length - 1]?.t1 ?? 20) + project.scene.blackTailSec).toFixed(2));
  const fogInt = `0x${project.scene.fogHex.replace("#", "")}`;
  return `// Gerado pelo Tonny Studio
const CFG = {
  RW: 1920, RH: 804, OW: 1920, OH: 1080,
  seed: ${project.scene.seed},
  fog: ${fogInt}, fogDensity: ${project.scene.fogDensity},
  moonDir: [0.80, 0.27, -0.54],
  road: {half: 3.8, x0: -320, x1: 760, y: 0.02},
  vignette: ${project.scene.vignette}, grain: ${project.scene.grain},
};

const CAST = {
  vehicle: {file: '/opt/car.glb', pos: [0, 3.35], yaw: ${project.assets.vehicle.yaw}, fit: {length: ${project.assets.vehicle.fitValue}}},
  person:  {file: '/opt/man.glb', pos: [1.30, 4.98], yaw: ${project.assets.person.yaw}, fit: {height: ${project.assets.person.fitValue}}, matte: ${project.assets.person.matte}},
};

const END = ${endSec};
const SHOTS = ${JSON.stringify(
    project.shots.map((s) => ({
      name: s.name,
      preset: s.preset,
      t0: s.t0,
      t1: s.t1,
      focal: s.focal,
      exposure: s.exposure,
      shift: [s.shiftX, s.shiftY],
      dof: s.useDof ? { N: s.dofAperture } : null,
    })),
    null,
    2,
  )};

const TITLE = {
  line1: ${JSON.stringify(project.scene.titleLine1)},
  line2: ${JSON.stringify(project.scene.titleLine2)},
  hideAfter: ${project.scene.titleHideAfter},
};
`;
}

export function exportGenerateSfxPy(cues: SoundCueItem[]): string {
  const items = cues.map((c, idx) => ({
    name: `${String(idx + 1).padStart(2, "0")}_${c.sound
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .slice(0, 28)}`,
    text: c.sfxPrompt,
    duration: c.durationSec,
    loop: c.loop,
  }));
  return `"""Gerado a partir da skill 3d-documentary/scripts/generate_sfx.py"""
import json, os, sys, urllib.request

API_KEY = os.environ.get("ELEVENLABS_API_KEY") or "PASTE_YOUR_ELEVENLABS_API_KEY_HERE"
MODEL_ID = "eleven_text_to_sound_v2"
SFX = ${JSON.stringify(items, null, 2).replace(/true/g, "True").replace(/false/g, "False")}
URL = "https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128"

if API_KEY.startswith("PASTE_"):
    print("Defina ELEVENLABS_API_KEY antes de executar.")
    sys.exit(1)

os.makedirs("sfx", exist_ok=True)
for item in SFX:
    out = os.path.join("sfx", item["name"] + ".mp3")
    if os.path.exists(out):
        continue
    req = urllib.request.Request(
        URL,
        data=json.dumps({"text": item["text"], "duration_seconds": item["duration"], "prompt_influence": 0.5, "loop": item["loop"], "model_id": MODEL_ID}).encode(),
        headers={"xi-api-key": API_KEY, "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=180) as r:
        open(out, "wb").write(r.read())
    print("saved", out)
`;
}