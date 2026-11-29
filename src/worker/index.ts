import { Hono } from "hono";
import {
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  createSessionToken,
  DEFAULT_SESSION_TTL_SECONDS,
  getCookie,
  SESSION_COOKIE_NAME,
  timingSafeEqualStrings,
  verifySessionToken,
} from "./auth";
import {
  callGeminiEnhance,
  callGeminiInterpret,
  callWorkersAiInterpret,
  isValidModelId,
  listGeminiModels,
} from "./gemini";
import { parseLocalCommand } from "../shared/commands";
import {
  DEFAULT_IMAGE_MODEL,
  DEFAULT_INTERPRET_MODEL,
  DEFAULT_WORKERS_AI_MODEL,
  IMAGE_MODELS,
  INTERPRET_MODELS,
} from "../shared/models";

export interface RuntimeEnv extends Env {
  ESPER_PASSWORD?: string;
  GEMINI_API_KEY?: string;
}

const MAX_IMAGE_BASE64_BYTES = 12 * 1024 * 1024; // 12 MB
const MAX_TRANSCRIPT_LENGTH = 600;

export function createApp() {
  const app = new Hono<{ Bindings: RuntimeEnv }>();

  // Structured JSON observability logging (never logs secrets or cookies)
  app.use("/api/*", async (c, next) => {
    const start = Date.now();
    await next();
    const url = new URL(c.req.url);
    console.log(
      JSON.stringify({
        message: "api_request",
        method: c.req.method,
        path: url.pathname,
        status: c.res.status,
        durationMs: Date.now() - start,
      }),
    );
  });

  // Public health check
  app.get("/api/health", (c) => {
    return c.json({
      ok: true,
      service: "esper",
      hasPassword: Boolean(c.env.ESPER_PASSWORD),
      hasGeminiKey: Boolean(c.env.GEMINI_API_KEY),
      hasWorkersAi: Boolean(c.env.AI),
    });
  });

  // Auth status endpoints — MUST come BEFORE the /api/* auth guard so unauthenticated
  // browsers receive 200 { authenticated: false } instead of 401!
  async function handleAuthStatus(c: { req: { url: string; header: (n: string) => string | undefined }; env: RuntimeEnv; json: (data: unknown, status?: number) => Response }) {
    const password = c.env.ESPER_PASSWORD;
    if (!password) {
      return c.json({ authenticated: true, open: true });
    }
    const token = getCookie(c.req.header("cookie") ?? null, SESSION_COOKIE_NAME);
    const session = token ? await verifySessionToken(token, password) : null;
    return c.json({
      authenticated: Boolean(session),
      open: false,
      expiresAt: session?.expiresAt ?? null,
    });
  }

  app.get("/api/auth/status", handleAuthStatus);
  app.get("/api/auth-status", handleAuthStatus);

  // Login endpoint
  app.post("/api/login", async (c) => {
    const expectedPassword = c.env.ESPER_PASSWORD;
    if (!expectedPassword) {
      return c.json({ ok: true, open: true });
    }

    let body: { password?: unknown };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "INVALID REQUEST PAYLOAD" }, 400);
    }

    const provided = typeof body.password === "string" ? body.password : "";
    if (!provided) {
      return c.json({ error: "ENTER ACCESS CODE" }, 400);
    }

    const valid = await timingSafeEqualStrings(provided, expectedPassword);
    if (!valid) {
      return c.json({ error: "ACCESS DENIED" }, 401);
    }

    const { token, expiresAt } = await createSessionToken(expectedPassword, DEFAULT_SESSION_TTL_SECONDS);
    const isHttps = new URL(c.req.url).protocol === "https:";
    return new Response(JSON.stringify({ ok: true, expiresAt }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Set-Cookie": buildSessionCookieHeader(token, isHttps, DEFAULT_SESSION_TTL_SECONDS),
      },
    });
  });

  // Logout endpoint
  app.post("/api/logout", (c) => {
    const isHttps = new URL(c.req.url).protocol === "https:";
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Set-Cookie": buildClearSessionCookieHeader(isHttps),
      },
    });
  });

  // Auth guard for all remaining /api/* endpoints
  app.use("/api/*", async (c, next) => {
    const password = c.env.ESPER_PASSWORD;
    if (!password) {
      await next();
      return;
    }

    const token = getCookie(c.req.header("cookie") ?? null, SESSION_COOKIE_NAME);
    const session = token ? await verifySessionToken(token, password) : null;
    if (!session) {
      return c.json({ error: "UNAUTHORIZED — AUTHENTICATE FIRST" }, 401);
    }
    await next();
  });

  // Protected: list configured and optionally live-discovered models
  app.get("/api/models", async (c) => {
    const discover = c.req.query("discover") === "1";
    let discovered: Array<{ name: string; displayName?: string; methods?: string[] }> | undefined;
    let discoveryError: string | undefined;

    if (discover && c.env.GEMINI_API_KEY) {
      try {
        discovered = await listGeminiModels(c.env.GEMINI_API_KEY);
      } catch (err) {
        discoveryError = err instanceof Error ? err.message : "Discovery failed";
      }
    }

    return c.json({
      defaults: {
        imageModel: c.env.ESPER_IMAGE_MODEL || DEFAULT_IMAGE_MODEL,
        interpretModel: c.env.ESPER_INTERPRET_MODEL || DEFAULT_INTERPRET_MODEL,
        workersAiModel: c.env.ESPER_WORKERS_AI_MODEL || DEFAULT_WORKERS_AI_MODEL,
      },
      imageModels: IMAGE_MODELS,
      interpretModels: INTERPRET_MODELS,
      discovered,
      discoveryError,
    });
  });

  // Protected: AI image enhance / outpaint
  app.post("/api/enhance", async (c) => {
    const apiKey = c.env.GEMINI_API_KEY;
    if (!apiKey) {
      return c.json({ error: "GEMINI_API_KEY not configured" }, 500);
    }

    let body: {
      imageData?: unknown;
      mimeType?: unknown;
      mode?: unknown;
      prompt?: unknown;
      model?: unknown;
    };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }

    if (typeof body.imageData !== "string" || body.imageData.length === 0) {
      return c.json({ error: "imageData is required" }, 400);
    }
    if (body.imageData.length > MAX_IMAGE_BASE64_BYTES) {
      return c.json({ error: "Image payload exceeds 12MB limit" }, 413);
    }

    const mode = body.mode === "outpaint" ? "outpaint" : "enhance";
    const mimeType =
      typeof body.mimeType === "string" && /^image\/(jpeg|png|webp)$/.test(body.mimeType)
        ? body.mimeType
        : "image/jpeg";
    const requestedModel = typeof body.model === "string" ? body.model.trim() : "";
    if (requestedModel && !isValidModelId(requestedModel)) {
      return c.json({ error: "Invalid model identifier" }, 400);
    }

    const primaryModel = requestedModel || c.env.ESPER_IMAGE_MODEL || DEFAULT_IMAGE_MODEL;

    try {
      const result = await callGeminiEnhance({
        apiKey,
        imageData: body.imageData,
        mimeType,
        mode,
        customPrompt: typeof body.prompt === "string" ? body.prompt : undefined,
        model: primaryModel,
      });
      return c.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Enhance failed";
      console.error(JSON.stringify({ message: "enhance_failed", model: primaryModel, error: message }));
      return c.json({ error: message }, 502);
    }
  });

  // Protected: natural language voice/text command interpretation
  app.post("/api/interpret", async (c) => {
    let body: {
      transcript?: unknown;
      model?: unknown;
    };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }

    const transcript = typeof body.transcript === "string" ? body.transcript.trim() : "";
    if (!transcript) {
      return c.json({ error: "transcript is required" }, 400);
    }
    if (transcript.length > MAX_TRANSCRIPT_LENGTH) {
      return c.json({ error: "transcript too long" }, 400);
    }

    const requestedModel = typeof body.model === "string" ? body.model.trim() : "";
    const configuredInterpretModel = c.env.ESPER_INTERPRET_MODEL || DEFAULT_INTERPRET_MODEL;
    const targetModel = requestedModel || configuredInterpretModel;

    // Route directly to Cloudflare Workers AI if a @cf/* model was selected
    if (targetModel.startsWith("@cf/")) {
      if (!c.env.AI) {
        return c.json({ error: "Cloudflare Workers AI binding unavailable" }, 500);
      }
      try {
        const res = await callWorkersAiInterpret({
          ai: c.env.AI,
          transcript,
          model: targetModel,
        });
        return c.json(res);
      } catch (err) {
        const localFallback = parseLocalCommand(transcript);
        if (localFallback) {
          return c.json({ commands: localFallback, model: "local-parser", provider: "local" });
        }
        const message = err instanceof Error ? err.message : "Workers AI interpret failed";
        console.error(JSON.stringify({ message: "workers_ai_interpret_failed", error: message }));
        return c.json({ error: message }, 502);
      }
    }

    if (requestedModel && !isValidModelId(requestedModel)) {
      return c.json({ error: "Invalid model identifier" }, 400);
    }

    const apiKey = c.env.GEMINI_API_KEY;
    if (apiKey) {
      try {
        const res = await callGeminiInterpret({
          apiKey,
          transcript,
          model: targetModel,
        });
        return c.json(res);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Gemini interpret failed";
        console.error(JSON.stringify({ message: "gemini_interpret_failed", model: targetModel, error: message }));

        // Automatic fallback to Cloudflare Workers AI if bound
        if (c.env.AI) {
          try {
            const fallback = await callWorkersAiInterpret({
              ai: c.env.AI,
              transcript,
              model: c.env.ESPER_WORKERS_AI_MODEL || DEFAULT_WORKERS_AI_MODEL,
            });
            return c.json({ ...fallback, fallbackFrom: targetModel });
          } catch (aiErr) {
            console.error(
              JSON.stringify({
                message: "workers_ai_fallback_failed",
                error: aiErr instanceof Error ? aiErr.message : String(aiErr),
              }),
            );
          }
        }
      }
    } else if (c.env.AI) {
      try {
        const res = await callWorkersAiInterpret({
          ai: c.env.AI,
          transcript,
          model: c.env.ESPER_WORKERS_AI_MODEL || DEFAULT_WORKERS_AI_MODEL,
        });
        return c.json(res);
      } catch (err) {
        console.error(
          JSON.stringify({
            message: "workers_ai_interpret_failed",
            error: err instanceof Error ? err.message : String(err),
          }),
        );
      }
    }

    // Final deterministic fallback if both AI backends failed or are unconfigured
    const local = parseLocalCommand(transcript);
    if (local) {
      return c.json({ commands: local, model: "local-parser", provider: "local" });
    }

    return c.json({ error: "Command interpretation unavailable" }, 502);
  });

  // Fallback for non-API requests when run_worker_first only intercepts /api/*,
  // or if invoked directly during tests: serve static asset or 404.
  app.all("*", async (c) => {
    if (c.env.ASSETS) {
      return c.env.ASSETS.fetch(c.req.raw);
    }
    return c.json({ error: "Not found" }, 404);
  });

  return app;
}

const app = createApp();

export default {
  async fetch(request: Request, env: RuntimeEnv, ctx: ExecutionContext): Promise<Response> {
    return app.fetch(request, env, ctx);
  },
} satisfies ExportedHandler<RuntimeEnv>;
