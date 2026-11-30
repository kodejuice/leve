/* eslint-disable import/extensions */
import crypto from "crypto";
import {
  renderCommentMarkdown,
  extractMentions,
} from "./commentMarkdownClient.js";

const MAX_NAME_LENGTH = 60;
const MAX_EMAIL_LENGTH = 120;
const MAX_BODY_LENGTH = 2000;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Strip invisible control chars & Unicode bidi spoofing characters (preserve \n and \t in body)
/* eslint-disable no-control-regex */
const CONTROL_SINGLE_LINE_RE =
  /[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g;
const CONTROL_BODY_RE =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g;
/* eslint-enable no-control-regex */

export { renderCommentMarkdown, extractMentions };

export function sanitizeSingleLine(str) {
  return String(str || "")
    .replace(CONTROL_SINGLE_LINE_RE, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function sanitizeBodyText(str) {
  return String(str || "")
    .replace(/\r\n?/g, "\n")
    .replace(CONTROL_BODY_RE, "")
    .trim();
}

export function computeAvatarHash(email) {
  const normalized = sanitizeSingleLine(email).toLowerCase();
  if (!normalized) return "";
  return crypto.createHash("sha256").update(normalized).digest("hex");
}

export function validateCommentInput({
  author_name,
  author_email,
  body,
  website,
  notify_replies,
  isAdmin = false,
  defaultAuthorName = "Author",
  reservedAuthorName = "",
  reservedAuthorEmail = "",
}) {
  // Honeypot trap: bots fill hidden fields
  if (website && String(website).trim().length > 0) {
    return { valid: false, spam: true, errors: [], cleaned: null };
  }

  const errors = [];
  const cleanName = sanitizeSingleLine(
    author_name || (isAdmin ? defaultAuthorName : "")
  );
  const cleanEmail = sanitizeSingleLine(author_email);
  const cleanBody = sanitizeBodyText(body);

  if (!cleanName) {
    errors.push("Name is required.");
  } else if (cleanName.length > MAX_NAME_LENGTH) {
    errors.push(`Name must be ${MAX_NAME_LENGTH} characters or fewer.`);
  }

  if (cleanEmail) {
    if (cleanEmail.length > MAX_EMAIL_LENGTH || !EMAIL_RE.test(cleanEmail)) {
      errors.push("Please enter a valid email address.");
    }
  }

  // Prevent unauthenticated guests from impersonating the site author
  if (!isAdmin) {
    const normReservedName =
      sanitizeSingleLine(reservedAuthorName).toLowerCase();
    const normReservedEmail =
      sanitizeSingleLine(reservedAuthorEmail).toLowerCase();
    if (
      (normReservedName && cleanName.toLowerCase() === normReservedName) ||
      (normReservedEmail && cleanEmail.toLowerCase() === normReservedEmail)
    ) {
      errors.push("That name or email is reserved for the site author.");
    }
  }

  if (!cleanBody) {
    errors.push("Comment cannot be empty.");
  } else if (cleanBody.length > MAX_BODY_LENGTH) {
    errors.push(`Comment must be ${MAX_BODY_LENGTH} characters or fewer.`);
  }

  if (errors.length > 0) {
    return { valid: false, spam: false, errors, cleaned: null };
  }

  return {
    valid: true,
    spam: false,
    errors: [],
    cleaned: {
      author_name: cleanName,
      author_email: cleanEmail || null,
      body: cleanBody,
      body_html: renderCommentMarkdown(cleanBody),
      notify_replies:
        notify_replies === undefined ? true : Boolean(notify_replies),
    },
  };
}

export function formatCommentForClient(row, { fallbackAuthorEmail = "" } = {}) {
  if (!row) return null;
  const emailForHash =
    row.author_email || (row.is_author ? fallbackAuthorEmail : "");

  return {
    id: row.id,
    article_slug: row.article_slug,
    parent_id: row.parent_id || null,
    author_name: row.author_name,
    avatar_hash: computeAvatarHash(emailForHash),
    is_author: Boolean(row.is_author),
    body: row.body,
    body_html: row.body_html,
    upvotes: Number(row.upvotes || 0),
    pinned: Boolean(row.pinned),
    hidden: Boolean(row.hidden),
    created_at:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : row.created_at,
    updated_at:
      row.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : row.updated_at,
    replies: [],
  };
}

export function buildCommentTree(
  rows,
  { isAdmin = false, fallbackAuthorEmail = "" } = {}
) {
  const visibleRows = (rows || []).filter((r) => isAdmin || !r.hidden);
  const formattedMap = new Map();
  const roots = [];

  visibleRows.forEach((row) => {
    const formatted = formatCommentForClient(row, { fallbackAuthorEmail });
    formattedMap.set(formatted.id, formatted);
  });

  visibleRows.forEach((row) => {
    const item = formattedMap.get(row.id);
    if (!item.parent_id) {
      roots.push(item);
    } else {
      const parent = formattedMap.get(item.parent_id);
      if (parent) {
        parent.replies.push(item);
      }
    }
  });

  // Top-level: pinned first, then newest first
  roots.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return new Date(b.created_at) - new Date(a.created_at);
  });

  // Replies: chronological (oldest first)
  let totalCount = 0;
  roots.forEach((root) => {
    root.replies.sort(
      (a, b) => new Date(a.created_at) - new Date(b.created_at)
    );
    totalCount += 1 + root.replies.length;
  });

  return { comments: roots, count: totalCount };
}
