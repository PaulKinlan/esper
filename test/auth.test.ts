import { describe, expect, it } from "vitest";
import {
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  createSessionToken,
  getCookie,
  SESSION_COOKIE_NAME,
  timingSafeEqualStrings,
  verifySessionToken,
} from "../src/worker/auth";

describe("timingSafeEqualStrings", () => {
  it("matches identical strings", async () => {
    expect(await timingSafeEqualStrings("deckard-2019", "deckard-2019")).toBe(true);
  });

  it("rejects mismatched strings of same or different lengths", async () => {
    expect(await timingSafeEqualStrings("deckard-2019", "deckard-2020")).toBe(false);
    expect(await timingSafeEqualStrings("short", "much-longer-password")).toBe(false);
    expect(await timingSafeEqualStrings("", "nonempty")).toBe(false);
  });
});

describe("HMAC expiring session tokens", () => {
  const secret = "super-secret-esper-password";

  it("creates and verifies a valid token before expiry", async () => {
    const now = 1_700_000_000_000;
    const { token, expiresAt } = await createSessionToken(secret, 3600, now);
    expect(expiresAt).toBe(now + 3600 * 1000);

    const verified = await verifySessionToken(token, secret, now + 1000);
    expect(verified).not.toBeNull();
    expect(verified?.expiresAt).toBe(expiresAt);
  });

  it("rejects expired tokens", async () => {
    const now = 1_700_000_000_000;
    const { token } = await createSessionToken(secret, 60, now);
    expect(await verifySessionToken(token, secret, now + 60_001)).toBeNull();
  });

  it("rejects tampered tokens or wrong secrets", async () => {
    const now = 1_700_000_000_000;
    const { token } = await createSessionToken(secret, 3600, now);
    expect(await verifySessionToken(token, "wrong-secret", now + 100)).toBeNull();

    const [payload, sig] = token.split(".");
    const tamperedSig = (sig[0] === "a" ? "b" : "a") + sig.slice(1);
    expect(await verifySessionToken(`${payload}.${tamperedSig}`, secret, now + 100)).toBeNull();
    expect(await verifySessionToken("malformed-token", secret, now + 100)).toBeNull();
  });
});

describe("Cookie parsing and formatting", () => {
  it("parses named cookies cleanly", () => {
    const header = `foo=bar; ${SESSION_COOKIE_NAME}=abc.def; theme=amber`;
    expect(getCookie(header, SESSION_COOKIE_NAME)).toBe("abc.def");
    expect(getCookie(header, "missing")).toBeNull();
    expect(getCookie(null, SESSION_COOKIE_NAME)).toBeNull();
  });

  it("builds HttpOnly Secure SameSite=Lax cookie headers on HTTPS", () => {
    const cookie = buildSessionCookieHeader("tok.sig", true, 3600);
    expect(cookie).toContain(`${SESSION_COOKIE_NAME}=tok.sig`);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("Max-Age=3600");

    const localCookie = buildSessionCookieHeader("tok.sig", false, 3600);
    expect(localCookie).not.toContain("Secure");

    const cleared = buildClearSessionCookieHeader(true);
    expect(cleared).toContain("Max-Age=0");
    expect(cleared).toContain("Secure");
  });
});
