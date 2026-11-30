import connectDB from "../../../database/connection";
import {
  createComment,
  getArticleCommentersForNotifications,
  getCommentsBySlug,
  hashClientIp,
} from "../../../database/comments";
import { validateCommentInput } from "../../../utils/commentMarkdown";
import { sendCommentNotifications } from "../../../utils/commentNotifications";
import {
  requireJsonContentType,
  verifySameOrigin,
} from "../../../utils/commentSecurity";
import { site_details as details } from "../../../site_config";

export default connectDB(async (req, res) => {
  const { slug } = req.query;
  const articleSlug = Array.isArray(slug) ? slug.join("/") : String(slug || "");

  if (!articleSlug) {
    return res.status(400).json({ error: true, msg: "Missing article slug." });
  }

  if (req.method === "GET") {
    try {
      const data = await getCommentsBySlug(articleSlug, req.isAuthenticated);
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json(data);
    } catch (err) {
      return res
        .status(500)
        .json({ error: true, msg: "Failed to load comments." });
    }
  }

  if (req.method === "POST") {
    if (!verifySameOrigin(req)) {
      return res.status(403).json({ error: true, msg: "Forbidden origin." });
    }
    if (!requireJsonContentType(req)) {
      return res
        .status(415)
        .json({ error: true, msg: "Content-Type must be application/json." });
    }

    try {
      const {
        author_name,
        author_email,
        body,
        parent_id,
        website,
        notify_replies,
      } = req.body || {};

      const validation = validateCommentInput({
        author_name,
        author_email,
        body,
        website,
        notify_replies,
        isAdmin: req.isAuthenticated,
        defaultAuthorName: details.name,
        reservedAuthorName: details.name,
        reservedAuthorEmail: details.email,
      });

      // Silently accept honeypot triggers without persisting
      if (validation.spam) {
        return res.status(200).json({ ok: true });
      }

      if (!validation.valid) {
        return res.status(400).json({
          error: true,
          msg: validation.errors[0],
          errors: validation.errors,
        });
      }

      const ipHash = hashClientIp(req);
      const created = await createComment({
        slug: articleSlug,
        parentId: parent_id,
        cleaned: validation.cleaned,
        isAdmin: req.isAuthenticated,
        ipHash,
      });

      if (created.error) {
        return res.status(created.status).json({
          error: true,
          msg: created.error,
        });
      }

      // Send reply, @mention, and author email alerts (non-blocking 2.5s cap)
      try {
        if (process.env.RESEND_API_KEY) {
          const scheme = process.env.SCHEME || "https";
          const host = req.headers.host || process.env.HOST || "";
          const siteUrl = host ? `${scheme}://${host}` : "";
          const threadCommenters = await getArticleCommentersForNotifications(
            articleSlug
          );
          await sendCommentNotifications({
            newComment: created.rawComment,
            article: created.article,
            parentComment: created.parentComment,
            threadCommenters,
            siteUrl,
            siteAuthorEmail: details.email,
          });
        }
      } catch (notifyErr) {
        // Never fail comment posting if email delivery hiccups
      }

      return res.status(201).json({
        ok: true,
        comment: created.comment,
      });
    } catch (err) {
      return res.status(500).json({
        error: true,
        msg: "Could not save comment. Please try again.",
      });
    }
  }

  res.setHeader("Allow", "GET, POST");
  return res.status(405).json({ error: true, msg: "Method not allowed." });
});
