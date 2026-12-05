export interface SrtCue {
  start: number;
  end: number;
  text: string;
}

export interface SentenceBeat {
  id: number;
  start: number;
  end: number;
  text: string;
}

export interface TimedWord {
  word: string;
  start: number;
  end: number;
}

function parseSrtTimestamp(raw: string): number {
  const parts = raw.trim().split(":");
  if (parts.length !== 3) return 0;
  const h = Number(parts[0] ?? 0);
  const m = Number(parts[1] ?? 0);
  const [secStr = "0", msStr = "0"] = (parts[2] ?? "0,0").replace(".", ",").split(",");
  return h * 3600 + m * 60 + Number(secStr) + Number(msStr) / 1000;
}

/**
 * Port of 3d-documentary/scripts/srt_to_beats.py:
 * Parses line-level or word-level SRT cues and groups them into sentence beats.
 */
export function parseSrtToBeats(rawSrt: string): {
  cues: SrtCue[];
  beats: SentenceBeat[];
  totalDuration: number;
} {
  const cleaned = rawSrt.replace(/^\uFEFF/, "").replace(/\r/g, "").trim();
  if (!cleaned) return { cues: [], beats: [], totalDuration: 0 };

  const cues: SrtCue[] = [];
  const blocks = cleaned.split(/\n\s*\n/);
  const timeRe = /(\d+:\d+:\d+[,.]\d+)\s*-->\s*(\d+:\d+:\d+[,.]\d+)/;

  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) continue;
    const hasIndex = /^\d+$/.test(lines[0] ?? "");
    const timeLine = hasIndex ? (lines[1] ?? "") : (lines[0] ?? "");
    const match = timeLine.match(timeRe);
    if (!match) continue;
    const textLines = hasIndex ? lines.slice(2) : lines.slice(1);
    const text = textLines.join(" ").trim();
    if (!text) continue;
    cues.push({
      start: parseSrtTimestamp(match[1] ?? "00:00:00,000"),
      end: parseSrtTimestamp(match[2] ?? "00:00:00,000"),
      text,
    });
  }

  if (cues.length === 0) return { cues: [], beats: [], totalDuration: 0 };

  const beats: SentenceBeat[] = [];
  let cur = "";
  let t0: number | null = null;
  const sentenceEndRe = /[.?!…]["”']?$/;

  for (const cue of cues) {
    if (t0 === null) t0 = cue.start;
    cur = cur ? `${cur} ${cue.text}` : cue.text;
    if (sentenceEndRe.test(cue.text)) {
      beats.push({
        id: beats.length + 1,
        start: Number(t0.toFixed(2)),
        end: Number(cue.end.toFixed(2)),
        text: cur.trim(),
      });
      cur = "";
      t0 = null;
    }
  }

  const lastCue = cues[cues.length - 1];
  if (cur && t0 !== null && lastCue) {
    beats.push({
      id: beats.length + 1,
      start: Number(t0.toFixed(2)),
      end: Number(lastCue.end.toFixed(2)),
      text: cur.trim(),
    });
  }

  return {
    cues,
    beats,
    totalDuration: Number((lastCue?.end ?? 0).toFixed(2)),
  };
}

/**
 * Estimates sentence beats from a plain voiceover script at the skill's default 2.5 words/sec pace.
 */
export function estimateBeatsFromScript(script: string, wordsPerSecond = 2.5): {
  beats: SentenceBeat[];
  wordCount: number;
  totalDuration: number;
} {
  const sentences = script
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=[.?!…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const beats: SentenceBeat[] = [];
  let cursor = 0.2;
  let totalWords = 0;

  for (const sentence of sentences) {
    const words = sentence.split(/\s+/).filter(Boolean).length;
    totalWords += words;
    const duration = Math.max(1.2, words / wordsPerSecond + 0.35);
    const start = Number(cursor.toFixed(2));
    const end = Number((cursor + duration).toFixed(2));
    beats.push({ id: beats.length + 1, start, end, text: sentence });
    cursor = end + 0.25;
  }

  const last = beats[beats.length - 1];
  return {
    beats,
    wordCount: totalWords,
    totalDuration: last ? Number(last.end.toFixed(2)) : 0,
  };
}

/**
 * Splits two title card lines into word-by-word timing tuples matching web/scene.js TITLE.lines.
 */
export function buildTypedTitleLines(
  line1: string,
  line2: string,
  startSec = 0.15,
  endSec = 3.8,
): [TimedWord[], TimedWord[]] {
  const w1 = line1.trim().toUpperCase().split(/\s+/).filter(Boolean);
  const w2 = line2.trim().toUpperCase().split(/\s+/).filter(Boolean);
  const totalWords = Math.max(1, w1.length + w2.length);
  const span = Math.max(1.2, endSec - startSec);
  const step = span / (totalWords + (w2.length > 0 ? 1 : 0));

  let cursor = startSec;
  const mapLine = (words: string[]): TimedWord[] =>
    words.map((word) => {
      const start = Number(cursor.toFixed(2));
      const end = Number((cursor + step * 0.85).toFixed(2));
      cursor += step;
      return { word, start, end };
    });

  const timed1 = mapLine(w1);
  if (w2.length > 0) cursor += step * 0.65;
  const timed2 = mapLine(w2);
  return [timed1, timed2];
}