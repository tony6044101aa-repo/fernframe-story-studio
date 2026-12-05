import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const ALLOWED_MCP_URL = "https://mcp.triverse.ai/mcp";
const ALLOWED_TOKEN_URL = "https://api.triverse.ai/oauth/token";

function parseSseOrJson(raw: string, contentType: string): unknown {
  if (contentType.includes("text/event-stream")) {
    const dataLines = raw
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .filter((line) => line.length > 0 && line !== "[DONE]");
    const last = dataLines[dataLines.length - 1];
    if (!last) return { raw };
    try {
      return JSON.parse(last);
    } catch {
      return { raw: last };
    }
  }
  try {
    return JSON.parse(raw);
  } catch {
    return { raw };
  }
}

export const exchangeTriverseOAuthCode = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z
      .object({
        code: z.string().min(1),
        codeVerifier: z.string().min(20),
        clientId: z.string().min(1),
        redirectUri: z.string().url(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code: data.code,
      code_verifier: data.codeVerifier,
      client_id: data.clientId,
      redirect_uri: data.redirectUri,
      resource: ALLOWED_MCP_URL,
    });

    const response = await fetch(ALLOWED_TOKEN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: body.toString(),
      redirect: "manual",
    });

    const text = await response.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { raw: text };
    }

    if (!response.ok) {
      const msg =
        typeof parsed["error_description"] === "string"
          ? parsed["error_description"]
          : typeof parsed["error"] === "string"
            ? parsed["error"]
            : `HTTP ${response.status}`;
      return { ok: false as const, error: msg, status: response.status };
    }

    const accessToken = typeof parsed["access_token"] === "string" ? parsed["access_token"] : "";
    if (!accessToken) {
      return { ok: false as const, error: "Resposta OAuth sem access_token.", status: response.status };
    }

    return {
      ok: true as const,
      accessToken,
      scope: typeof parsed["scope"] === "string" ? parsed["scope"] : undefined,
      expiresIn: typeof parsed["expires_in"] === "number" ? parsed["expires_in"] : undefined,
    };
  });

export const triverseMcpCall = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z
      .object({
        accessToken: z.string().min(1),
        method: z.string().min(1),
        paramsJson: z.string().optional(),
        sessionId: z.string().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${data.accessToken.trim()}`,
    };
    if (data.sessionId) {
      headers["Mcp-Session-Id"] = data.sessionId;
    }

    let parsedParams: Record<string, unknown> = {};
    if (data.paramsJson) {
      try {
        const candidate = JSON.parse(data.paramsJson) as unknown;
        if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
          parsedParams = candidate as Record<string, unknown>;
        }
      } catch {
        parsedParams = {};
      }
    }

    const rpcBody = {
      jsonrpc: "2.0",
      id: Date.now(),
      method: data.method,
      params: parsedParams,
    };

    const response = await fetch(ALLOWED_MCP_URL, {
      method: "POST",
      headers,
      body: JSON.stringify(rpcBody),
      redirect: "manual",
    });

    const contentType = response.headers.get("content-type") ?? "";
    const sessionId = response.headers.get("mcp-session-id") ?? data.sessionId ?? "";
    const raw = await response.text();
    const payload = parseSseOrJson(raw, contentType);
    const payloadJson = JSON.stringify(payload);

    if (!response.ok) {
      return {
        ok: false as const,
        status: response.status,
        sessionId,
        error: `Triverse retornou HTTP ${response.status}: ${raw.slice(0, 320)}`,
        payloadJson,
      };
    }

    return {
      ok: true as const,
      status: response.status,
      sessionId,
      payloadJson,
    };
  });

export const fetchRemoteGlbAsDataUrl = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z
      .object({
        url: z.string().url(),
        accessToken: z.string().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const parsed = new URL(data.url);
    if (parsed.protocol !== "https:") {
      return { ok: false as const, error: "Apenas URLs HTTPS são permitidas para download de modelos .glb." };
    }

    const headers: Record<string, string> = {};
    if (data.accessToken && parsed.hostname.endsWith("triverse.ai")) {
      headers["Authorization"] = `Bearer ${data.accessToken.trim()}`;
    }

    const res = await fetch(data.url, { headers, redirect: "follow" });
    if (!res.ok) {
      return { ok: false as const, error: `Falha ao baixar GLB (HTTP ${res.status}).` };
    }

    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > 28 * 1024 * 1024) {
      return { ok: false as const, error: "Arquivo GLB acima do limite de 28 MB para prévia direta no navegador." };
    }

    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < buf.length; i += chunk) {
      binary += String.fromCharCode(...buf.subarray(i, i + chunk));
    }
    const base64 = btoa(binary);
    return {
      ok: true as const,
      sizeKb: Math.round(buf.byteLength / 1024),
      dataUrl: `data:model/gltf-binary;base64,${base64}`,
    };
  });