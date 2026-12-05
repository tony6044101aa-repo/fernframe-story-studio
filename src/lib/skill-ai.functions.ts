import { createServerFn } from "@tanstack/react-start";
import { streamResponse } from "@lovable.dev/ai-gateway";
import { z } from "zod";
import type { IdeaCandidate, SoundCueItem, YoutubePackage } from "./documentary-types";
import { ensureUniqueIdeaIds } from "./documentary-types";

async function collectJsonResponse(systemInstructions: string, userPrompt: string): Promise<string> {
  const stream = await streamResponse({
    model: "openai/gpt-6.1-sol",
    instructions: systemInstructions,
    input: `${userPrompt}\n\nResponda exclusivamente com JSON válido, sem blocos markdown.`,
    text: { format: { type: "json_object" } },
  });

  let fullText = "";
  for await (const event of stream) {
    if (event.type === "response.output_text.delta" && typeof event.delta === "string") {
      fullText += event.delta;
    } else if (event.type === "response.output_text.done" && typeof event.text === "string" && !fullText) {
      fullText = event.text;
    }
  }
  return fullText.trim();
}

export const generateFernIdeas = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z
      .object({
        topic: z.string().max(400).default(""),
        count: z.number().int().min(1).max(6).default(4),
        avoid: z.array(z.string().max(260)).max(24).default([]),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const system = `Você é o motor criativo da skill 3d-documentary para vídeos documentais 3D no estilo Fern (abertura fria cinematográfica de ~30 segundos).
Regras obrigatórias da skill:
- Um único local construível em 3D (estrada noturna, acostamento, cais, posto rural, trilha), neblina, lua baixa.
- Apenas 1 ou 2 personagens parados (nunca multidões, sem fogo ou simulação de água).
- 3 a 5 ativos no total (1 veículo ou prop herói, 1 personagem, vegetação, árvores).
- Verificação rigorosa de época: nenhum celular, tela ou placa moderna se o ano não permitir.
- Gancho estilo arquivo de caso: carimbo de data/hora, detalhe pequeno impossível e uma revelação visual de luz/objeto.
- Tudo em português do Brasil.`;

    const avoidBlock =
      data.avoid.length > 0
        ? `\n\nJá existem estas aberturas criadas. Não repita o local, o objeto herói, o personagem nem o gancho de nenhuma delas:\n${data.avoid
            .map((item, idx) => `${idx + 1}. ${item}`)
            .join("\n")}`
        : "";

    const prompt = `Crie ${data.count} ideias diferentes de abertura documental 3D estilo Fern baseadas no tema: "${data.topic || "mistério real ou fictício em estrada noturna"}".
Marque exatamente 1 ideia com "isRecommended": true e explique em "reason".
Retorne JSON no formato:
{
  "ideas": [
    {
      "id": "string",
      "yearAndTime": "ex: 12 de agosto de 1974, 02:18",
      "place": "local exato construível",
      "character": "primeiro nome + papel",
      "heroObject": "veículo ou objeto herói",
      "hook": "o gancho e a revelação final em 1 frase",
      "periodNote": "verificação de época dos objetos",
      "isRecommended": false,
      "reason": "opcional, apenas na recomendada"
    }
  ]
}${avoidBlock}`;

    const raw = await collectJsonResponse(system, prompt);
    const parsed = JSON.parse(raw) as { ideas?: IdeaCandidate[] };
    const ideas = Array.isArray(parsed.ideas) ? parsed.ideas.filter((item) => Boolean(item?.hook)) : [];
    return { ideas: ensureUniqueIdeaIds(ideas).slice(0, data.count) };
  });

export const generateFernScriptAndPrompts = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z
      .object({
        yearAndTime: z.string().min(1),
        place: z.string().min(1),
        character: z.string().min(1),
        heroObject: z.string().min(1),
        hook: z.string().min(1),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const system = `Você é o roteirista e diretor de ativos da skill 3d-documentary (estilo Fern).
Regras do roteiro:
- Cerca de 70 a 82 palavras faladas em português (ritmo de 2,5 palavras/seg ≈ 30s).
- Estrutura exata de 5 blocos: 1) Carimbo (data, hora, local), 2) Sujeito (objeto e pessoa), 3) Detalhe incitante, 4) Vínculo pessoal, 5) Virada final terminando na palavra de revelação.
- Frases curtas, visuais, sem clichês ("Imagine", "Você já se perguntou"), sem rubricas entre colchetes.
- Prompts de modelos 3D para Triverse AI devem estar em inglês técnico limpo (pois geradores 3D respondem melhor em inglês), respeitando a época, A-pose neutra para pessoa e sem placas/texto para o veículo.`;

    const prompt = `Ideia escolhida:
- Data/Hora: ${data.yearAndTime}
- Local: ${data.place}
- Personagem: ${data.character}
- Objeto Herói: ${data.heroObject}
- Gancho: ${data.hook}

Retorne JSON no formato:
{
  "title": "título curto do projeto",
  "voiceover": "texto puro da narração pronto para gravar, ~75 palavras",
  "titleLine1": "LINHA 1 EM MAIÚSCULAS PARA LEGENDA DATILOGRAFADA",
  "titleLine2": "LINHA 2 COM HORA/DATA",
  "prompts": {
    "vehicle": "prompt em inglês para o veículo ou objeto herói no Triverse AI",
    "person": "prompt em inglês para o personagem em A-pose neutra com roupas da época",
    "grass": "prompt em inglês para touceira de vegetação do local",
    "trees": "prompt em inglês para grupo de 3 árvores compatíveis com o cenário"
  }
}`;

    const raw = await collectJsonResponse(system, prompt);
    const parsed = JSON.parse(raw) as {
      title?: string;
      voiceover?: string;
      titleLine1?: string;
      titleLine2?: string;
      prompts?: { vehicle?: string; person?: string; grass?: string; trees?: string };
    };
    return parsed;
  });

export const generateYoutubeAndCueSheet = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z
      .object({
        title: z.string().min(1),
        voiceover: z.string().min(1),
        shotsSummary: z.string().min(1),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const system = `Você executa a Fase 6 da skill 3d-documentary: folha de áudio com timestamps e pacote YouTube estilo Fern em português do Brasil.
- 3 opções de título (Curiosidade, Busca, História) com menos de 60 caracteres, recomendando 1.
- Descrição pronta para colar (gancho nas 2 primeiras linhas, breve bastidor 3D, seção de Créditos, 3 hashtags; sem capítulos para vídeos curtos).
- 8 a 12 tags limpas, texto de thumbnail de 1 a 3 palavras, comentário fixado e lembrete de divulgação de IA.
- 5 a 6 cues de áudio com prompts em inglês para ElevenLabs SFX.`;

    const prompt = `Projeto: ${data.title}
Narração: ${data.voiceover}
Planos e tempos: ${data.shotsSummary}

Retorne JSON no formato:
{
  "cueSheet": [
    { "time": "0:00", "sound": "nome", "notes": "quando entra", "sfxPrompt": "english SFX prompt", "durationSec": 20, "loop": true }
  ],
  "youtube": {
    "titles": [
      { "angle": "Curiosidade", "text": "...", "recommended": true, "why": "..." },
      { "angle": "Busca", "text": "..." },
      { "angle": "História", "text": "..." }
    ],
    "description": "...",
    "tags": ["..."],
    "thumbnailText": "1-3 palavras",
    "thumbnailFrameReason": "por que escolher esse quadro",
    "pinnedComment": "pergunta para comentários",
    "disclosureNote": "lembrete de divulgação de conteúdo sintético no YouTube"
  }
}`;

    const raw = await collectJsonResponse(system, prompt);
    const parsed = JSON.parse(raw) as { cueSheet?: SoundCueItem[]; youtube?: YoutubePackage };
    return parsed;
  });