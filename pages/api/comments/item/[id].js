import connectDB from "../../../../database/connection";
import { deleteComment, updateComment } from "../../../../database/comments";
import {
  requireJsonContentType,
  verifySameOrigin,
} from "../../../../utils/commentSecurity";

export default connectDB(async (req, res) => {
  if (!verifySameOrigin(req)) {
    return res.status(403).json({ error: true, msg: "Forbidden origin." });
  }

  if (!req.isAuthenticated) {
    return res
      .status(401)
      .json({ error: true, msg: "Admin authentication required." });
  }

  const { id } = req.query;

  if (req.method === "PATCH") {
    if (!requireJsonContentType(req)) {
      return res
        .status(415)
        .json({ error: true, msg: "Content-Type must be application/json." });
    }
    try {
      const { body, pinned, hidden } = req.body || {};
      const result = await updateComment(id, { body, pinned, hidden });

      if (result.error) {
        return res
          .status(result.status)
          .json({ error: true, msg: result.error });
      }

      return res.status(200).json({ ok: true, comment: result.comment });
    } catch (err) {
      return res
        .status(500)
        .json({ error: true, msg: "Failed to update comment." });
    }
  }

  if (req.method === "DELETE") {
    try {
      const result = await deleteComment(id);
      if (result.error) {
        return res
          .status(result.status)
          .json({ error: true, msg: result.error });
      }

      return res.status(200).json({ ok: true, deleted: true, id: result.id });
    } catch (err) {
      return res
        .status(500)
        .json({ error: true, msg: "Failed to delete comment." });
    }
  }

  res.setHeader("Allow", "PATCH, DELETE");
  return res.status(405).json({ error: true, msg: "Method not allowed." });
});
