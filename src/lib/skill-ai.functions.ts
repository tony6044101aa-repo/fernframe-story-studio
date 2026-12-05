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

const FERN_STYLE = `Estilo de referência: canal Fern (documentários curtos, cinematográficos, tom de caso real).
Tom: frio, observacional, documental, matter-of-fact. Sem melodrama, sem sensacionalismo, sem moralização.
Narração: frases curtas e claras. Detalhes concretos (hora, local, nome, objeto, clima, distância). Linguagem simples.
Ritmo: calmo, tenso, com pausas implícitas. Parece arquivo/relato de caso.
Proibido: "Imagine...", "Você já se perguntou...", "chocante", "inacreditável", exclamações, emojis, clichês de true crime barato.
Títulos: curtos, factuais e específicos, estilo arquivo/caso (lugar, hora, objeto ou pessoa). Exemplo de referência de tom: "Mapping the Trump Shooting" (direto, concreto, sem clickbait). Em PT-BR, manter a mesma sobriedade (ex.: "O Último Sinal em ...", "2:17 da Manhã na ...", "O Carro que Ficou na ...").`;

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
    const system = `Você é o roteirista criativo de um estúdio de vídeos 3D no estilo do canal Fern.
${FERN_STYLE}

Regras da ideia (abertura de ~30s, cena 3D construível):
- Um único local construível em 3D (estrada, acostamento, cais, posto, trilha, quarto, estacionamento, mata, etc.), atmosfera forte (noite, neblina, chuva, entardecer).
- No máximo 1 ou 2 personagens. Sem multidões, sem fogo, sem simulação complexa de água.
- 3 a 5 elementos visuais principais (1 objeto/veículo herói, 1 personagem, ambiente/vegetação, detalhe de fundo).
- Coerência de época: objetos, roupas e tecnologia compatíveis com o ano.
- Gancho estilo Fern: carimbo de data/hora + detalhe pequeno e estranho + revelação visual final contida (uma luz, um objeto, uma ausência).
- Tudo em português do Brasil, natural e cinematográfico.`;

    const avoidBlock =
      data.avoid.length > 0
        ? `\n\nJá existem estas ideias. Não repita local, objeto herói, personagem nem gancho:\n${data.avoid
            .map((item, idx) => `${idx + 1}. ${item}`)
            .join("\n")}`
        : "";

    const prompt = `Crie ${data.count} ideias diferentes de abertura documental no estilo Fern com base no tema: "${data.topic || "mistério realista com atmosfera cinematográfica"}".
Marque exatamente 1 ideia com "isRecommended": true e explique em "reason" (curto, objetivo).
Retorne JSON no formato:
{
  "ideas": [
    {
      "id": "string",
      "yearAndTime": "ex: 12 de agosto de 1974, 02:18",
      "place": "local exato e construível",
      "character": "primeiro nome + papel",
      "heroObject": "objeto ou veículo herói",
      "hook": "gancho em 1 frase, estilo Fern, terminando com a revelação visual",
      "periodNote": "nota curta de coerência de época",
      "isRecommended": false,
      "reason": "opcional, só na recomendada"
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
    const system = `Você é roteirista de vídeos curtos no estilo do canal Fern.
${FERN_STYLE}

Regras do roteiro (narração para ~30 segundos):
- 70 a 90 palavras em português do Brasil (ritmo ~2,5 palavras/seg).
- Estrutura em 5 blocos (sem rótulos no texto): 1) Carimbo (data, hora, local). 2) Sujeito (objeto/veículo e pessoa). 3) Detalhe incitante estranho. 4) Vínculo humano pequeno e concreto. 5) Virada final seca, terminando na palavra/imagem de revelação.
- Frases curtas. Uma ideia por frase. Sem colchetes, sem rubricas, sem aspas.
- O texto deve soar como narração gravada, não como sinopse.

Também gere prompts de modelos 3D (em inglês, técnicos e limpos) para o tema:
- Respeitar época e cenário.
- Personagem em A-pose neutra, roupas da época, sem marcas/logos.
- Objeto/veículo sem texto/placa legível moderna.
- Vegetação/cenário compatíveis com o local.`;

    const prompt = `Ideia escolhida:
- Data/Hora: ${data.yearAndTime}
- Local: ${data.place}
- Personagem: ${data.character}
- Objeto herói: ${data.heroObject}
- Gancho: ${data.hook}

Retorne JSON no formato:
{
  "title": "título curto no estilo Fern",
  "voiceover": "narração pronta para gravar, 70-90 palavras, tom Fern",
  "titleLine1": "LINHA 1 CURTA EM MAIÚSCULAS (LOCAL/CASO)",
  "titleLine2": "LINHA 2 CURTA (DATA/HORA)",
  "prompts": {
    "vehicle": "English 3D prompt for the hero object/vehicle, period-accurate, no readable text/logos",
    "person": "English 3D prompt for the character in neutral A-pose, period-accurate clothing",
    "grass": "English 3D prompt for environment vegetation/detail matching the location",
    "trees": "English 3D prompt for background environment elements matching the location"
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
    const system = `Você cria pacote de publicação no estilo do canal Fern (YouTube) + folha de som.
${FERN_STYLE}

Regras:
- 3 títulos (ângulos: Curiosidade, Busca, História), todos curtos (< 60 caracteres), factuais e no estilo Fern (referência: "Mapping the Trump Shooting" — direto, concreto). Sem clickbait barato. Marque 1 recomendado com motivo curto.
- Descrição pronta para colar: 2 primeiras linhas = gancho frio (estilo narração), depois 1 bloco curto de contexto/bastidor, depois "Créditos" simples, depois 3 hashtags. Sem capítulos.
- 8 a 12 tags limpas (sem spam), misturando tema/lugar/época/formato.
- Texto de thumbnail: 1 a 3 palavras, forte e legível.
- Comentário fixado: pergunta simples e específica (não genérica).
- Nota de divulgação: mencionar conteúdo sintético/3D e narração quando aplicável.
- Folha de som: 5 a 6 cues com timestamps, nome do som, nota de uso, prompt SFX em inglês (para ElevenLabs), duração e loop.`;

    const prompt = `Projeto: ${data.title}
Narração: ${data.voiceover}
Planos/tempos: ${data.shotsSummary}

Retorne JSON no formato:
{
  "cueSheet": [
    { "time": "0:00", "sound": "nome", "notes": "quando entra e por quê", "sfxPrompt": "english SFX prompt", "durationSec": 20, "loop": true }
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
    "thumbnailFrameReason": "por que esse quadro funciona como capa",
    "pinnedComment": "pergunta curta para comentário",
    "disclosureNote": "aviso curto de conteúdo sintético/3D"
  }
}`;

    const raw = await collectJsonResponse(system, prompt);
    const parsed = JSON.parse(raw) as { cueSheet?: SoundCueItem[]; youtube?: YoutubePackage };
    return parsed;
  });
