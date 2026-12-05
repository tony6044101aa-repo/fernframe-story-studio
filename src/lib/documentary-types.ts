import type { SentenceBeat } from "./srt-beats";
import { estimateBeatsFromScript } from "./srt-beats";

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

export interface SceneSettings {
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
  title: string;
  selectedIdea: IdeaCandidate;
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
    const tpl = templates[i % templates.length]!;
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

const DEFAULT_SCRIPT =
  "3 de março de 1968. Três e quarenta e dois da manhã. Uma estrada vazia na Rota 9. Um sedã azul permanece ligado no acostamento, faróis rasgando a neblina. Ao lado da porta, Arthur segura um bilhete dobrado sob o limpador. A letra inclinada é inconfundível. Pertence ao irmão dele, desaparecido há quatro anos. Então, no horizonte escuro, dois faróis se acendem na distância.";

export function createDefaultProject(): DocumentaryProject {
  const est = estimateBeatsFromScript(DEFAULT_SCRIPT, 2.5);
  const defaultIdea: IdeaCandidate = {
    id: "idea-route-9",
    yearAndTime: "3 de março de 1968, 03:42",
    place: "Rota 9, estrada rural deserta",
    character: "Arthur, motorista parado no acostamento",
    heroObject: "Sedã 1968 ligado com bilhete no para-brisa",
    hook: "A caligrafia no bilhete pertence ao irmão desaparecido há quatro anos — e faróis surgem no horizonte.",
    periodNote: "Aprovado para 1968: papel manuscrito e faróis halógenos, sem celulares ou telas.",
    isRecommended: true,
    reason: "Abertura clássica estilo Fern: exterior noturno com neblina, 1 carro, 1 pessoa e revelação por luz.",
  };

  return {
    title: "Rota 9 — 03:42",
    selectedIdea: defaultIdea,
    ideaCandidates: [
      defaultIdea,
      {
        id: "idea-lighthouse",
        yearAndTime: "14 de novembro de 1962, 02:15",
        place: "Estrada costeira de um farol desativado",
        character: "Jonas, vigia junto à caminhonete",
        heroObject: "Caminhonete antiga e lanterna de sinalização",
        hook: "Um sinal em código Morse pisca da direção de um cargueiro que afundou dez anos antes.",
        periodNote: "Aprovado para 1962: caminhonete de época e sinal luminoso analógico.",
      },
      {
        id: "idea-payphone",
        yearAndTime: "9 de outubro de 1988, 04:50",
        place: "Posto de gasolina fechado na rodovia",
        character: "Clara, atendente do turno da madrugada",
        heroObject: "Cabine de orelhão sob luminária de sódio",
        hook: "O telefone toca na mesma data todos os anos — a voz na linha sabe exatamente o que está no porta-malas.",
        periodNote: "Aprovado para 1988: orelhão metálico e iluminação de sódio.",
      },
    ],
    voiceoverScript: DEFAULT_SCRIPT,
    srtRaw: "",
    beats: est.beats,
    voDuration: est.totalDuration,
    assets: {
      vehicle: {
        key: "vehicle",
        label: "Veículo / Prop Herói",
        roleDescription: "Carro ou objeto principal da cena com faróis iluminados.",
        prompt:
          "A 1968 dark blue sedan, realistic, parked, side and front lights modelled, closed doors, clean body, textured paint. No driver, no plates, no text.",
        source: "procedural",
        fileName: "Sedã 1968 padrão",
        fitMode: "length",
        fitValue: 4.3,
        yaw: 0,
        matte: false,
      },
      person: {
        key: "person",
        label: "Personagem",
        roleDescription: "Figura parada com roupas fiéis à época da história.",
        prompt:
          "A man in 1968 clothes, dark wool coat, standing relaxed with arms at his sides, realistic proportions, textured fabric, neutral face. Full body.",
        source: "procedural",
        fileName: "Personagem padrão",
        fitMode: "height",
        fitValue: 1.8,
        yaw: 0.1,
        matte: true,
      },
      grass: {
        key: "grass",
        label: "Grama / Vegetação",
        roleDescription: "Vegetação selvagem distribuída ao longo do acostamento.",
        prompt: "A single clump of tall wild roadside grass, natural colours, realistic blades.",
        source: "procedural",
        fileName: "Vegetação padrão",
        fitMode: "height",
        fitValue: 0.85,
        yaw: 0,
        matte: true,
      },
      trees: {
        key: "trees",
        label: "Árvores de Fundo",
        roleDescription: "Árvores nas margens da estrada preservando a vista da lua.",
        prompt: "A group of three tall leafy pine trees, realistic, with textured bark and foliage.",
        source: "procedural",
        fileName: "Árvores noturnas padrão",
        fitMode: "height",
        fitValue: 14,
        yaw: 0,
        matte: true,
      },
    },
    shots: buildShotsFromBeats(est.beats, est.totalDuration),
    scene: {
      fogHex: "#172231",
      fogDensity: 0.02,
      vignette: 0.38,
      grain: 0.045,
      bloomStrength: 0.55,
      headlightFlicker: false,
      distantRevealLights: true,
      seed: 7,
      titleLine1: "ROTA 9 — 3 MARÇO 1968",
      titleLine2: "03:42 DA MANHÃ",
      titleHideAfter: 4.9,
      blackTailSec: 1.5,
    },
    cueSheet: [
      {
        time: "0:00",
        sound: "Ambiência noturna + pad grave de suspense",
        notes: "Entra em fade-in junto com a abertura e as legendas datilografadas.",
        sfxPrompt: "Quiet rural night ambience, crickets and light wind through grass, low dark suspense drone",
        durationSec: 30,
        loop: true,
      },
      {
        time: "0:05",
        sound: "Motor em marcha lenta",
        notes: "Som contínuo de sedã antigo ligado no acostamento até o corte final.",
        sfxPrompt: "Old 1968 sedan engine idling steadily on an empty country road at night, low rumble",
        durationSec: 25,
        loop: true,
      },
      {
        time: "0:13",
        sound: "Papel vibrando no vento",
        notes: "Sutil sob a narração no plano do bilhete.",
        sfxPrompt: "Small folded paper note rustling softly under a windshield wiper in night breeze",
        durationSec: 4,
        loop: false,
      },
      {
        time: "0:20",
        sound: "Carro distante se aproximando",
        notes: "Começa quase inaudível quando os faróis surgem no horizonte.",
        sfxPrompt: "Single distant car approaching on empty night asphalt, faint engine hum rising slowly",
        durationSec: 8,
        loop: false,
      },
      {
        time: "Final",
        sound: "Impacto sub-grave no corte para preto",
        notes: "Corta o motor na última palavra; o boom entra no blackout e ressoa.",
        sfxPrompt: "Deep cinematic thriller impact boom, heavy sub-bass hit with dark reverb tail to silence",
        durationSec: 5,
        loop: false,
      },
    ],
    youtube: {
      titles: [
        {
          angle: "Curiosidade",
          text: "A Estrada às 3:42 da Manhã",
          recommended: true,
          why: "Cria mistério imediato sem entregar a revelação, padrão de alto CTR estilo Fern.",
        },
        {
          angle: "Busca",
          text: "Curta 3D Cinematográfico: Mistério na Rota 9",
        },
        {
          angle: "História",
          text: "Março de 1968: O Bilhete no Para-brisa",
        },
      ],
      description:
        "3 de março de 1968, 03:42 da manhã. Na Rota 9 deserta, um bilhete preso ao para-brisa carrega a caligrafia de alguém que não poderia tê-lo escrito.\n\nCurta documental 3D em formato cinema com direção noturna, narração e trilha de suspense.\n\nCréditos:\n- Modelos 3D: [Inserir créditos]\n- Trilha & Efeitos: [Inserir fonte]\n\n#Documentario3D #EstiloFern #CurtaCinematografico",
      tags: [
        "documentario 3d",
        "estilo fern",
        "animacao 3d cinematografica",
        "misterio noturno",
        "curta 3d",
        "cinema widescreen",
        "historia de suspense",
        "suspense investigativo",
        "storytelling 3d",
      ],
      thumbnailText: "03:42 AM",
      thumbnailFrameReason:
        "Use o close-up no personagem com fundo desfocado ou os faróis surgindo na neblina para máximo contraste.",
      pinnedComment: "Quem você acha que está dentro do carro que acendeu os faróis na Rota 9?",
      disclosureNote:
        "Lembrete YouTube: se a voz ou os modelos 3D forem gerados por IA, marque a opção de conteúdo sintético/alterado no formulário de envio.",
    },
  };
}

export function exportSkillSceneJs(project: DocumentaryProject): string {
  const endSec = Number(((project.shots[project.shots.length - 1]?.t1 ?? 20) + project.scene.blackTailSec).toFixed(2));
  const fogInt = `0x${project.scene.fogHex.replace("#", "")}`;
  return `// Gerado pelo NOCTURNE 3D a partir da skill 3d-documentary (seções [1], [2] e [3])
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