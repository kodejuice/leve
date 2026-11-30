/* eslint-disable react/no-danger */
import { useEffect, useRef, useState } from "react";
import { format, formatDistanceToNow } from "date-fns";
import CommentAvatar from "./CommentAvatar";
import CommentComposer from "./CommentComposer";

function formatTimestamp(isoString) {
  if (!isoString) return { relative: "", absolute: "" };
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return { relative: "", absolute: "" };
  return {
    relative: formatDistanceToNow(date, { addSuffix: true }),
    absolute: format(date, "MMM d, yyyy"),
  };
}

function getMentionHandle(name) {
  const clean = String(name || "")
    .replace(/[[\]\n]/g, "")
    .trim();
  return clean ? `@[${clean}] ` : "";
}

export default function CommentItem({
  comment,
  slug,
  isAdmin = false,
  adminAvatarHash = "",
  participants = [],
  isReply = false,
  upvotedIds,
  onToggleUpvote,
  onRefresh,
  onAdminAction,
}) {
  const [replyOpen, setReplyOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editBody, setEditBody] = useState(comment.body || "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  const menuRef = useRef(null);

  useEffect(() => {
    setEditBody(comment.body || "");
  }, [comment.body]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const handleClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
        setConfirmDelete(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [menuOpen]);

  const { relative, absolute } = formatTimestamp(comment.created_at);
  const isUpvoted = Boolean(upvotedIds && upvotedIds.has(comment.id));
  const replyInitialText = isReply ? getMentionHandle(comment.author_name) : "";

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editBody.trim() || !onAdminAction) return;
    setBusy(true);
    const ok = await onAdminAction(comment.id, "edit", {
      body: editBody.trim(),
    });
    setBusy(false);
    if (ok) {
      setEditing(false);
    }
  };

  const handleMenuAction = async (action, payload = {}) => {
    if (!onAdminAction) return;
    setBusy(true);
    await onAdminAction(comment.id, action, payload);
    setBusy(false);
    setMenuOpen(false);
    setConfirmDelete(false);
  };

  return (
    <article
      id={`comment-${comment.id}`}
      className={`comment-item ${isReply ? "is-reply" : ""} ${
        comment.hidden ? "is-hidden-admin" : ""
      } ${comment.pinned ? "is-pinned" : ""}`}
    >
      <div className="comment-item-row">
        <CommentAvatar
          name={comment.author_name}
          avatarHash={comment.avatar_hash}
          isAuthor={comment.is_author}
          size={isReply ? 30 : 36}
        />

        <div className="comment-item-main">
          <header className="comment-meta-bar">
            <div className="comment-meta-left">
              <span className="comment-author-name">{comment.author_name}</span>
              {comment.is_author && (
                <span className="comment-author-badge">Author</span>
              )}
              {comment.pinned && (
                <span className="comment-pinned-badge">Pinned</span>
              )}
              {comment.hidden && (
                <span className="comment-hidden-badge">Hidden</span>
              )}
            </div>

            <div className="comment-meta-right">
              <time
                className="comment-time"
                dateTime={comment.created_at}
                title={absolute}
              >
                {relative}
                {absolute ? ` · ${absolute}` : ""}
              </time>

              {isAdmin && (
                <div className="comment-admin-menu" ref={menuRef}>
                  <button
                    type="button"
                    className="comment-menu-trigger"
                    aria-label="Moderate comment"
                    aria-expanded={menuOpen}
                    onClick={() => {
                      setMenuOpen((v) => !v);
                      setConfirmDelete(false);
                    }}
                  >
                    &hellip;
                  </button>

                  {menuOpen && (
                    <div className="comment-menu-dropdown" role="menu">
                      <button
                        type="button"
                        role="menuitem"
                        disabled={busy}
                        onClick={() => {
                          setEditing(true);
                          setMenuOpen(false);
                        }}
                      >
                        Edit
                      </button>
                      {!isReply && (
                        <button
                          type="button"
                          role="menuitem"
                          disabled={busy}
                          onClick={() =>
                            handleMenuAction("pin", { pinned: !comment.pinned })
                          }
                        >
                          {comment.pinned ? "Unpin" : "Pin to top"}
                        </button>
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        disabled={busy}
                        onClick={() =>
                          handleMenuAction("hide", { hidden: !comment.hidden })
                        }
                      >
                        {comment.hidden ? "Unhide (Approve)" : "Hide"}
                      </button>
                      {!confirmDelete ? (
                        <button
                          type="button"
                          role="menuitem"
                          className="is-danger"
                          disabled={busy}
                          onClick={() => setConfirmDelete(true)}
                        >
                          Delete
                        </button>
                      ) : (
                        <button
                          type="button"
                          role="menuitem"
                          className="is-danger is-confirm"
                          disabled={busy}
                          onClick={() => handleMenuAction("delete")}
                        >
                          Confirm Delete
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </header>

          {editing ? (
            <form className="comment-edit-form" onSubmit={handleSaveEdit}>
              <textarea
                className="comment-textarea"
                rows={3}
                maxLength={2000}
                value={editBody}
                onChange={(e) => setEditBody(e.target.value)}
                disabled={busy}
              />
              <div className="comment-edit-actions">
                <button
                  type="button"
                  className="comment-cancel-btn"
                  onClick={() => {
                    setEditing(false);
                    setEditBody(comment.body || "");
                  }}
                  disabled={busy}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="comment-submit-btn"
                  disabled={busy}
                >
                  {busy ? "Saving..." : "Save Edit"}
                </button>
              </div>
            </form>
          ) : (
            <div
              className="comment-body"
              dangerouslySetInnerHTML={{ __html: comment.body_html }}
            />
          )}

          <footer className="comment-actions-bar">
            <button
              type="button"
              className={`comment-upvote-btn ${isUpvoted ? "is-active" : ""}`}
              onClick={() => onToggleUpvote && onToggleUpvote(comment.id)}
              aria-pressed={isUpvoted}
              title={isUpvoted ? "Remove upvote" : "Upvote comment"}
            >
              <span className="comment-upvote-arrow" aria-hidden="true">
                &#9650;
              </span>
              <span>{comment.upvotes || 0}</span>
            </button>

            <button
              type="button"
              className="comment-reply-btn"
              onClick={() => setReplyOpen((v) => !v)}
            >
              {replyOpen ? "Close" : "Reply"}
            </button>
          </footer>

          {replyOpen && (
            <div className="comment-inline-reply">
              <CommentComposer
                slug={slug}
                parentId={comment.id}
                initialBody={replyInitialText}
                isAdmin={isAdmin}
                adminAvatarHash={adminAvatarHash}
                participants={participants}
                placeholder={`Reply to ${comment.author_name}...`}
                submitLabel="Post Reply"
                compact
                onCancel={() => setReplyOpen(false)}
                onSuccess={() => {
                  setReplyOpen(false);
                  if (onRefresh) onRefresh();
                }}
              />
            </div>
          )}
        </div>
      </div>

      {!isReply && comment.replies && comment.replies.length > 0 && (
        <div className="comment-replies-list">
          {comment.replies.map((reply) => (
            <CommentItem
              key={reply.id}
              comment={reply}
              slug={slug}
              isAdmin={isAdmin}
              adminAvatarHash={adminAvatarHash}
              participants={participants}
              isReply
              upvotedIds={upvotedIds}
              onToggleUpvote={onToggleUpvote}
              onRefresh={onRefresh}
              onAdminAction={onAdminAction}
            />
          ))}
        </div>
      )}
    </article>
  );
}
