import {
  getCommentUpvoteCount,
  toggleCommentUpvote,
} from "../../../../../database/comments";
import {
  readSignedVotes,
  requireJsonContentType,
  verifySameOrigin,
  writeSignedVotes,
} from "../../../../../utils/commentSecurity";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: true, msg: "Method not allowed." });
  }

  if (!verifySameOrigin(req)) {
    return res.status(403).json({ error: true, msg: "Forbidden origin." });
  }

  if (!requireJsonContentType(req)) {
    return res
      .status(415)
      .json({ error: true, msg: "Content-Type must be application/json." });
  }

  try {
    const { id } = req.query;
    const commentId = Number(id);
    if (!Number.isInteger(commentId) || commentId <= 0) {
      return res.status(400).json({ error: true, msg: "Invalid comment ID." });
    }

    const action = req.body?.action === "remove" ? "remove" : "add";
    const signedVotes = readSignedVotes(req);
    const alreadyVoted = signedVotes.has(commentId);

    // Server-side idempotency: block duplicate upvote inflation & unauthorized decrements
    if (
      (action === "add" && alreadyVoted) ||
      (action === "remove" && !alreadyVoted)
    ) {
      const current = await getCommentUpvoteCount(commentId);
      if (current.error) {
        return res
          .status(current.status)
          .json({ error: true, msg: current.error });
      }
      return res.status(200).json({
        ok: true,
        id: current.id,
        upvotes: current.upvotes,
      });
    }

    const result = await toggleCommentUpvote(commentId, action);
    if (result.error) {
      return res.status(result.status).json({ error: true, msg: result.error });
    }

    if (action === "add") {
      signedVotes.add(commentId);
    } else {
      signedVotes.delete(commentId);
    }
    writeSignedVotes(res, signedVotes);

    return res.status(200).json({
      ok: true,
      id: result.id,
      upvotes: result.upvotes,
    });
  } catch (err) {
    return res.status(500).json({ error: true, msg: "Could not update vote." });
  }
}
