import crypto from "node:crypto";
import { env } from "../config/env.js";

function b64urlEncode(input) {
  return Buffer.from(input).toString("base64url");
}

function b64urlDecode(input) {
  return Buffer.from(input, "base64url").toString("utf8");
}

export function signJwt(payload, expiresInSec = env.jwtExpiresInSec) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = { alg: "HS256", typ: "JWT" };
  const body = {
    ...payload,
    iat: nowSec,
    exp: nowSec + expiresInSec
  };
  const encodedHeader = b64urlEncode(JSON.stringify(header));
  const encodedBody = b64urlEncode(JSON.stringify(body));
  const data = `${encodedHeader}.${encodedBody}`;
  const sig = crypto
    .createHmac("sha256", env.jwtSecret)
    .update(data)
    .digest("base64url");
  return `${data}.${sig}`;
}

export function verifyJwt(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [encodedHeader, encodedBody, sig] = parts;
  const data = `${encodedHeader}.${encodedBody}`;
  const expectedSig = crypto
    .createHmac("sha256", env.jwtSecret)
    .update(data)
    .digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const header = JSON.parse(b64urlDecode(encodedHeader));
    if (header?.alg !== "HS256" || header?.typ !== "JWT") return null;
    const payload = JSON.parse(b64urlDecode(encodedBody));
    if (!payload || typeof payload !== "object" || !payload.sub) return null;
    if (payload.exp && Math.floor(Date.now() / 1000) > payload.exp) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}
