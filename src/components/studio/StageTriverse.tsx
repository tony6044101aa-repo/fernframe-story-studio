import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  Plug,
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  Upload,
  Wand2,
  ArrowRight,
  Loader2,
  Box,
  RotateCcw,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import {
  TRIVERSE_DEFAULTS,
  type AssetSlot,
  type AssetSlotKey,
  type TriverseConnectionState,
  type TriverseToolInfo,
} from "@/lib/documentary-types";
import {
  exchangeTriverseOAuthCode,
  fetchRemoteGlbAsDataUrl,
  triverseMcpCall,
} from "@/lib/triverse-mcp.functions";

interface StageTriverseProps {
  assets: Record<AssetSlotKey, AssetSlot>;
  connection: TriverseConnectionState;
  onUpdateConnection: (next: Partial<TriverseConnectionState>) => void;
  onUpdateAsset: (key: AssetSlotKey, patch: Partial<AssetSlot>) => void;
  onNext: () => void;
}

const PKCE_STORAGE_KEY = "tonny_studio_triverse_pkce_verifier";

function randomVerifier(): string {
  const bytes = new Uint8Array(48);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function sha256Base64Url(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  const bytes = new Uint8Array(digest);
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function extractFirstGlbUrl(value: unknown): string | null {
  if (typeof value === "string") {
    const match = value.match(/https:\/\/[^\s"'<>]+\.glb(?:\?[^\s"'<>]*)?/i);
    return match ? match[0] : null;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = extractFirstGlbUrl(item);
      if (found) return found;
    }
  } else if (value && typeof value === "object") {
    for (const v of Object.values(value as Record<string, unknown>)) {
      const found = extractFirstGlbUrl(v);
      if (found) return found;
    }
  }
  return null;
}

export function StageTriverse({
  assets,
  connection,
  onUpdateConnection,
  onUpdateAsset,
  onNext,
}: StageTriverseProps) {
  const [credentialInput, setCredentialInput] = useState(connection.accessToken);
  const [verifying, setVerifying] = useState(false);
  const [generatingKey, setGeneratingKey] = useState<AssetSlotKey | null>(null);
  const [authUrl, setAuthUrl] = useState<string>("");
  const fileInputs = useRef<Partial<Record<AssetSlotKey, HTMLInputElement | null>>>({});
  const exchangeOAuthFn = useServerFn(exchangeTriverseOAuthCode);
  const mcpCallFn = useServerFn(triverseMcpCall);
  const fetchGlbFn = useServerFn(fetchRemoteGlbAsDataUrl);

  async function prepareAuthUrl() {
    const verifier = randomVerifier();
    localStorage.setItem(PKCE_STORAGE_KEY, verifier);
    const challenge = await sha256Base64Url(verifier);
    const url = new URL(TRIVERSE_DEFAULTS.authEndpoint);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", connection.clientId);
    url.searchParams.set("redirect_uri", connection.callbackUrl);
    url.searchParams.set("scope", connection.scopes.join(" "));
    url.searchParams.set("resource", connection.mcpUrl);
    url.searchParams.set("code_challenge", challenge);
    url.searchParams.set("code_challenge_method", "S256");
    url.searchParams.set("state", crypto.randomUUID());
    setAuthUrl(url.toString());
  }

  useEffect(() => {
    void prepareAuthUrl();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection.clientId, connection.callbackUrl, connection.mcpUrl]);

  async function handleConnectAndVerify() {
    const raw = credentialInput.trim();
    if (!raw) {
      toast.error("Cole o link de retorno da Triverse AI ou sua chave de acesso.");
      return;
    }

    setVerifying(true);
    try {
      let token = raw;

      // If user pasted callback URL containing ?code=..., exchange it for an access token
      if (raw.startsWith("http://") || raw.startsWith("https://")) {
        const parsed = new URL(raw);
        const code = parsed.searchParams.get("code");
        const verifier = localStorage.getItem(PKCE_STORAGE_KEY) ?? "";
        if (!code || !verifier) {
          toast.error("Clique primeiro em 'Abrir login Triverse AI' para iniciar a autorização.");
          setVerifying(false);
          return;
        }
        const exchanged = await exchangeOAuthFn({
          data: {
            code,
            codeVerifier: verifier,
            clientId: connection.clientId,
            redirectUri: connection.callbackUrl,
          },
        });
        if (!exchanged.ok) {
          onUpdateConnection({ status: "error", lastError: exchanged.error });
          toast.error("Não foi possível concluir o login na Triverse AI.");
          setVerifying(false);
          return;
        }
        token = exchanged.accessToken;
        setCredentialInput(token);
      }

      // Initialize session, list tools, and verify with list_tasks (limit: 1)
      const initRes = await mcpCallFn({
        data: {
          accessToken: token,
          method: "initialize",
          paramsJson: JSON.stringify({
            protocolVersion: "2025-03-26",
            capabilities: {},
            clientInfo: { name: "tonny-studio", version: "1.0.0" },
          }),
        },
      });
      if (!initRes.ok) {
        onUpdateConnection({ status: "error", lastError: initRes.error });
        toast.error("Acesso recusado pela Triverse AI. Verifique sua autorização.");
        setVerifying(false);
        return;
      }

      const sid = initRes.sessionId;
      const listRes = await mcpCallFn({
        data: { accessToken: token, method: "tools/list", paramsJson: "{}", sessionId: sid },
      });

      let tools: TriverseToolInfo[] = [];
      if (listRes.ok && listRes.payloadJson) {
        try {
          const parsedList = JSON.parse(listRes.payloadJson) as Record<string, unknown>;
          const resultObj = parsedList["result"] as { tools?: TriverseToolInfo[] } | undefined;
          if (Array.isArray(resultObj?.tools)) tools = resultObj.tools;
        } catch {
          tools = [];
        }
      }

      const tasksRes = await mcpCallFn({
        data: {
          accessToken: token,
          method: "tools/call",
          paramsJson: JSON.stringify({ name: "list_tasks", arguments: { limit: 1 } }),
          sessionId: sid,
        },
      });

      onUpdateConnection({
        accessToken: token,
        sessionId: sid,
        status: tasksRes.ok ? "verified" : "error",
        lastVerifiedAt: new Date().toLocaleTimeString("pt-BR"),
        tools,
        ...(tasksRes.ok ? { lastTasksResult: tasksRes.payloadJson } : {}),
        ...(!tasksRes.ok ? { lastError: tasksRes.error } : { lastError: "" }),
      });

      if (tasksRes.ok) {
        toast.success("Triverse AI conectada e verificada.");
      } else {
        toast.error("Conectado, mas a verificação de tarefas falhou.");
      }
    } catch {
      onUpdateConnection({ status: "error", lastError: "Falha ao conectar com a Triverse AI." });
      toast.error("Não foi possível falar com a Triverse AI agora.");
    } finally {
      setVerifying(false);
    }
  }

  async function handleGenerateWithTriverse(key: AssetSlotKey) {
    if (connection.status !== "verified" || !connection.accessToken) {
      toast.info("Conecte sua conta Triverse AI acima para gerar modelos 3D diretamente.");
      return;
    }

    const slot = assets[key];
      if (!slot.prompt.trim()) {
        toast.error("Descreva o modelo 3D antes de gerar na Triverse AI.");
        return;
      }
    setGeneratingKey(key);
    try {
      const genTool =
        connection.tools.find((t) => /generate|create.*3d|text_to_3d|model/i.test(t.name)) ??
        connection.tools.find((t) => /create/i.test(t.name));

      if (!genTool) {
        toast.error("Nenhuma ação de geração 3D disponível nesta conta Triverse.");
        return;
      }

      const res = await mcpCallFn({
        data: {
          accessToken: connection.accessToken,
          sessionId: connection.sessionId,
          method: "tools/call",
          paramsJson: JSON.stringify({ name: genTool.name, arguments: { prompt: slot.prompt } }),
        },
      });

      if (!res.ok) {
        toast.error("A Triverse AI não aceitou o pedido de geração agora.");
        return;
      }

      let parsedPayload: unknown = null;
      try {
        parsedPayload = JSON.parse(res.payloadJson);
      } catch {
        parsedPayload = res.payloadJson;
      }
      const maybeUrl = extractFirstGlbUrl(parsedPayload);
      if (maybeUrl) {
        const fetched = await fetchGlbFn({
          data: { url: maybeUrl, accessToken: connection.accessToken },
        });
        if (fetched.ok) {
          onUpdateAsset(key, {
            source: "triverse",
            fileName: `Triverse 3D (${fetched.sizeKb} KB)`,
            glbDataUrl: fetched.dataUrl,
          });
          toast.success(`${slot.label} importado da Triverse AI para a cena 3D.`);
          return;
        }
      }

      toast.success(`Pedido enviado à Triverse AI para "${slot.label}".`);
    } catch {
      toast.error("Erro ao solicitar modelo na Triverse AI.");
    } finally {
      setGeneratingKey(null);
    }
  }

  function handleLocalGlb(key: AssetSlotKey, file: File) {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        onUpdateAsset(key, {
          source: "upload",
          fileName: file.name,
          glbDataUrl: reader.result,
        });
        toast.success(`Modelo "${file.name}" aplicado na cena 3D.`);
      }
    };
    reader.readAsDataURL(file);
  }

  const slotList: AssetSlot[] = [assets.vehicle, assets.person, assets.grass, assets.trees];

  return (
    <section className="mx-auto flex w-full max-w-4xl flex-col items-center gap-6">
      <div className="text-center">
        <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          Modelos 3D com Triverse AI
        </h2>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Crie seus próprios modelos 3D: dê nome, escreva seu prompt e gere na Triverse AI — ou envie um arquivo .glb do seu computador.
        </p>
      </div>

      <div className="neon-panel flex w-full flex-col items-center gap-4 rounded-2xl p-5 text-center">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Badge
            variant="outline"
            className={
              connection.status === "verified"
                ? "border-neon-emerald/60 bg-neon-emerald/15 text-neon-emerald"
                : "border-primary/40 bg-primary/10 text-primary"
            }
          >
            {connection.status === "verified" ? (
              <CheckCircle2 className="mr-1.5 size-3.5" />
            ) : (
              <Plug className="mr-1.5 size-3.5" />
            )}
            {connection.status === "verified"
              ? `Triverse AI conectada (${connection.lastVerifiedAt ?? "agora"})`
              : "Triverse AI aguardando conexão"}
          </Badge>
          {connection.tools.length > 0 && (
            <Badge variant="outline" className="border-border text-muted-foreground">
              {connection.tools.length} recursos prontos
            </Badge>
          )}
        </div>

        <div className="flex w-full max-w-2xl flex-col gap-2.5 sm:flex-row">
          <Button
            asChild
            variant="outline"
            className="h-11 shrink-0 gap-2 border-primary/40 bg-background/60 hover:border-primary"
          >
            <a
              href={authUrl || TRIVERSE_DEFAULTS.authEndpoint}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                toast.info("Autorize na aba da Triverse AI e cole o link de retorno ou a chave abaixo.");
              }}
            >
              <ExternalLink className="size-4 text-primary" />
              Abrir login Triverse AI
            </a>
          </Button>
          <Input
            type="password"
            value={credentialInput}
            onChange={(e) => setCredentialInput(e.target.value)}
            placeholder="Cole aqui o link de retorno ou a chave da Triverse AI..."
            className="h-11 flex-1 border-border bg-background/70"
          />
          <Button
            type="button"
            onClick={() => void handleConnectAndVerify()}
            disabled={verifying}
            className="neon-btn-primary h-11 shrink-0 gap-2 px-5 font-semibold"
          >
            {verifying ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
            Verificar
          </Button>
        </div>

        {connection.status === "error" && (
          <p className="text-xs text-destructive">
            Não foi possível validar sua sessão na Triverse AI. Refaça o login e tente novamente.
          </p>
        )}
      </div>

      <div className="grid w-full gap-4 md:grid-cols-2">
        {slotList.map((slot) => (
          <div key={slot.key} className="neon-panel flex flex-col gap-3 rounded-2xl p-5">
            <div className="flex items-start justify-between gap-2">
              <div className="w-full">
                <div className="flex items-center gap-2">
                  <Box className="size-4 shrink-0 text-primary" />
                  <Input
                    value={slot.label}
                    onChange={(e) => onUpdateAsset(slot.key, { label: e.target.value })}
                    placeholder="Nome do seu modelo 3D"
                    className="h-8 border-border/60 bg-background/50 text-sm font-semibold"
                  />
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Crie o seu: dê um nome e descreva o prompt do jeito que você quiser.</p>
              </div>
              <Badge
                variant="outline"
                className={
                  slot.source === "procedural"
                    ? "border-border text-muted-foreground"
                    : "border-neon-emerald/50 bg-neon-emerald/10 text-neon-emerald"
                }
              >
                {slot.source === "triverse"
                  ? "Triverse AI"
                  : slot.source === "upload"
                    ? "Arquivo 3D"
                    : "Vazio"}
              </Badge>
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Seu prompt (o que você quer criar)</span>
              <Textarea
                value={slot.prompt}
                onChange={(e) => onUpdateAsset(slot.key, { prompt: e.target.value })}
                rows={4}
                placeholder="Digite aqui o prompt do seu modelo 3D (tema, estilo, época, detalhes)..."
                className="resize-none border-border bg-background/65 text-sm leading-relaxed"
              />
            </div>

            {(slot.key === "vehicle" || slot.key === "person") && (
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="space-y-1">
                  <div className="flex justify-between font-mono text-[11px] text-muted-foreground">
                    <span>Tamanho</span>
                    <span>{slot.fitValue.toFixed(1)}m</span>
                  </div>
                  <Slider
                    min={slot.key === "vehicle" ? 2.5 : 1.3}
                    max={slot.key === "vehicle" ? 6.0 : 2.2}
                    step={0.1}
                    value={[slot.fitValue]}
                    onValueChange={([v]) => {
                      if (typeof v === "number") onUpdateAsset(slot.key, { fitValue: v });
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between font-mono text-[11px] text-muted-foreground">
                    <span>Rotação</span>
                    <span>{Math.round((slot.yaw * 180) / Math.PI)}°</span>
                  </div>
                  <Slider
                    min={-3.14}
                    max={3.14}
                    step={0.15}
                    value={[slot.yaw]}
                    onValueChange={([v]) => {
                      if (typeof v === "number") onUpdateAsset(slot.key, { yaw: v });
                    }}
                  />
                </div>
              </div>
            )}

            <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
              <Button
                type="button"
                size="sm"
                disabled={generatingKey === slot.key}
                onClick={() => void handleGenerateWithTriverse(slot.key)}
                className="neon-btn-primary flex-1 gap-1.5"
              >
                {generatingKey === slot.key ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Wand2 className="size-3.5" />
                )}
                Gerar com prompt
              </Button>

              <input
                ref={(el) => {
                  fileInputs.current[slot.key] = el;
                }}
                type="file"
                accept=".glb"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleLocalGlb(slot.key, file);
                }}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => fileInputs.current[slot.key]?.click()}
                className="gap-1.5 border-border bg-background/60"
              >
                <Upload className="size-3.5" />
                .GLB
              </Button>

              {slot.glbDataUrl && (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label="Restaurar modelo padrão"
                  onClick={() =>
                    onUpdateAsset(slot.key, {
                      source: "procedural",
                      fileName: "Modelo padrão",
                      glbDataUrl: "",
                    })
                  }
                >
                  <RotateCcw className="size-3.5 text-muted-foreground" />
                </Button>
              )}
            </div>
            <p className="truncate font-mono text-[11px] text-muted-foreground">Ativo: {slot.fileName}</p>
          </div>
        ))}
      </div>

      <Button onClick={onNext} className="neon-btn-primary h-11 gap-2 rounded-xl px-7 font-semibold">
        Abrir Estúdio de Cena 3D
        <ArrowRight className="size-4" />
      </Button>
    </section>
  );
}