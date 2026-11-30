import crypto from "crypto";
import { parseCookies } from "nookies";

const VOTE_COOKIE_NAME = "__lv_votes";
const MAX_STORED_VOTES = 100;

export function getRequiredSecret(purpose = "signing") {
  if (process.env.JWT_SECRET) {
    return process.env.JWT_SECRET;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(`JWT_SECRET is required in production for ${purpose}.`);
  }
  return `leve-dev-${purpose}-secret`;
}

export function verifySameOrigin(req) {
  const host = String(
    req?.headers?.["x-forwarded-host"] || req?.headers?.host || ""
  )
    .split(",")[0]
    .trim()
    .toLowerCase();

  if (!host) return false;

  const origin = req?.headers?.origin;
  if (origin) {
    try {
      return new URL(origin).host.toLowerCase() === host;
    } catch (e) {
      return false;
    }
  }

  const referer = req?.headers?.referer;
  if (referer) {
    try {
      return new URL(referer).host.toLowerCase() === host;
    } catch (e) {
      return false;
    }
  }

  // Browser fetch/XHR mutations include Origin or Referer; reject cross-site forms lacking both in production
  const secFetchSite = String(
    req?.headers?.["sec-fetch-site"] || ""
  ).toLowerCase();
  if (
    secFetchSite &&
    secFetchSite !== "same-origin" &&
    secFetchSite !== "none"
  ) {
    return false;
  }

  return true;
}

export function requireJsonContentType(req) {
  const contentType = String(
    req?.headers?.["content-type"] || ""
  ).toLowerCase();
  return contentType.includes("application/json");
}

function signVotePayload(encodedPayload) {
  const secret = getRequiredSecret("votes");
  return crypto
    .createHmac("sha256", secret)
    .update(encodedPayload)
    .digest("base64url");
}

export function encodeSignedVotes(ids) {
  const cleanIds = Array.from(
    new Set(
      (ids || [])
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && n > 0)
    )
  ).slice(-MAX_STORED_VOTES);

  const encoded = Buffer.from(JSON.stringify(cleanIds), "utf8").toString(
    "base64url"
  );
  const sig = signVotePayload(encoded);
  return `${encoded}.${sig}`;
}

export function decodeSignedVotes(cookieValue) {
  if (!cookieValue || typeof cookieValue !== "string") return new Set();
  const parts = cookieValue.split(".");
  if (parts.length !== 2) return new Set();

  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return new Set();

  try {
    const expectedSig = signVotePayload(encoded);
    const a = Buffer.from(providedSig, "utf8");
    const b = Buffer.from(expectedSig, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return new Set();
    }

    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    );
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed.map(Number).filter((n) => Number.isInteger(n) && n > 0)
    );
  } catch (e) {
    return new Set();
  }
}

export function readSignedVotes(req) {
  const cookies = parseCookies({ req });
  return decodeSignedVotes(cookies[VOTE_COOKIE_NAME]);
}

export function writeSignedVotes(res, voteSet) {
  const value = encodeSignedVotes(Array.from(voteSet));
  const isProd = process.env.NODE_ENV === "production";
  const attrs = [
    `${VOTE_COOKIE_NAME}=${value}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=31536000",
    ...(isProd ? ["Secure"] : []),
  ];
  res.setHeader("Set-Cookie", attrs.join("; "));
}
