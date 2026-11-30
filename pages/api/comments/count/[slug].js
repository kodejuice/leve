import { getCommentCountBySlug } from "../../../../database/comments";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: true, msg: "Method not allowed." });
  }

  const { slug } = req.query;
  const articleSlug = Array.isArray(slug) ? slug.join("/") : String(slug || "");
  if (!articleSlug) {
    return res.status(400).json({ error: true, msg: "Missing article slug." });
  }

  try {
    const count = await getCommentCountBySlug(articleSlug);
    res.setHeader(
      "Cache-Control",
      "public, s-maxage=30, stale-while-revalidate=60"
    );
    return res.status(200).json({ count });
  } catch (err) {
    return res.status(500).json({ count: 0, error: true });
  }
}
