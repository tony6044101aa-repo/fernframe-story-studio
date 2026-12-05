import { describe, expect, it } from "vitest";
import { buildTypedTitleLines, estimateBeatsFromScript, parseSrtToBeats } from "@/lib/srt-beats";
import { buildShotsFromBeats } from "@/lib/documentary-types";

describe("srt-beats parser and documentary pacing", () => {
  it("groups word-level SRT entries into sentence beats with exact start and end times", () => {
    const srt = `1
00:00:00,200 --> 00:00:00,600
March

2
00:00:00,600 --> 00:00:01,100
third.

3
00:00:01,500 --> 00:00:02,400
An empty road.`;

    const res = parseSrtToBeats(srt);
    expect(res.beats).toHaveLength(2);
    expect(res.beats[0]).toEqual({ id: 1, start: 0.2, end: 1.1, text: "March third." });
    expect(res.beats[1]).toEqual({ id: 2, start: 1.5, end: 2.4, text: "An empty road." });
    expect(res.totalDuration).toBe(2.4);
  });

  it("estimates voiceover duration at the 2.5 words/sec pace", () => {
    const script =
      "3 de março de 1968. Uma estrada vazia na Rota 9. Um carro ligado no acostamento.";
    const est = estimateBeatsFromScript(script, 2.5);
    expect(est.beats).toHaveLength(3);
    expect(est.wordCount).toBe(16);
    expect(est.totalDuration).toBeGreaterThan(6);
  });

  it("builds continuous non-overlapping shots from beats", () => {
    const est = estimateBeatsFromScript(
      "Frase um. Frase dois. Frase três. Frase quatro. Frase cinco. Frase seis.",
      2.5,
    );
    const shots = buildShotsFromBeats(est.beats, est.totalDuration);
    expect(shots.length).toBeGreaterThanOrEqual(4);
    expect(shots[0]?.t0).toBe(0);
    for (let i = 1; i < shots.length; i++) {
      expect(shots[i]!.t0).toBeGreaterThanOrEqual(shots[i - 1]!.t1);
    }
  });

  it("splits two typewriter title lines into sequential word timings", () => {
    const [line1, line2] = buildTypedTitleLines("ROTA 9", "03:42 AM", 0.2, 3.8);
    expect(line1.map((w) => w.word)).toEqual(["ROTA", "9"]);
    expect(line2.map((w) => w.word)).toEqual(["03:42", "AM"]);
    expect(line2[0]!.start).toBeGreaterThan(line1[1]!.start);
  });
});