/* eslint-disable no-bitwise */
/* eslint-disable react/no-danger */
/* eslint-disable no-nested-ternary */
/* eslint-disable no-use-before-define */
import { useEffect, useState } from "react";

import Link from "next/link";
import Head from "next/head";
import fetch from "node-fetch";
import { useRouter } from "next/router";
import ProgressBar from "react-scroll-progress-bar";

import readingTime from "reading-time";
import { extend, isEmpty } from "lodash";
import { parseCookies, setCookie } from "nookies";
import HRNumbers from "human-readable-numbers";
import "highlight.js/styles/github.css";

import Toggle from "../components/home/Toggle";
import { Page, sitePages } from "../components/pages/list";
import { getBookShelves } from "../utils/goodreads";
import { getBestMatch } from "../utils/string-similarity";
import { WordCount } from "../utils/index";
import {
  getPost,
  getPosts,
  getPostsByTopic,
  getTopics,
} from "../database/functions";
import { site_details as details } from "../site_config";
import SignupForm from "../components/home/SignupForm";
import { getISOString, getPostDate } from "../utils/date";
import GoBack from "../components/GoBack";
import CommentSection from "../components/comments/CommentSection";

import PageNotFound from "../components/PageNotFound";

// DEBUG
// global.log = (...x) => console.log(...x)
// global.str = JSON.stringify;

function PostView(props) {
  const router = useRouter();

  const { id, host, scheme, corrections, isDraftLocked } = props;
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [draftPost, setDraftPost] = useState(null);
  const [liveStats, setLiveStats] = useState(null);
  const [draftStatus, setDraftStatus] = useState(
    isDraftLocked ? "loading" : "ready"
  );

  useEffect(() => {
    setIsLoggedIn(Boolean(parseCookies(null).__token));
  }, []);

  useEffect(() => {
    if (!isDraftLocked) {
      setDraftPost(null);
      setDraftStatus("ready");
      return;
    }
    if (!router.isReady) return;

    const hasAdminToken = Boolean(parseCookies(null).__token);
    const draftParam =
      typeof router.query.draft === "string" ? router.query.draft.trim() : "";

    if (!hasAdminToken && !draftParam) {
      setDraftStatus("denied");
      return;
    }

    let cancelled = false;
    setDraftStatus("loading");

    const qs = new URLSearchParams({
      include: "allow_comments creation_date views",
      ...(draftParam ? { draft: draftParam } : {}),
    });

    fetch(`/api/post/${encodeURIComponent(id)}?${qs.toString()}`)
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (!data || data.error) {
          setDraftStatus("denied");
          return;
        }
        const dateSource = data.pub_date || data.creation_date;
        const formatted = {
          ...data,
          pub_date_iso: getISOString(dateSource),
          last_modified_iso: getISOString(data.last_modified),
          pub_date: dateSource ? getPostDate(dateSource) : "Unpublished",
          last_modified: data.last_modified
            ? getPostDate(data.last_modified)
            : null,
          topic: Array.isArray(data.topic) ? data.topic : [],
        };
        setDraftPost(formatted);
        setDraftStatus("ready");
      })
      .catch(() => {
        if (!cancelled) setDraftStatus("denied");
      });

    return () => {
      cancelled = true;
    };
  }, [isDraftLocked, id, router.isReady, router.query.draft]);

  let post = isDraftLocked ? draftPost : props.post;

  // Fetch admin-only unique_views immediately when signed in (without bumping views)
  useEffect(() => {
    if (!isLoggedIn || !post?.slug || post.draft) return undefined;
    let cancelled = false;
    fetch(
      `/api/post/${encodeURIComponent(
        post.slug
      )}?stats_only=1&include=views%20unique_views`
    )
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data && !data.error) {
          setLiveStats({
            views: Number(data.views || 0),
            unique_views:
              typeof data.unique_views === "number" ? data.unique_views : null,
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isLoggedIn, post?.slug, post?.draft]);

  // YouTube-style engaged view tracking (5s dwell time, 24h view cookie, 1y unique cookie)
  useEffect(() => {
    if (!post?.slug || post.draft) return undefined;
    const cookies = parseCookies(null);
    const hasViewCookie = Boolean(cookies[post.slug]);
    const hasUniqueCookie = Boolean(cookies[`uniq_${post.slug}`]);
    if (hasViewCookie && hasUniqueCookie) return undefined;

    const timer = setTimeout(() => {
      update_views(post.slug).then((data) => {
        if (!data) return;
        const nextCookies = parseCookies(null);
        if (!nextCookies[post.slug]) {
          setCookie(null, post.slug, "1", {
            path: "/",
            maxAge: 86400 /* 24 hours */,
            sameSite: "lax",
          });
        }
        if (!nextCookies[`uniq_${post.slug}`]) {
          setCookie(null, `uniq_${post.slug}`, "1", {
            path: "/",
            maxAge: 86400 * 365 /* 1 year */,
            sameSite: "lax",
          });
        }
        setLiveStats((prev) => ({
          views: typeof data.views === "number" ? data.views : prev?.views,
          unique_views:
            typeof data.unique_views === "number"
              ? data.unique_views
              : prev?.unique_views,
        }));
      });
    }, 5000);

    return () => clearTimeout(timer);
  }, [post?.slug, post?.draft]);

  // a site page?
  if (sitePages.has(id)) {
    return <>{Page[id](props)}</>;
  }

  // page not yet generated or authorized draft loading
  if (router.isFallback || (isDraftLocked && draftStatus === "loading")) {
    post = getPlaceholder(host);
  } else if (!post || (isDraftLocked && draftStatus === "denied")) {
    // no post data or unauthorized draft access
    return <PageNotFound id={id} corrections={corrections} />;
  }

  const site_url = post.is_loading ? "" : `${scheme}://${host}/`;
  const page_url = post.is_loading ? "" : `${scheme}://${host}/${post.slug}`;
  const post_keywords = isEmpty(post.topic.join())
    ? post.excerpt
    : post.topic.join(", ");
  const page_description = post.is_loading
    ? "Post doesn't exist"
    : `${post.excerpt}, By: ${post.author}`;

  const post_views =
    (typeof liveStats?.views === "number" ? liveStats.views : post.views) | 0;
  const post_unique_views =
    isLoggedIn && typeof liveStats?.unique_views === "number"
      ? liveStats.unique_views
      : null;

  const post_content = post.html_content;
  const stripped_content = post_content.replace(/<[^>]+>/gi, ""); // remove tags
  const timeToRead = readingTime(stripped_content);
  const words_in_post = WordCount(stripped_content);

  const hasCustomImage =
    Boolean(post.post_image) &&
    !/\/sb\.png(?:$|\?)/i.test(post.post_image) &&
    !/i\.ibb\.co\/gyYtF0f\/sb\.png/i.test(post.post_image);

  const ogParams = new URLSearchParams({
    title: post.title || details.name,
    topic: (Array.isArray(post.topic) && post.topic[0]) || "Essay",
    excerpt: post.excerpt || "",
    date: post.pub_date || "",
    readTime: timeToRead?.text || "",
  });

  const og_image_url = post.is_loading
    ? `${scheme}://${host}/og-image.png`
    : hasCustomImage
    ? post.post_image
    : `${scheme}://${host}/api/og?${ogParams.toString()}`;

  return (
    <>
      <ProgressBar bgcolor="#9e472a" height="3px" />

      <div className="page-wrapper post-page-wrapper">
        <Head>
          <title>
            {post.title} — {details.name}
          </title>
          <meta
            name="viewport"
            content="initial-scale=1.0, width=device-width"
          />
          <meta name="description" content={page_description} />
          <meta name="keywords" content={post_keywords} />

          {/*<!-- Open Graph / Facebook Meta Tags -->*/}
          <meta property="og:type" content="article" />
          <meta property="og:image" content={og_image_url} />
          {!hasCustomImage && (
            <>
              <meta property="og:image:width" content="1200" />
              <meta property="og:image:height" content="630" />
              <meta property="og:image:type" content="image/png" />
            </>
          )}
          <meta property="og:image:alt" content={post.title} />
          <meta property="og:title" content={post.title} />
          <meta property="og:url" content={page_url} />
          <meta property="og:description" content={page_description} />
          <meta property="og:site_name" content={details.name} />

          {/*<!-- Twitter Meta Tags -->*/}
          <meta name="twitter:creator" content={`@${details.handle.twitter}`} />
          <meta name="twitter:card" content="summary_large_image" />
          <meta property="twitter:domain" content={host} />
          <meta property="twitter:url" content={page_url} />
          <meta name="twitter:title" content={post.title} />
          <meta name="twitter:description" content={page_description} />
          <meta name="twitter:image" content={og_image_url} />

          {/* styling for katex */}
          <link
            rel="stylesheet"
            href="https://cdn.jsdelivr.net/npm/katex/dist/katex.min.css"
          />

          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: `{
  "@context": "https://schema.org",
  "@type": "BlogPosting",
  "headline": "${post.title}",
  "image": [
    "${post.post_image}",
    ],
  "wordCount": "${words_in_post}",
  "datePublished": "${post.pub_date_iso}",
  "dateModified": "${post.last_modified_iso}",
  "author": [{
      "@type": "Person",
      "name": "${post.author}",
      "url": "${site_url}"
    }]
}
`,
            }}
          />
        </Head>

        <div className="page-container post-view-container">
          {/* Post Top Bar: Breadcrumb + Author + Theme & Admin controls */}
          <div className="post-top-bar">
            <div className="post-top-left">
              <GoBack title="All Writing" />
            </div>

            <div className="post-top-right">
              {isLoggedIn && (
                <div className="admin-post-actions">
                  <Link href={`/admin/edit?slug=${post.slug}`}>
                    <a className="admin-btn" title="Edit Post">
                      Edit
                    </a>
                  </Link>
                  <Link href="/admin/edit">
                    <a className="admin-btn" title="New Post">
                      + New
                    </a>
                  </Link>
                </div>
              )}
              <Toggle />
            </div>
          </div>

          <article className="post-main-article">
            <header className="post-header">
              {post.draft ? (
                <div
                  className="post-draft-badge"
                  title="This post isn't published yet"
                >
                  DRAFT
                </div>
              ) : null}

              <h1 className="post-main-title">{post.title}</h1>

              <div className="post-meta-byline">
                <span className="post-author-name">{post.author}</span>
                <span className="meta-sep">&bull;</span>
                {!post.is_loading && (
                  <>
                    <time
                      dateTime={post.pub_date_iso}
                      className="post-pub-date"
                    >
                      {post.pub_date}
                    </time>
                    <span className="meta-sep">&bull;</span>
                    <span className="post-read-time">{timeToRead.text}</span>
                  </>
                )}
                {post_views ? (
                  <>
                    <span className="meta-sep">&bull;</span>
                    <span className="post-view-count">
                      {HRNumbers.toHumanString(post_views)} views
                    </span>
                    {post_unique_views !== null ? (
                      <>
                        <span className="meta-sep">&bull;</span>
                        <span
                          className="post-view-count"
                          title="Visible only to signed-in admins"
                        >
                          {HRNumbers.toHumanString(post_unique_views)} unique
                        </span>
                      </>
                    ) : null}
                  </>
                ) : null}
              </div>
            </header>

            {/* Featured Quote */}
            {post.post_quote != null ? (
              <blockquote className="featured-post-quote">
                <p className="quote-text">
                  &ldquo;{post.post_quote.quote}&rdquo;
                </p>
                <cite className="quote-cite">
                  &mdash; {post.post_quote.author}
                </cite>
              </blockquote>
            ) : null}

            {/* Post Content */}
            <div
              className="post-content"
              dangerouslySetInnerHTML={{
                __html: post_content,
              }}
            />

            {post.last_modified && post.last_modified !== post.pub_date && (
              <p className="post-updated-time">
                <em>Updated: {post.last_modified}</em>
              </p>
            )}

            {/* Post Footer & Next Article */}
            <footer className="post-article-footer">
              <div className="post-newsletter-box">
                <span className="newsletter-box-title">
                  Receive new essays in your inbox
                </span>
                <div className="post-newsletter-form">
                  <SignupForm />
                </div>
              </div>

              {!isEmpty(post.next_post) && (
                <div className="next-post-card">
                  <span className="next-post-label">Next Essay &rarr;</span>
                  <Link href="[...id].js" as={`/${post.next_post.slug}`}>
                    <a className="next-post-title">{post.next_post.title}</a>
                  </Link>
                </div>
              )}

              <div className="post-back-home">
                <Link href="/">
                  <a className="back-home-link">&larr; Return to Homepage</a>
                </Link>
              </div>
            </footer>

            {/* Comments */}
            <div className="post-comments-wrapper" id="comments">
              {post.is_loading ? null : (
                <CommentSection
                  slug={post.slug}
                  allowComments={Boolean(post.allow_comments)}
                />
              )}
            </div>
          </article>
        </div>
      </div>
    </>
  );
}

// this update the `views` property of a post
// in the database
async function update_views(slug) {
  if (!slug) return null;
  try {
    const res = await fetch(
      `/api/post/${encodeURIComponent(slug)}?include=views%20unique_views`
    );
    if (!res.ok) return null;
    const data = await res.json();
    return data && !data.error ? data : null;
  } catch (err) {
    return null;
  }
}

// placeholder data
// this will be used if the page isFallback
function getPlaceholder() {
  return {
    is_loading: true,
    topic: [],
    slug: "/",
    views: 0,
    draft: 0,
    // content: "![Loading...](icons/spinner.svg)",
    html_content: "<img src='icons/spinner.svg' alt='Loading...'/>",
    title: "Loading...",
    post_image: `https://tinyurl.com/y3x3hrzk`,
    author: details.name,
    author_email: details.email,
    pub_date: null,
    last_modified: null,
    pub_date_iso: "",
    last_modified_iso: "",
    allow_comments: false,
    post_quote: null, // {}
    next_post: null, // {}
  };
}

/////////////////////
// pre-render util //
////////////////////

// get routes that should be pre-rendered
export async function getStaticPaths() {
  // posts
  const data = (await getPosts(["slug", "topic"])) || [];

  // site pages
  const site_pages = Array.from(sitePages).map((p) => ({ slug: p }));

  // post topics
  const post_topics = (await getTopics()).map((topic) => ({
    slug: `topic/${topic.toLowerCase()}`,
  }));

  // collate
  const all = data.concat(site_pages).concat(post_topics);

  return {
    paths: all.map((post) => ({
      params: { id: post.slug.split("/") },
    })),

    fallback: true,
  };
}

// fetch Post information from database
export async function getStaticProps(ctx) {
  const params = ctx.params.id;
  const [path, id /* needed for multi-route pages */] = params;
  const [host, scheme] = [process.env.HOST, process.env.SCHEME];

  const props = {
    host,
    scheme,
    id: path,
    ga_track_code: process.env.GA_TRACK_CODE,
  };

  const staticProps = {
    // Cache articles and pages on the edge CDN for 1 hour (3600s)
    revalidate: 3600,
  };

  if (sitePages.has(path)) {
    props.paths = params;
    if (path === "readings") {
      props.readings = (await getBookShelves()) || {};
    }
    if (path === "archives") {
      props.archives = await getPosts(["title", "slug", "topic", "excerpt"]);
    }
    if (path === "topic") {
      props.posts = await getPostsByTopic(id);
    }
    // Readings and site pages cached for 1h (3600s)
    const pageRevalidate = 3600;
    return extend(
      { revalidate: pageRevalidate },
      {
        props: extend(props, {
          post: {},
        }),
      }
    );
  }

  // fetch post from DB
  const data = await getPost(path);
  if (data.error) {
    // no post with slug '${path}'
    return extend(staticProps, {
      props: extend(props, {
        corrections: await getBestMatch(path),
      }),
    });
  }

  // Never leak draft content into static public HTML; verified client-side via admin token or ?draft={secret}
  if (data.draft) {
    return extend(staticProps, {
      props: extend(props, {
        isDraftLocked: true,
        corrections: await getBestMatch(path),
      }),
    });
  }

  // preserve original date object
  data.pub_date_iso = getISOString(data.pub_date);
  data.last_modified_iso = getISOString(data.last_modified);

  // format date in post
  data.pub_date = getPostDate(data.pub_date);
  data.last_modified = getPostDate(data.last_modified);

  // remove markdown content and admin-only unique_views from public static HTML
  data.content = null;
  delete data.unique_views;

  return extend(staticProps, {
    props: extend(props, {
      post: data,
    }),
  });
}

export default PostView;
