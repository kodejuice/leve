/* eslint-disable import/extensions */
import jwt from "jsonwebtoken";
import { extractMentions } from "./commentMarkdownClient.js";
import { getRequiredSecret } from "./commentSecurity.js";

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const SEND_TIMEOUT_MS = 4500;
const MAX_RECIPIENTS_PER_COMMENT = 5;

function getSigningSecret() {
  return getRequiredSecret("comment-unsubscribe");
}

function normalizeEmail(email) {
  return String(email || "")
    .trim()
    .toLowerCase();
}

function normalizeFullName(name) {
  return String(name || "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function findMentionedCommenters(mentions, threadCommenters) {
  const matched = [];
  const eligible = (threadCommenters || []).filter(
    (c) => c?.author_email && c.notify_replies !== false
  );

  mentions.forEach((mention) => {
    // 1. Exact full-name match (e.g. @[Sochima Biereagu] or @[John Smith])
    const exactMatches = eligible.filter(
      (c) => normalizeFullName(c.author_name) === mention
    );
    if (exactMatches.length > 0) {
      exactMatches.forEach((c) => matched.push(c));
      return;
    }

    // 2. Fallback: single-word first-name or compact-name match
    const singleMatches = eligible.filter((c) => {
      const cleaned = normalizeFullName(c.author_name);
      const firstWord = cleaned.split(/\s+/)[0].replace(/[^a-z0-9._-]/g, "");
      const compact = cleaned.replace(/[^a-z0-9._-]/g, "");
      return firstWord === mention || compact === mention;
    });

    // If multiple distinct people share the same first name and the commenter typed only @First,
    // notify all matching participants on the thread (full @[First Last] avoids ambiguity).
    singleMatches.forEach((c) => matched.push(c));
  });

  return matched;
}

export function signUnsubscribeToken({ email, slug }) {
  return jwt.sign(
    {
      purpose: "comment-unsubscribe",
      email: normalizeEmail(email),
      slug: String(slug || ""),
    },
    getSigningSecret(),
    { expiresIn: "180d" }
  );
}

export function verifyUnsubscribeToken(token) {
  try {
    const decoded = jwt.verify(String(token || ""), getSigningSecret());
    if (decoded?.purpose !== "comment-unsubscribe" || !decoded?.email) {
      return null;
    }
    return {
      email: normalizeEmail(decoded.email),
      slug: decoded.slug ? String(decoded.slug) : null,
    };
  } catch (e) {
    return null;
  }
}

export function resolveNotificationRecipients({
  newComment,
  parentComment = null,
  threadCommenters = [],
  siteAuthorEmail = "",
}) {
  const recipients = new Map();
  const selfEmail = normalizeEmail(newComment?.author_email);

  const addRecipient = (email, name, reason) => {
    const norm = normalizeEmail(email);
    if (
      !norm ||
      norm === selfEmail ||
      recipients.has(norm) ||
      recipients.size >= MAX_RECIPIENTS_PER_COMMENT
    ) {
      return;
    }
    recipients.set(norm, { email: norm, name: name || "Reader", reason });
  };

  // 1. Direct reply parent
  if (parentComment?.author_email && parentComment.notify_replies !== false) {
    addRecipient(
      parentComment.author_email,
      parentComment.author_name,
      "reply"
    );
  }

  // 2. @mentioned commenters on the same article (supports @[Full Name] and @FirstName)
  const mentions = extractMentions(newComment?.body || "");
  if (mentions.length > 0) {
    const matched = findMentionedCommenters(mentions, threadCommenters);
    matched.forEach((c) => {
      addRecipient(c.author_email, c.author_name, "mention");
    });
  }

  // 3. Site author ping on guest comments
  if (!newComment?.is_author && siteAuthorEmail) {
    addRecipient(siteAuthorEmail, "Author", "author");
  }

  return Array.from(recipients.values());
}

function buildEmailContent({
  recipient,
  newComment,
  articleTitle,
  commentUrl,
  unsubscribeUrl,
}) {
  const commenter = String(newComment.author_name || "Someone").replace(
    /[\r\n]+/g,
    " "
  );
  const safeTitle = String(articleTitle || "").replace(/[\r\n]+/g, " ");
  const snippet = String(newComment.body || "")
    .replace(/@\[([^\]]+)\]/g, "@$1")
    .slice(0, 320);

  let subject = `New comment on "${safeTitle}"`;
  let lead = `${commenter} left a new comment on "${safeTitle}":`;

  if (recipient.reason === "reply") {
    subject = `${commenter} replied to your comment on "${safeTitle}"`;
    lead = `${commenter} replied to your comment on "${safeTitle}":`;
  } else if (recipient.reason === "mention") {
    subject = `${commenter} mentioned you on "${safeTitle}"`;
    lead = `${commenter} mentioned you in a comment on "${safeTitle}":`;
  }

  const text = [
    lead,
    "",
    `> ${snippet}`,
    "",
    `View comment: ${commentUrl}`,
    "",
    recipient.reason !== "author"
      ? `Mute notifications for this thread: ${unsubscribeUrl}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  const html = `
    <div style="font-family: Georgia, serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #1c1a17; background: #faf7f2; border: 1px solid #e2dbce; border-radius: 8px;">
      <p style="margin: 0 0 14px; font-family: -apple-system, sans-serif; font-size: 15px; color: #58534b;">
        ${escapeHtml(lead)}
      </p>
      <blockquote style="margin: 0 0 20px; padding: 12px 16px; border-left: 3px solid #9e472a; background: #f4f0e8; font-family: -apple-system, sans-serif; font-size: 14px; line-height: 1.6; color: #1c1a17; white-space: pre-wrap;">
        ${escapeHtml(snippet)}
      </blockquote>
      <p style="margin: 0 0 20px;">
        <a href="${escapeHtml(
          commentUrl
        )}" style="display: inline-block; padding: 9px 16px; background: #1c1a17; color: #faf7f2; text-decoration: none; border-radius: 6px; font-family: -apple-system, sans-serif; font-size: 14px;">
          View Discussion
        </a>
      </p>
      ${
        recipient.reason !== "author"
          ? `<p style="margin: 0; font-family: -apple-system, sans-serif; font-size: 12px; color: #847d73;">
              <a href="${escapeHtml(
                unsubscribeUrl
              )}" style="color: #847d73; text-decoration: underline;">Unsubscribe from replies on this post</a>
            </p>`
          : ""
      }
    </div>
  `.trim();

  return { subject, text, html };
}

async function sendSingleResendEmail({
  apiKey,
  from,
  to,
  subject,
  text,
  html,
}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);

  try {
    const res = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from, to: [to], subject, text, html }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      // eslint-disable-next-line no-console
      console.warn(
        `[leve comments] Resend failed (${res.status}) to ${to}:`,
        errBody
      );
      return false;
    }
    return true;
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn(`[leve comments] Resend request error to ${to}:`, e.message);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function sendCommentNotifications({
  newComment,
  article,
  parentComment = null,
  threadCommenters = [],
  siteUrl = "",
  siteAuthorEmail = "",
}) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || !newComment || !article) return { sent: 0 };

  const recipients = resolveNotificationRecipients({
    newComment,
    parentComment,
    threadCommenters,
    siteAuthorEmail,
  });

  if (recipients.length === 0) return { sent: 0 };

  const from =
    process.env.RESEND_FROM_EMAIL || "Sochima Biereagu <onboarding@resend.dev>";
  const baseUrl = String(siteUrl || "").replace(/\/$/, "");
  const commentUrl = `${baseUrl}/${article.slug}#comment-${newComment.id}`;

  const results = await Promise.all(
    recipients.map((recipient) => {
      const token = signUnsubscribeToken({
        email: recipient.email,
        slug: article.slug,
      });
      const unsubscribeUrl = `${baseUrl}/api/comments/unsubscribe?token=${encodeURIComponent(
        token
      )}`;

      const { subject, text, html } = buildEmailContent({
        recipient,
        newComment,
        articleTitle: article.title || article.slug,
        commentUrl,
        unsubscribeUrl,
      });

      return sendSingleResendEmail({
        apiKey,
        from,
        to: recipient.email,
        subject,
        text,
        html,
      });
    })
  );

  return { sent: results.filter(Boolean).length };
}
