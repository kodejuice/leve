import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import CommentComposer from "./CommentComposer";
import CommentItem from "./CommentItem";

const UPVOTE_STORAGE_KEY = "leve_upvoted_comments_v1";

const fetcher = (url) => fetch(url).then((r) => r.json());

function loadUpvotedSet() {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(UPVOTE_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.map(Number) : []);
  } catch (e) {
    return new Set();
  }
}

function persistUpvotedSet(set) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      UPVOTE_STORAGE_KEY,
      JSON.stringify(Array.from(set))
    );
  } catch (e) {
    // ignore storage errors
  }
}

export function CommentCount({ slug, className = "" }) {
  const { data } = useSWR(
    slug ? `/api/comments/count/${encodeURIComponent(slug)}` : null,
    fetcher,
    { revalidateOnFocus: false }
  );

  const count = data?.count ?? 0;
  return (
    <span className={className}>
      {count} {count === 1 ? "comment" : "comments"}
    </span>
  );
}

export default function CommentSection({ slug, allowComments = true }) {
  const [showComments, setShowComments] = useState(true);
  const [upvotedIds, setUpvotedIds] = useState(() => new Set());

  const apiUrl = slug ? `/api/comments/${encodeURIComponent(slug)}` : null;
  const { data, error, mutate } = useSWR(apiUrl, fetcher, {
    revalidateOnFocus: false,
  });

  useEffect(() => {
    setUpvotedIds(loadUpvotedSet());
  }, []);

  const comments = useMemo(() => data?.comments || [], [data]);
  const count = data?.count ?? 0;
  const isAdmin = Boolean(data?.isAdmin);
  const adminAvatarHash = data?.adminAvatarHash || "";
  const isLoading = !data && !error;

  const participants = useMemo(() => {
    const map = new Map();
    const visit = (list) => {
      list.forEach((c) => {
        const key = String(c.author_name || "")
          .trim()
          .toLowerCase();
        if (key && !map.has(key)) {
          map.set(key, {
            author_name: c.author_name,
            avatar_hash: c.avatar_hash || "",
            is_author: Boolean(c.is_author),
          });
        }
        if (c.replies?.length) visit(c.replies);
      });
    };
    visit(comments);
    return Array.from(map.values());
  }, [comments]);

  const handleToggleUpvote = async (commentId) => {
    const alreadyUpvoted = upvotedIds.has(commentId);
    const action = alreadyUpvoted ? "remove" : "add";

    const nextSet = new Set(upvotedIds);
    if (alreadyUpvoted) {
      nextSet.delete(commentId);
    } else {
      nextSet.add(commentId);
    }
    setUpvotedIds(nextSet);
    persistUpvotedSet(nextSet);

    // Optimistic update on SWR cache
    const delta = alreadyUpvoted ? -1 : 1;
    mutate(
      (prev) => {
        if (!prev?.comments) return prev;
        const patchList = (list) =>
          list.map((c) => ({
            ...c,
            upvotes:
              c.id === commentId
                ? Math.max(0, (c.upvotes || 0) + delta)
                : c.upvotes,
            replies: c.replies ? patchList(c.replies) : [],
          }));
        return { ...prev, comments: patchList(prev.comments) };
      },
      { revalidate: false }
    );

    try {
      await fetch(`/api/comments/item/${commentId}/upvote`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
    } catch (e) {
      mutate();
    }
  };

  const handleAdminAction = async (commentId, action, payload = {}) => {
    try {
      if (action === "delete") {
        const res = await fetch(`/api/comments/item/${commentId}`, {
          method: "DELETE",
        });
        if (res.ok) {
          mutate();
          return true;
        }
        return false;
      }

      const res = await fetch(`/api/comments/item/${commentId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        mutate();
        return true;
      }
      return false;
    } catch (e) {
      return false;
    }
  };

  if (!allowComments) {
    return (
      <div className="comments-section">
        <p className="comments-disabled">
          Comments are disabled for this post.
        </p>
      </div>
    );
  }

  return (
    <section className="comments-section" aria-label="Discussion">
      <div className="comments-section-header">
        <div className="comments-title-group">
          <h2 className="comments-heading">Discussion</h2>
          {!isLoading && <span className="comments-count-pill">{count}</span>}
        </div>

        {count > 0 && (
          <button
            type="button"
            className="comments-toggle-btn"
            onClick={() => setShowComments((v) => !v)}
            aria-expanded={showComments}
          >
            {showComments
              ? `Hide ${count} ${count === 1 ? "Comment" : "Comments"}`
              : `Show ${count} ${count === 1 ? "Comment" : "Comments"}`}
          </button>
        )}
      </div>

      <CommentComposer
        slug={slug}
        isAdmin={isAdmin}
        adminAvatarHash={adminAvatarHash}
        participants={participants}
        onSuccess={() => {
          setShowComments(true);
          mutate();
        }}
      />

      {isLoading && (
        <p className="comments-status-note">Loading discussion...</p>
      )}

      {error && (
        <p className="comments-status-note">
          Could not load comments right now.
        </p>
      )}

      {!isLoading && !error && count === 0 && (
        <p className="comments-empty-note">
          No comments yet. Be the first to share your thoughts.
        </p>
      )}

      {!isLoading && showComments && comments.length > 0 && (
        <div className="comments-list">
          {comments.map((comment) => (
            <CommentItem
              key={comment.id}
              comment={comment}
              slug={slug}
              isAdmin={isAdmin}
              adminAvatarHash={adminAvatarHash}
              participants={participants}
              upvotedIds={upvotedIds}
              onToggleUpvote={handleToggleUpvote}
              onRefresh={() => mutate()}
              onAdminAction={handleAdminAction}
            />
          ))}
        </div>
      )}
    </section>
  );
}
