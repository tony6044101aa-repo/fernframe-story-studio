import { describe, expect, it } from "vitest";
import { ensureUniqueIdeaIds, mergeIdeaCandidates, type IdeaCandidate } from "@/lib/documentary-types";

function idea(over: Partial<IdeaCandidate> & { id: string; hook: string }): IdeaCandidate {
  return {
    yearAndTime: "12 de agosto de 1974, 02:18",
    place: "Cais 7, Paranaguá",
    character: "Ivo, guarda-porto",
    heroObject: "Lancha de madeira encalhada",
    periodNote: "Sem telas na época.",
    ...over,
  };
}

describe("Catálogo de ideias de vídeo", () => {
  it("soma novas ideias ao catálogo sem repetir local e gancho", () => {
    const existing = [idea({ id: "a1", hook: "A luz do farol apagou sozinha." })];
    const incoming = [
      idea({ id: "a2", hook: "A luz do farol apagou sozinha." }),
      idea({ id: "a3", hook: "Ninguém sabia por que o rádio chamava.", place: "Posto rural de Araraquara" }),
    ];

    const merged = mergeIdeaCandidates(existing, incoming);

    expect(merged.map((item) => item.id)).toEqual(["a1", "a3"]);
  });

  it("trata acentos e espaços como o mesmo texto ao deduplicar", () => {
    const merged = mergeIdeaCandidates(
      [idea({ id: "a1", hook: "A luz do farol apagou sozinha.", place: "Cais 7, Paranaguá" })],
      [idea({ id: "a2", hook: "a luz do farol apagou sozinha", place: "cais  7,  paranagua" })],
    );

    expect(merged).toHaveLength(1);
  });

  it("mantém a ideia já selecionada ao somar novas", () => {
    const existing = [idea({ id: "a1", hook: "Primeira abertura." })];
    const merged = mergeIdeaCandidates(existing, [idea({ id: "a2", hook: "Segunda abertura." })]);

    expect(merged[0]?.id).toBe("a1");
    expect(merged[1]?.id).toBe("a2");
  });

  it("limita o catálogo a 12 ideias", () => {
    const existing = Array.from({ length: 11 }, (_, i) =>
      idea({ id: `old-${i}`, hook: `Abertura antiga ${i}` }),
    );
    const incoming = Array.from({ length: 6 }, (_, i) =>
      idea({ id: `new-${i}`, hook: `Abertura nova ${i}` }),
    );

    expect(mergeIdeaCandidates(existing, incoming)).toHaveLength(12);
  });

  it("não deixa duas ideias com o mesmo id no catálogo", () => {
    const fixed = ensureUniqueIdeaIds([
      idea({ id: "idea-1", hook: "Primeira." }),
      idea({ id: "idea-1", hook: "Segunda." }),
    ]);

    expect(fixed.map((item) => item.id)).toEqual(["idea-1", "idea-1-2"]);
  });
});
