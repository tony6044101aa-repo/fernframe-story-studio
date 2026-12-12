import { z } from "zod";
import { buildShotsFromBeats, createDefaultProject, type DocumentaryProject } from "./documentary-types";

export const STYLES = [
  { id: "rick-clips", label: "Rick Clips", format: "9:16" },
  { id: "fern", label: "Fern", format: "16:9" },
  { id: "zelva", label: "Zelva 2D", format: "9:16" },
] as const;
export type StoryStyle = typeof STYLES[number]["id"];
export type StoryLanguage = "en" | "pt-BR" | "es";
const wordSchema = z.object({ word: z.string().max(100), start: z.number().min(0), end: z.number().min(0) }).refine(w => w.end > w.start);
const actorSchema = z.object({
  char: z.string().max(80), pose: z.string().max(40), face: z.string().max(40),
  pos: z.tuple([z.number().min(-100).max(100), z.number().min(-100).max(100), z.number().min(-100).max(100)]),
  facing: z.number().min(-1).max(1),
});
export const storySchema = z.object({
  title: z.string().max(200),
  style: z.enum(["rick-clips", "fern", "zelva"]),
  format: z.object({ width: z.number().int().min(240).max(3840), height: z.number().int().min(240).max(3840), fps: z.union([z.literal(24), z.literal(30)]) }),
  language: z.enum(["en", "pt-BR", "es"]),
  voice: z.object({ provider: z.string().max(50), reference_id: z.string().max(200), audio_url: z.string().max(2000).refine(v => !v || /^https:\/\//.test(v)), word_timings: z.array(wordSchema).max(10000) }),
  shots: z.array(z.object({
    id: z.union([z.string().max(100), z.number().int()]), start_word: z.number().int().min(0), end_word: z.number().int().min(0),
    narration: z.string().max(10000), set: z.string().max(100),
    camera: z.object({ beat: z.enum(["push-in", "aerial", "descend", "pan", "hold"]), lens: z.number().min(10).max(200), whip_in_frames: z.number().int().min(0).max(30), shake: z.number().min(0).max(1) }),
    look: z.enum(["storm", "gold", "day", "dusk", "night", "cold"]), tag: z.string().max(200), actors: z.array(actorSchema).max(30), fx: z.array(z.string().max(50)).max(20),
    sfx: z.array(z.object({ at_word: z.number().int().min(0), type: z.string().max(80) })).max(100),
  }).refine(s => s.end_word >= s.start_word)).max(100),
  production: z.enum(["internal", "ai-clips"]).default("internal"),
});
export type StoryDocument = z.infer<typeof storySchema>;
export const CHARACTERS = ["ranger", "farmer", "fisherman", "doctor", "detective", "wizard", "pirate", "king", "queen", "knight", "baker", "monk", "merchant", "scholar", "blacksmith", "viking", "pilot", "painter", "firefighter", "grandma"] as const;
export const CHARACTER_LABELS = ["Guarda florestal", "Fazendeiro", "Pescador", "Médico", "Detetive", "Mago", "Pirata", "Rei", "Rainha", "Cavaleiro", "Padeiro", "Monge", "Comerciante", "Estudioso", "Ferreiro", "Viking", "Piloto", "Pintor", "Bombeiro", "Avó"];
export function styleFormat(style: StoryStyle) { return style === "fern" ? { width: 1920, height: 1080, fps: 30 as const } : { width: 1080, height: 1920, fps: 30 as const }; }
export function requiresCredit(story: StoryDocument) { return story.style === "zelva" && story.production === "ai-clips"; }
export function estimatedWords(text: string, offset = 0) {
  return text.trim().split(/\s+/).filter(Boolean).map((word, i) => ({ word, start: offset + i / 2.6, end: offset + (i + 1) / 2.6 }));
}
export function projectToStory(project: DocumentaryProject): StoryDocument {
  const source = project.storySource;
  let wordIndex = 0;
  const meaningfulShots = project.voiceoverScript.trim() ? project.shots : [];
  const shots = meaningfulShots.map((shot, i) => {
    const old = source?.shots[i];
    const narration = shot.caption;
    const count = narration.trim().split(/\s+/).filter(Boolean).length;
    const start_word = wordIndex;
    wordIndex += count;
    return { ...old, id: old?.id ?? shot.id, start_word, end_word: Math.max(start_word, wordIndex - 1), narration,
      set: old?.set ?? "forest-storm", camera: old?.camera ?? { beat: i === 2 ? "aerial" as const : "push-in" as const, lens: 21, whip_in_frames: 8, shake: 0 },
      look: old?.look ?? "storm" as const, tag: old?.tag ?? "", actors: old?.actors ?? [{ char: "ranger", pose: "point", face: "shock", pos: [0, 0, 0] as [number, number, number], facing: 1 }], fx: old?.fx ?? [], sfx: old?.sfx ?? [] };
  });
  const narration = shots.map(s => s.narration).join(" ");
  const sameNarration = source?.shots.map(s => s.narration).join(" ") === narration;
  return { title: project.title, style: project.style, language: project.language,
    format: source && source.style === project.style ? source.format : styleFormat(project.style),
    voice: { provider: source?.voice.provider ?? "", reference_id: source?.voice.reference_id ?? "", audio_url: source?.voice.audio_url ?? "", word_timings: sameNarration ? source?.voice.word_timings ?? [] : [] },
    shots, production: source?.production ?? "internal" };
}
export function storyWords(story: StoryDocument) { return story.voice.word_timings.length ? story.voice.word_timings : estimatedWords(story.shots.map(s => s.narration).join(" ")); }
export function storyDuration(story: StoryDocument) { return (storyWords(story).at(-1)?.end ?? 0) + 0.8; }
export function shotAt(story: StoryDocument, time: number) {
  const words = storyWords(story);
  return story.shots.find(s => time >= (words[s.start_word]?.start ?? 0) && time < (words[s.end_word]?.end ?? 0)) ?? story.shots.at(-1);
}
export function captionAt(story: StoryDocument, time: number) {
  const words = storyWords(story); const index = words.findIndex(w => time >= w.start && time < w.end);
  if (index < 0) return "";
  const size = story.style === "zelva" ? 3 : 2;
  return words.slice(Math.floor(index / size) * size, Math.floor(index / size) * size + size).map(w => w.word).join(" ");
}
export function storyToProject(story: StoryDocument): DocumentaryProject {
  const base = createDefaultProject(); const words = storyWords(story);
  const duration = words.at(-1)?.end ?? 0;
  const beats = story.shots.map((shot, i) => ({ id: i + 1, text: shot.narration, start: words[shot.start_word]?.start ?? 0, end: words[shot.end_word]?.end ?? duration }));
  const template = buildShotsFromBeats([], duration)[0];
  return { ...base, title: story.title, style: story.style, language: story.language, storySource: story,
    voiceoverScript: story.shots.map(s => s.narration).join(" "), voDuration: duration, beats,
    shots: template ? beats.map((beat, i) => ({ ...template, id: `shot-${i + 1}`, name: `Cena ${i + 1}`, t0: beat.start, t1: beat.end, caption: beat.text })) : [], scene: { ...base.scene, blackTailSec: 0.8, titleLine1: story.title } };
}
export function createDemoStory(): StoryDocument {
  const lines = ["O guarda ouviu o trovão antes de ver a luz.", "A tempestade cercou a torre no meio da floresta.", "Ele correu para o abrigo, mas esqueceu a chave.", "A porta estava aberta o tempo todo."];
  let index = 0;
  return storySchema.parse({ title: "A porta da tempestade", style: "rick-clips", language: "pt-BR", format: styleFormat("rick-clips"), voice: { provider: "", reference_id: "", audio_url: "", word_timings: [] },
    shots: lines.map((narration, i) => { const start_word = index; index += narration.split(/\s+/).length; return { id: i + 1, start_word, end_word: index - 1, narration, set: "forest-storm", camera: { beat: i === 2 ? "aerial" : "push-in", lens: 21, whip_in_frames: 8, shake: 0 }, look: i === 3 ? "gold" : "storm", tag: i === 0 ? "TEMPESTADE" : "", actors: [{ char: "ranger", pose: i === 2 ? "walkA" : "point", face: i === 3 ? "happy" : "shock", pos: [0, 0, 0], facing: 1 }], fx: i < 3 ? ["rain"] : [], sfx: [] }; }) });
}