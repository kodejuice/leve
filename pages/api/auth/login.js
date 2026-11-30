import crypto from "crypto";
import jwt from "jsonwebtoken";

import connectDB from "../../../database/connection";
import { hashClientIp } from "../../../database/comments";
import {
  getRequiredSecret,
  requireJsonContentType,
  verifySameOrigin,
} from "../../../utils/commentSecurity";

const MAX_LOGIN_ATTEMPTS = 10;
const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const failedAttempts = new Map();

function isRateLimited(ipKey) {
  if (!ipKey) return false;
  const now = Date.now();
  const entry = failedAttempts.get(ipKey);
  if (!entry || now > entry.resetAt) {
    failedAttempts.delete(ipKey);
    return false;
  }
  return entry.count >= MAX_LOGIN_ATTEMPTS;
}

function recordFailedAttempt(ipKey) {
  if (!ipKey) return;
  const now = Date.now();
  const entry = failedAttempts.get(ipKey);
  if (!entry || now > entry.resetAt) {
    failedAttempts.set(ipKey, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearFailedAttempts(ipKey) {
  if (ipKey) failedAttempts.delete(ipKey);
}

function timingSafeEqualHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a.toLowerCase(), "utf8");
  const bufB = Buffer.from(b.toLowerCase(), "utf8");
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const handlers = {};
const handle = (method, fn) => {
  handlers[method.toUpperCase()] = fn;
};

handle("post", async (req, res) => {
  if (!verifySameOrigin(req)) {
    return res.status(403).json({ success: false, msg: "Forbidden origin." });
  }

  if (!requireJsonContentType(req)) {
    return res
      .status(415)
      .json({ success: false, msg: "Content-Type must be application/json." });
  }

  const ipKey = hashClientIp(req);
  if (isRateLimited(ipKey)) {
    return res.status(429).json({
      success: false,
      msg: "Too many failed login attempts. Please wait 15 minutes.",
    });
  }

  const { password } = req.body || {};
  if (typeof password !== "string" || password.length === 0) {
    return res.status(400).json({ success: false });
  }

  const expectedHash = process.env.PASSWORD_HASH;
  if (!expectedHash) {
    return res
      .status(500)
      .json({ success: false, msg: "Authentication not configured." });
  }

  const providedHash = crypto
    .createHash("sha256")
    .update(password)
    .digest("hex");

  if (timingSafeEqualHex(providedHash, expectedHash)) {
    clearFailedAttempts(ipKey);
    const token = jwt.sign(
      { role: "admin" },
      getRequiredSecret("admin-jwt"),
      { expiresIn: 86400 * 31 } // 31 days token
    );

    return res.status(200).json({ success: true, token });
  }

  recordFailedAttempt(ipKey);
  // Small fixed delay slows brute-force guessing
  await new Promise((r) => setTimeout(r, 400));
  return res.status(401).json({ success: false });
});

export default connectDB((req, res, DB_Models) => {
  const { method } = req;

  if (!(method in handlers)) {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ msg: "Method not allowed" });
  }

  return handlers[method](req, res, DB_Models);
});
