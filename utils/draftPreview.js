/* eslint-disable import/extensions */
import crypto from "crypto";
import { getRequiredSecret } from "./commentSecurity.js";

export function computeDraftSecret(post) {
  if (!post?.slug) return "";
  const identifier = post.id ? `${post.id}:${post.slug}` : post.slug;
  const secret = getRequiredSecret("draft-preview");
  return crypto
    .createHmac("sha256", secret)
    .update(`draft:${identifier}`)
    .digest("hex")
    .slice(0, 16);
}

export function verifyDraftSecret(post, providedSecret) {
  if (!post || !providedSecret || typeof providedSecret !== "string") {
    return false;
  }
  const expected = computeDraftSecret(post);
  if (!expected) return false;

  const a = Buffer.from(providedSecret.trim(), "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}
