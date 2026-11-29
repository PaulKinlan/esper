import { describe, expect, it } from "vitest";
import { createApp, type RuntimeEnv } from "../src/worker/index";
import { SESSION_COOKIE_NAME } from "../src/worker/auth";

function makeEnv(overrides: Partial<RuntimeEnv> = {}): RuntimeEnv {
  return {
    ESPER_PASSWORD: "voight-kampff-password",
    GEMINI_API_KEY: "test-gemini-key",
    ESPER_IMAGE_MODEL: "gemini-nano-banana-2.1",
    ESPER_INTERPRET_MODEL: "gemini-3.5-flash-lite",
    ESPER_WORKERS_AI_MODEL: "@cf/google/gemma-4-26b-a4b-it",
    ASSETS: {
      fetch: async () => new Response("<html><body>ESPER</body></html>", { status: 200 }),
    } as unknown as Fetcher,
    AI: {
      run: async () => ({
        response: JSON.stringify([{ action: "zoom_sector", sector: "E-5", zoom: 5 }]),
      }),
    } as unknown as Ai,
    ...overrides,
  };
}

describe("ESPER Worker API & Auth routes", () => {
  it("returns 200 { authenticated: false } on /api/auth/status and /api/auth-status when unauthenticated", async () => {
    const app = createApp();
    const env = makeEnv();

    for (const path of ["/api/auth/status", "/api/auth-status"]) {
      const res = await app.request(path, {}, env);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { authenticated: boolean; open: boolean };
      expect(body).toEqual({ authenticated: false, open: false, expiresAt: null });
    }
  });

  it("blocks unauthenticated calls to protected endpoints with 401", async () => {
    const app = createApp();
    const env = makeEnv();

    const enhanceRes = await app.request(
      "/api/enhance",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageData: "abc", mode: "enhance" }),
      },
      env,
    );
    expect(enhanceRes.status).toBe(401);

    const interpretRes = await app.request(
      "/api/interpret",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript: "enhance B4" }),
      },
      env,
    );
    expect(interpretRes.status).toBe(401);
  });

  it("authenticates with timing-safe password check, issues HttpOnly cookie, and allows Workers AI interpret", async () => {
    const app = createApp();
    const env = makeEnv();

    const badLogin = await app.request(
      "https://esper.example.com/api/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: "wrong" }),
      },
      env,
    );
    expect(badLogin.status).toBe(401);

    const loginRes = await app.request(
      "https://esper.example.com/api/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: "voight-kampff-password" }),
      },
      env,
    );
    expect(loginRes.status).toBe(200);
    const setCookie = loginRes.headers.get("set-cookie") || "";
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("SameSite=Lax");

    const cookiePair = setCookie.split(";")[0];

    const statusRes = await app.request(
      "https://esper.example.com/api/auth/status",
      { headers: { Cookie: cookiePair } },
      env,
    );
    expect(statusRes.status).toBe(200);
    const statusJson = (await statusRes.json()) as { authenticated: boolean };
    expect(statusJson.authenticated).toBe(true);

    const interpretRes = await app.request(
      "https://esper.example.com/api/interpret",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookiePair,
        },
        body: JSON.stringify({
          transcript: "focus on center",
          model: "@cf/google/gemma-4-26b-a4b-it",
        }),
      },
      env,
    );
    expect(interpretRes.status).toBe(200);
    const interpretJson = (await interpretRes.json()) as { commands: Array<{ action: string }> };
    expect(interpretJson.commands[0]?.action).toBe("zoom_sector");
  });
});
