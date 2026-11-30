/* eslint-disable react/no-danger */
import { useEffect, useMemo, useRef, useState } from "react";
import { renderCommentMarkdown } from "../../utils/commentMarkdownClient";
import { site_details as details } from "../../site_config";
import CommentAvatar from "./CommentAvatar";

const GUEST_STORAGE_KEY = "leve_comment_guest_v1";
const IDENTITY_EVENT = "leve-guest-identity-change";

function loadSavedGuest() {
  if (typeof window === "undefined") {
    return { name: "", email: "", notifyReplies: true, saved: false };
  }
  try {
    const raw = window.localStorage.getItem(GUEST_STORAGE_KEY);
    if (!raw) return { name: "", email: "", notifyReplies: true, saved: false };
    const parsed = JSON.parse(raw);
    const savedName = String(parsed?.name || "").trim();
    return {
      name: savedName,
      email: String(parsed?.email || "").trim(),
      notifyReplies:
        parsed?.notifyReplies === undefined
          ? true
          : Boolean(parsed.notifyReplies),
      saved: Boolean(savedName),
    };
  } catch (e) {
    return { name: "", email: "", notifyReplies: true, saved: false };
  }
}

function saveGuest(name, email, notifyReplies) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      GUEST_STORAGE_KEY,
      JSON.stringify({
        name: name.trim(),
        email: email.trim(),
        notifyReplies: Boolean(notifyReplies),
      })
    );
    window.dispatchEvent(new Event(IDENTITY_EVENT));
  } catch (e) {
    // ignore storage quota errors
  }
}

function clearSavedGuest() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(GUEST_STORAGE_KEY);
    window.dispatchEvent(new Event(IDENTITY_EVENT));
  } catch (e) {
    // ignore storage errors
  }
}

function getActiveMentionQuery(text, cursorPos) {
  const beforeCursor = text.slice(0, cursorPos);
  const match = beforeCursor.match(/(?:^|[\s(])@([^\s@[\]]{0,30})$/);
  if (!match) return null;
  const query = match[1];
  const atIndex = beforeCursor.lastIndexOf("@");
  return { query, atIndex };
}

export default function CommentComposer({
  slug,
  parentId = null,
  initialBody = "",
  isAdmin = false,
  adminAvatarHash = "",
  participants = [],
  placeholder = "Share a thought or question...",
  submitLabel = "Post Comment",
  compact = false,
  onSuccess,
  onCancel,
}) {
  const [body, setBody] = useState(initialBody);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [notifyReplies, setNotifyReplies] = useState(true);
  const [guestSaved, setGuestSaved] = useState(false);
  const [editingGuest, setEditingGuest] = useState(false);
  const [website, setWebsite] = useState(""); // honeypot
  const [tab, setTab] = useState("write");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  // @mention autocomplete state
  const [mentionState, setMentionState] = useState(null);
  const [mentionIdx, setMentionIdx] = useState(0);

  const textareaRef = useRef(null);

  useEffect(() => {
    const syncGuest = () => {
      if (isAdmin) return;
      const saved = loadSavedGuest();
      setName(saved.name);
      setEmail(saved.email);
      setNotifyReplies(saved.notifyReplies);
      setGuestSaved(saved.saved);
      if (!saved.saved) setEditingGuest(false);
    };

    syncGuest();
    window.addEventListener(IDENTITY_EVENT, syncGuest);
    return () => window.removeEventListener(IDENTITY_EVENT, syncGuest);
  }, [isAdmin]);

  useEffect(() => {
    if (compact && textareaRef.current) {
      textareaRef.current.focus();
      const len = textareaRef.current.value.length;
      textareaRef.current.setSelectionRange(len, len);
    }
  }, [compact]);

  const mentionMatches = useMemo(() => {
    if (!mentionState || participants.length === 0) return [];
    const q = mentionState.query.toLowerCase();
    return participants
      .filter((p) => p.author_name.toLowerCase().includes(q))
      .slice(0, 6);
  }, [mentionState, participants]);

  const updateMentionFromCursor = (text, cursorPos) => {
    const active = getActiveMentionQuery(text, cursorPos);
    setMentionState(active);
    setMentionIdx(0);
  };

  const insertMention = (participant) => {
    const el = textareaRef.current;
    if (!mentionState || !el) return;
    const cursorPos = el.selectionStart;
    const inserted = `@[${participant.author_name}] `;
    const nextValue =
      body.slice(0, mentionState.atIndex) + inserted + body.slice(cursorPos);

    setBody(nextValue);
    setMentionState(null);
    setMentionIdx(0);

    window.requestAnimationFrame(() => {
      const nextPos = mentionState.atIndex + inserted.length;
      el.focus();
      el.setSelectionRange(nextPos, nextPos);
    });
  };

  const handleTextareaChange = (e) => {
    const nextVal = e.target.value;
    setBody(nextVal);
    updateMentionFromCursor(nextVal, e.target.selectionStart);
  };

  const handleTextareaKeyDown = (e) => {
    if (mentionMatches.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setMentionIdx((idx) => (idx + 1) % mentionMatches.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setMentionIdx(
        (idx) => (idx - 1 + mentionMatches.length) % mentionMatches.length
      );
    } else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      insertMention(mentionMatches[mentionIdx] || mentionMatches[0]);
    } else if (e.key === "Escape") {
      setMentionState(null);
    }
  };

  const applyFormat = (before, after = "", fallbackText = "text") => {
    const el = textareaRef.current;
    if (!el) return;

    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = body.slice(start, end) || fallbackText;
    const nextValue =
      body.slice(0, start) + before + selected + after + body.slice(end);

    setBody(nextValue);
    setTab("write");
    setMentionState(null);

    window.requestAnimationFrame(() => {
      el.focus();
      const selStart = start + before.length;
      const selEnd = selStart + selected.length;
      el.setSelectionRange(selStart, selEnd);
    });
  };

  const handleLogoutGuest = () => {
    clearSavedGuest();
    setName("");
    setEmail("");
    setNotifyReplies(true);
    setGuestSaved(false);
    setEditingGuest(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    const trimmedBody = body.trim();
    const effectiveName = isAdmin ? details.name : name.trim();

    if (!effectiveName) {
      setError("Please enter your name.");
      setEditingGuest(true);
      return;
    }
    if (!trimmedBody) {
      setError("Please enter a comment.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/comments/${encodeURIComponent(slug)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          author_name: effectiveName,
          author_email: isAdmin ? "" : email.trim(),
          notify_replies: isAdmin ? true : notifyReplies,
          body: trimmedBody,
          parent_id: parentId,
          website,
        }),
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        setError(data.msg || "Could not post comment.");
        setSubmitting(false);
        return;
      }

      if (!isAdmin) {
        saveGuest(effectiveName, email, notifyReplies);
        setGuestSaved(true);
        setEditingGuest(false);
      }

      setBody("");
      setTab("write");
      setMentionState(null);
      setSubmitting(false);
      if (onSuccess) onSuccess(data.comment);
    } catch (err) {
      setError("Network error while posting. Please try again.");
      setSubmitting(false);
    }
  };

  const previewHtml = tab === "preview" ? renderCommentMarkdown(body) : "";
  const showGuestInputs = !isAdmin && (!guestSaved || editingGuest);

  return (
    <form
      className={`comment-composer ${compact ? "is-compact" : ""}`}
      onSubmit={handleSubmit}
      noValidate
    >
      {/* Hidden honeypot field for spam bots */}
      <div className="comment-honeypot" aria-hidden="true">
        <label htmlFor={`website-${parentId || "root"}`}>
          Website
          <input
            id={`website-${parentId || "root"}`}
            type="text"
            name="website"
            tabIndex={-1}
            autoComplete="off"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
          />
        </label>
      </div>

      {isAdmin && (
        <div className="comment-identity-bar">
          <div className="comment-identity-left">
            <CommentAvatar
              name={details.name}
              avatarHash={adminAvatarHash}
              isAuthor
              size={24}
            />
            <span>Commenting as</span>
            <strong>{details.name}</strong>
            <span className="comment-author-badge">Author</span>
          </div>
        </div>
      )}

      {!isAdmin && guestSaved && (
        <div className="comment-identity-bar">
          <div className="comment-identity-left">
            <CommentAvatar name={name} size={24} />
            <span>Commenting as</span>
            <strong>{name}</strong>
          </div>
          <div className="comment-identity-actions">
            <button
              type="button"
              className="comment-identity-btn"
              onClick={() => setEditingGuest((v) => !v)}
            >
              {editingGuest ? "Done" : "Edit"}
            </button>
            <button
              type="button"
              className="comment-identity-btn is-logout"
              onClick={handleLogoutGuest}
            >
              Log out
            </button>
          </div>
        </div>
      )}

      <div className="comment-editor-wrapper">
        {mentionMatches.length > 0 && tab === "write" && (
          <div className="comment-mention-menu" role="listbox">
            {mentionMatches.map((p, idx) => (
              <button
                key={`${p.author_name}-${p.avatar_hash || idx}`}
                type="button"
                role="option"
                aria-selected={idx === mentionIdx}
                className={`comment-mention-option ${
                  idx === mentionIdx ? "is-selected" : ""
                }`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  insertMention(p);
                }}
              >
                <CommentAvatar
                  name={p.author_name}
                  avatarHash={p.avatar_hash}
                  isAuthor={p.is_author}
                  size={22}
                />
                <span className="comment-mention-name">{p.author_name}</span>
                {p.is_author && (
                  <span className="comment-author-badge">Author</span>
                )}
              </button>
            ))}
          </div>
        )}

        <div className="comment-editor-box">
          {tab === "write" ? (
            <textarea
              ref={textareaRef}
              className="comment-textarea"
              rows={compact ? 3 : 4}
              maxLength={2000}
              placeholder={placeholder}
              value={body}
              onChange={handleTextareaChange}
              onKeyDown={handleTextareaKeyDown}
              onClick={(e) =>
                updateMentionFromCursor(e.target.value, e.target.selectionStart)
              }
              disabled={submitting}
            />
          ) : (
            <div className="comment-preview-pane comment-body">
              {previewHtml ? (
                <div dangerouslySetInnerHTML={{ __html: previewHtml }} />
              ) : (
                <p className="comment-preview-empty">Nothing to preview yet.</p>
              )}
            </div>
          )}

          <div className="comment-toolbar">
            <div className="comment-toolbar-actions">
              <button
                type="button"
                className="comment-tool-btn"
                title="Bold"
                aria-label="Bold"
                onClick={() => applyFormat("**", "**", "bold text")}
              >
                <strong>B</strong>
              </button>
              <button
                type="button"
                className="comment-tool-btn"
                title="Italic"
                aria-label="Italic"
                onClick={() => applyFormat("*", "*", "italic text")}
              >
                <em>I</em>
              </button>
              <button
                type="button"
                className="comment-tool-btn"
                title="Underline"
                aria-label="Underline"
                onClick={() => applyFormat("++", "++", "underlined text")}
              >
                <u>U</u>
              </button>
              <button
                type="button"
                className="comment-tool-btn"
                title="Strikethrough"
                aria-label="Strikethrough"
                onClick={() => applyFormat("~~", "~~", "strikethrough")}
              >
                <s>S</s>
              </button>
              <button
                type="button"
                className="comment-tool-btn comment-tool-mono"
                title="Inline code"
                aria-label="Inline code"
                onClick={() => applyFormat("`", "`", "code")}
              >
                &lt;/&gt;
              </button>
              <button
                type="button"
                className="comment-tool-btn"
                title="Insert link"
                aria-label="Insert link"
                onClick={() => applyFormat("[", "](https://)", "link text")}
              >
                Link
              </button>
              <button
                type="button"
                className="comment-tool-btn"
                title="Insert image URL"
                aria-label="Insert image URL"
                onClick={() =>
                  applyFormat("![", "](https://)", "image description")
                }
              >
                Img
              </button>
            </div>

            <div className="comment-toolbar-tabs">
              <button
                type="button"
                className={`comment-tab-btn ${tab === "write" ? "active" : ""}`}
                onClick={() => setTab("write")}
              >
                Write
              </button>
              <button
                type="button"
                className={`comment-tab-btn ${
                  tab === "preview" ? "active" : ""
                }`}
                onClick={() => setTab("preview")}
              >
                Preview
              </button>
            </div>
          </div>
        </div>
      </div>

      {showGuestInputs && (
        <>
          <div className="comment-guest-fields">
            <input
              type="text"
              className="comment-input"
              placeholder="Your name *"
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={submitting}
              required
            />
            <input
              type="email"
              className="comment-input"
              placeholder="Email (optional, for Gravatar & replies)"
              maxLength={120}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={submitting}
            />
          </div>

          {email.trim().length > 0 && (
            <label
              className="comment-notify-check"
              htmlFor={`notify-${parentId || "root"}`}
            >
              <input
                id={`notify-${parentId || "root"}`}
                type="checkbox"
                checked={notifyReplies}
                onChange={(e) => setNotifyReplies(e.target.checked)}
                disabled={submitting}
              />
              <span>
                Notify me by email when someone replies or mentions me
              </span>
            </label>
          )}
        </>
      )}

      {error && (
        <p className="comment-error-msg" role="alert">
          {error}
        </p>
      )}

      <div className="comment-composer-footer">
        <span className="comment-char-count">
          {body.length > 0
            ? `${body.length} / 2000`
            : "Markdown & @mentions supported"}
        </span>

        <div className="comment-submit-group">
          {onCancel && (
            <button
              type="button"
              className="comment-cancel-btn"
              onClick={onCancel}
              disabled={submitting}
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            className="comment-submit-btn"
            disabled={submitting}
          >
            {submitting ? "Posting..." : submitLabel}
          </button>
        </div>
      </div>
    </form>
  );
}
