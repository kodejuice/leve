import crypto from "crypto";
import { getPrisma } from "./connection";
import { site_details as details } from "../site_config";
import {
  buildCommentTree,
  computeAvatarHash,
  formatCommentForClient,
  renderCommentMarkdown,
  sanitizeBodyText,
} from "../utils/commentMarkdown";
import { getRequiredSecret } from "../utils/commentSecurity";

const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000; // 10 minutes

export function hashClientIp(req) {
  const forwarded = req?.headers?.["x-forwarded-for"];
  const rawIp = Array.isArray(forwarded)
    ? forwarded[0]
    : String(forwarded || req?.socket?.remoteAddress || "").split(",")[0];
  const ip = rawIp.trim();
  if (!ip) return null;

  const salt = getRequiredSecret("ip-hash");
  return crypto.createHash("sha256").update(`${salt}:${ip}`).digest("hex");
}

export async function getCommentsBySlug(slug, isAdmin = false) {
  const prisma = getPrisma();
  const rows = await prisma.comment.findMany({
    where: {
      article_slug: slug,
      ...(isAdmin ? {} : { hidden: false }),
    },
    orderBy: { created_at: "desc" },
  });

  const { comments, count } = buildCommentTree(rows, {
    isAdmin,
    fallbackAuthorEmail: details.email,
  });

  return {
    comments,
    count,
    isAdmin,
    adminAvatarHash: isAdmin ? computeAvatarHash(details.email) : "",
  };
}

export async function getCommentCountBySlug(slug) {
  const prisma = getPrisma();
  const count = await prisma.comment.count({
    where: {
      article_slug: slug,
      hidden: false,
    },
  });
  return count;
}

export async function createComment({
  slug,
  parentId = null,
  cleaned,
  isAdmin = false,
  ipHash = null,
}) {
  const prisma = getPrisma();

  const article = await prisma.article.findUnique({
    where: { slug },
    select: { slug: true, title: true, allow_comments: true, draft: true },
  });

  if (!article || (article.draft && !isAdmin)) {
    return { status: 404, error: "Article not found." };
  }

  if (!article.allow_comments && !isAdmin) {
    return {
      status: 403,
      error: "Comments are disabled for this article.",
    };
  }

  // Stateless PostgreSQL rate limit for guest commenters
  if (!isAdmin && ipHash) {
    const windowStart = new Date(Date.now() - RATE_LIMIT_WINDOW_MS);
    const recentCount = await prisma.comment.count({
      where: {
        ip_hash: ipHash,
        created_at: { gte: windowStart },
      },
    });
    if (recentCount >= RATE_LIMIT_MAX) {
      return {
        status: 429,
        error: "You are commenting too quickly. Please wait a few minutes.",
      };
    }
  }

  let resolvedParentId = null;
  let parentComment = null;

  if (parentId !== null && parentId !== undefined && parentId !== "") {
    const numericParentId = Number(parentId);
    if (!Number.isInteger(numericParentId) || numericParentId <= 0) {
      return { status: 400, error: "Invalid parent comment." };
    }
    const targetParent = await prisma.comment.findFirst({
      where: { id: numericParentId, article_slug: slug },
    });
    if (!targetParent || (targetParent.hidden && !isAdmin)) {
      return { status: 404, error: "Parent comment not found." };
    }
    parentComment = targetParent;
    // Enforce clean 1-level threading depth
    resolvedParentId = targetParent.parent_id || targetParent.id;
  }

  const created = await prisma.comment.create({
    data: {
      article_slug: slug,
      parent_id: resolvedParentId,
      author_name: cleaned.author_name,
      author_email: isAdmin
        ? details.email || cleaned.author_email
        : cleaned.author_email,
      notify_replies: cleaned.notify_replies,
      is_author: Boolean(isAdmin),
      body: cleaned.body,
      body_html: cleaned.body_html,
      ip_hash: ipHash,
    },
  });

  return {
    status: 201,
    comment: formatCommentForClient(created, {
      fallbackAuthorEmail: details.email,
    }),
    rawComment: created,
    article,
    parentComment,
  };
}

export async function updateComment(id, patch) {
  const prisma = getPrisma();
  const commentId = Number(id);
  if (!Number.isInteger(commentId) || commentId <= 0) {
    return { status: 400, error: "Invalid comment ID." };
  }

  const existing = await prisma.comment.findUnique({
    where: { id: commentId },
  });
  if (!existing) {
    return { status: 404, error: "Comment not found." };
  }

  const data = {};
  if (typeof patch.body === "string") {
    const cleanBody = sanitizeBodyText(patch.body);
    if (!cleanBody || cleanBody.length > 2000) {
      return {
        status: 400,
        error: "Comment body must be between 1 and 2000 characters.",
      };
    }
    data.body = cleanBody;
    data.body_html = renderCommentMarkdown(cleanBody);
  }
  if (typeof patch.pinned === "boolean") {
    data.pinned = patch.pinned;
  }
  if (typeof patch.hidden === "boolean") {
    data.hidden = patch.hidden;
  }

  if (Object.keys(data).length === 0) {
    return { status: 400, error: "No valid fields to update." };
  }

  const updated = await prisma.comment.update({
    where: { id: commentId },
    data,
  });

  return {
    status: 200,
    comment: formatCommentForClient(updated, {
      fallbackAuthorEmail: details.email,
    }),
  };
}

export async function deleteComment(id) {
  const prisma = getPrisma();
  const commentId = Number(id);
  if (!Number.isInteger(commentId) || commentId <= 0) {
    return { status: 400, error: "Invalid comment ID." };
  }

  const existing = await prisma.comment.findUnique({
    where: { id: commentId },
    select: { id: true },
  });
  if (!existing) {
    return { status: 404, error: "Comment not found." };
  }

  await prisma.comment.delete({ where: { id: commentId } });
  return { status: 200, deleted: true, id: commentId };
}

export async function getCommentUpvoteCount(id) {
  const prisma = getPrisma();
  const commentId = Number(id);
  if (!Number.isInteger(commentId) || commentId <= 0) {
    return { status: 400, error: "Invalid comment ID." };
  }
  const existing = await prisma.comment.findUnique({
    where: { id: commentId },
    select: { id: true, upvotes: true, hidden: true },
  });
  if (!existing || existing.hidden) {
    return { status: 404, error: "Comment not found." };
  }
  return {
    status: 200,
    id: existing.id,
    upvotes: Number(existing.upvotes || 0),
  };
}

export async function toggleCommentUpvote(id, action = "add") {
  const prisma = getPrisma();
  const commentId = Number(id);
  if (!Number.isInteger(commentId) || commentId <= 0) {
    return { status: 400, error: "Invalid comment ID." };
  }

  const existing = await prisma.comment.findUnique({
    where: { id: commentId },
    select: { id: true, upvotes: true, hidden: true },
  });
  if (!existing || existing.hidden) {
    return { status: 404, error: "Comment not found." };
  }

  const delta = action === "remove" ? -1 : 1;
  const nextUpvotes = Math.max(0, Number(existing.upvotes || 0) + delta);

  const updated = await prisma.comment.update({
    where: { id: commentId },
    data: { upvotes: nextUpvotes },
    select: { id: true, upvotes: true },
  });

  return { status: 200, id: updated.id, upvotes: updated.upvotes };
}

export async function getArticleCommentersForNotifications(slug) {
  const prisma = getPrisma();
  return prisma.comment.findMany({
    where: {
      article_slug: slug,
      hidden: false,
      notify_replies: true,
      author_email: { not: null },
    },
    select: {
      id: true,
      author_name: true,
      author_email: true,
      notify_replies: true,
    },
  });
}

export async function muteCommentNotifications(email, slug = null) {
  const prisma = getPrisma();
  const normalized = String(email || "")
    .trim()
    .toLowerCase();
  if (!normalized) return 0;

  const where = {
    author_email: { equals: normalized, mode: "insensitive" },
    ...(slug ? { article_slug: slug } : {}),
  };

  const res = await prisma.comment.updateMany({
    where,
    data: { notify_replies: false },
  });

  return res.count;
}
