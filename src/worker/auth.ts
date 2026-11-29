export const SESSION_COOKIE_NAME = "esper_session";
export const DEFAULT_SESSION_TTL_SECONDS = 86_400; // 24 hours

const encoder = new TextEncoder();

interface SubtleCryptoWithTimingSafeEqual extends SubtleCrypto {
  timingSafeEqual?: (a: ArrayBuffer | ArrayBufferView, b: ArrayBuffer | ArrayBufferView) => boolean;
}

function constantTimeBufferEqual(a: ArrayBuffer | ArrayBufferView, b: ArrayBuffer | ArrayBufferView): boolean {
  const subtle = crypto.subtle as SubtleCryptoWithTimingSafeEqual;
  if (typeof subtle.timingSafeEqual === "function") {
    return subtle.timingSafeEqual(a, b);
  }
  const viewA = ArrayBuffer.isView(a) ? new Uint8Array(a.buffer, a.byteOffset, a.byteLength) : new Uint8Array(a);
  const viewB = ArrayBuffer.isView(b) ? new Uint8Array(b.buffer, b.byteOffset, b.byteLength) : new Uint8Array(b);
  if (viewA.length !== viewB.length) return false;
  let diff = 0;
  for (let i = 0; i < viewA.length; i++) {
    diff |= viewA[i] ^ viewB[i];
  }
  return diff === 0;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(input: string): Uint8Array | null {
  try {
    const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (input.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  // Derive a fixed-length domain-separated key material using SHA-256
  const keyMaterial = await crypto.subtle.digest("SHA-256", encoder.encode(`esper-hmac-v2:${secret}`));
  return crypto.subtle.importKey("raw", keyMaterial, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

/**
 * Constant-time string comparison using SHA-256 digests + crypto.subtle.timingSafeEqual
 * so password length is never leaked via timing side channels.
 */
export async function timingSafeEqualStrings(provided: string, expected: string): Promise<boolean> {
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  return constantTimeBufferEqual(providedHash, expectedHash);
}

export interface VerifiedSession {
  issuedAt: number;
  expiresAt: number;
}

/**
 * Create an expiring, HMAC-SHA256-signed session token: `<payloadB64>.<sigB64>`.
 */
export async function createSessionToken(
  secret: string,
  ttlSeconds = DEFAULT_SESSION_TTL_SECONDS,
  nowMs = Date.now(),
): Promise<{ token: string; expiresAt: number }> {
  const issuedAt = Math.floor(nowMs);
  const expiresAt = issuedAt + ttlSeconds * 1000;
  const nonceBytes = new Uint8Array(12);
  crypto.getRandomValues(nonceBytes);
  const nonce = toBase64Url(nonceBytes);

  const payload = JSON.stringify({ iat: issuedAt, exp: expiresAt, n: nonce });
  const payloadB64 = toBase64Url(encoder.encode(payload));

  const key = await importHmacKey(secret);
  const sigBuffer = await crypto.subtle.sign("HMAC", key, encoder.encode(payloadB64));
  const sigB64 = toBase64Url(new Uint8Array(sigBuffer));

  return { token: `${payloadB64}.${sigB64}`, expiresAt };
}

/**
 * Verify an HMAC-signed session token and check its expiration timestamp.
 */
export async function verifySessionToken(
  token: string,
  secret: string,
  nowMs = Date.now(),
): Promise<VerifiedSession | null> {
  if (!token || !secret) return null;
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0 || dotIdx === token.length - 1) return null;

  const payloadB64 = token.slice(0, dotIdx);
  const sigB64 = token.slice(dotIdx + 1);
  if (sigB64.includes(".")) return null;

  const sigBytes = fromBase64Url(sigB64);
  const payloadBytes = fromBase64Url(payloadB64);
  if (!sigBytes || !payloadBytes) return null;

  const key = await importHmacKey(secret);
  const expectedSig = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(payloadB64)),
  );
  if (sigBytes.length !== expectedSig.length) return null;

  if (!constantTimeBufferEqual(sigBytes, expectedSig)) {
    return null;
  }

  try {
    const parsed = JSON.parse(new TextDecoder().decode(payloadBytes)) as {
      iat?: unknown;
      exp?: unknown;
    };
    if (typeof parsed.iat !== "number" || typeof parsed.exp !== "number") return null;
    if (!Number.isFinite(parsed.iat) || !Number.isFinite(parsed.exp)) return null;
    if (parsed.exp <= nowMs) return null;
    if (parsed.iat > nowMs + 60_000) return null;
    return { issuedAt: parsed.iat, expiresAt: parsed.exp };
  } catch {
    return null;
  }
}

export function getCookie(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(";");
  for (const pair of pairs) {
    const eqIdx = pair.indexOf("=");
    if (eqIdx === -1) continue;
    const key = pair.slice(0, eqIdx).trim();
    if (key === name) {
      const rawVal = pair.slice(eqIdx + 1).trim();
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return rawVal;
      }
    }
  }
  return null;
}

export function buildSessionCookieHeader(
  token: string,
  isHttps: boolean,
  ttlSeconds = DEFAULT_SESSION_TTL_SECONDS,
): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${ttlSeconds}`,
  ];
  if (isHttps) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function buildClearSessionCookieHeader(isHttps: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
  ];
  if (isHttps) {
    parts.push("Secure");
  }
  return parts.join("; ");
}
