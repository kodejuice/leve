/* eslint-disable no-async-promise-executor */
import _ from "lodash";
import { parseCookies, setCookie } from "nookies";

import connectDB, { getPrisma } from "../../../database/connection";
import {
  createPost,
  deletePost,
  updatePost,
  getPost,
} from "../../../database/functions";
import { verifyDraftSecret } from "../../../utils/draftPreview";

const handlers = {};
const handle = (method, fn) => (handlers[method.toUpperCase()] = fn);

/* Controllers */
/* Handle API calls to manage posts, create/update/delete */

// get post content
handle("get", async (req, res, slug) => {
  const cookies = parseCookies({ req });
  const prisma = getPrisma();

  const __fields =
    "author post_image author_email title content html_content post_quote pub_date last_modified next_post slug draft excerpt ";

  try {
    const post = await getPost(slug);
    if (!post || post.error) {
      return res.json({ error: true, msg: "Not found" });
    }

    const canViewDraft =
      req.isAuthenticated || verifyDraftSecret(post, req.query.draft);

    if (post.draft === true && !canViewDraft) {
      return res.status(404).json({ error: true, msg: "Not found" });
    }

    // Update view counters only for published posts (and not on stats_only reads)
    const statsOnly = req.query.stats_only === "1";
    if (!post.draft && !statsOnly) {
      const uniqCookieKey = `uniq_${post.slug}`;
      const needsViewInc = !(post.slug in cookies);
      const needsUniqueInc = !(uniqCookieKey in cookies);

      const updateData = {};
      if (needsViewInc) {
        updateData.views = { increment: 1 };
        post.views = (post.views || 0) + 1;
        setCookie({ res }, post.slug, "1", {
          path: "/",
          maxAge: 86400, // 24 hours (YouTube-style repeat visits count next day)
          sameSite: "lax",
        });
      }
      if (needsUniqueInc) {
        updateData.unique_views = { increment: 1 };
        post.unique_views = (post.unique_views || 0) + 1;
        setCookie({ res }, uniqCookieKey, "1", {
          path: "/",
          maxAge: 86400 * 365, // 1 year per unique browser
          sameSite: "lax",
        });
      }

      if (Object.keys(updateData).length > 0) {
        await prisma.article.update({
          where: { slug: post.slug },
          data: updateData,
        });
      }
    }

    const rawFields = (__fields + (req.query.include || ""))
      .trim()
      .split(/\s+/)
      .filter((f) => f !== "unique_views" || req.isAuthenticated);
    const filtered = _.pick(post, rawFields);

    if (!req.isAuthenticated) {
      delete filtered.unique_views;
    }

    return res.json(filtered);
  } catch (err) {
    return res.json({ error: true, msg: err.message });
  }
});

// create new post
handle(
  "put",
  (req, res, post_id) =>
    new Promise(async (resolve) => {
      let is_err = false;
      let err_msg = "";

      const { title } = req.body;
      if (!req.isAuthenticated) {
        is_err = true;
        err_msg = "Authentication required";
      } else if (!title || !title.length) {
        is_err = true;
        err_msg = "empty title!";
      } else if (!post_id || !post_id.length) {
        is_err = true;
        err_msg = "invalid slug!";
      }

      if (is_err) {
        res.json({ error: true, msg: err_msg });
        return resolve();
      }

      const new_post = await createPost(post_id, req.body);
      if (new_post?.success && typeof res.revalidate === "function") {
        try {
          await Promise.all([
            res.revalidate("/"),
            res.revalidate(`/${post_id}`),
          ]);
        } catch (e) {
          // ignore revalidation errors
        }
      }
      res.json(new_post);
      return resolve();
    })
);

// update post content
handle(
  "post",
  (req, res, post_id) =>
    // let { title, excerpt, content, draft, topic, post_quote, next_post } = req.body;
    new Promise(async (resolve) => {
      if (!req.isAuthenticated) {
        res.json({ error: true, msg: "Authentication required" });
        return resolve();
      }

      const { title } = req.body;
      if (!title?.length) {
        res.json({ error: true, msg: "empty title!" });
        return resolve();
      }

      const updated = await updatePost(post_id, req.body);
      if (updated?.success && typeof res.revalidate === "function") {
        try {
          await Promise.all([
            res.revalidate("/"),
            res.revalidate(`/${post_id}`),
          ]);
        } catch (e) {
          // ignore revalidation errors
        }
      }
      res.json(updated);
      return resolve();
    })
);

// delete post
handle(
  "delete",
  (req, res, post_id) =>
    new Promise(async (resolve) => {
      if (!req.isAuthenticated) {
        res.json({ error: true, msg: "Authentication required" });
        return resolve();
      }

      res.json(await deletePost(post_id));
      return resolve();
    })
);

export default connectDB((req, res, DB_Models) => {
  const {
    query: { post_id },
  } = req;

  const { method } = req;
  if (!(method in handlers)) return res.json({ msg: "You can't do that" });

  return handlers[method](req, res, post_id, DB_Models);
});
