import MarkdownIt from "markdown-it";

const SAFE_PROTOCOL_RE = /^https?:\/\//i;
const MAX_IMAGES_PER_COMMENT = 3;
const MAX_UNDERLINE_LENGTH = 300;
// Supports both @[Full Name] (from autocomplete / reply) and plain @SingleName
const BRACKET_MENTION_RE = /(^|[\s(])@\[([^\][\n]{1,60})\]/g;
const SIMPLE_MENTION_RE = /(^|[\s(])@([a-zA-Z0-9][a-zA-Z0-9._-]{0,39})\b/g;

function isPrivateOrLocalHostname(hostname) {
  const h = String(hostname || "")
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  if (!h) return true;
  if (
    h === "localhost" ||
    h === "::1" ||
    h === "0.0.0.0" ||
    h.endsWith(".local") ||
    h.endsWith(".internal")
  ) {
    return true;
  }
  // IPv4 private / loopback / link-local ranges
  if (/^127\./.test(h)) return true;
  if (/^10\./.test(h)) return true;
  if (/^192\.168\./.test(h)) return true;
  if (/^169\.254\./.test(h)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(h)) return true;
  return false;
}

export function isSafePublicUrl(rawUrl) {
  const trimmed = String(rawUrl || "").trim();
  if (!SAFE_PROTOCOL_RE.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    if (isPrivateOrLocalHostname(parsed.hostname)) {
      return false;
    }
    return true;
  } catch (e) {
    return false;
  }
}

// XSS-safe inline rule for ++underlined text++ -> <u>underlined text</u>
function underlinePlugin(md) {
  md.inline.ruler.after("emphasis", "comment_underline", (state, silent) => {
    const start = state.pos;
    const { src, posMax } = state;

    if (
      start + 4 >= posMax ||
      src.charCodeAt(start) !== 0x2b /* + */ ||
      src.charCodeAt(start + 1) !== 0x2b /* + */
    ) {
      return false;
    }

    const closeIdx = src.indexOf("++", start + 2);
    if (
      closeIdx === -1 ||
      closeIdx === start + 2 ||
      closeIdx - (start + 2) > MAX_UNDERLINE_LENGTH
    ) {
      return false;
    }

    const inner = src.slice(start + 2, closeIdx);
    if (!inner.trim()) return false;

    if (!silent) {
      const openToken = state.push("u_open", "u", 1);
      openToken.markup = "++";

      const prevMax = state.posMax;
      state.pos = start + 2;
      state.posMax = closeIdx;
      state.md.inline.tokenize(state);
      state.posMax = prevMax;

      const closeToken = state.push("u_close", "u", -1);
      closeToken.markup = "++";
    }

    state.pos = closeIdx + 2;
    return true;
  });
}

function createCommentMarkdownParser() {
  const md = new MarkdownIt({
    html: false,
    linkify: true,
    breaks: true,
    typographer: false,
  });

  // Restrict to lightweight, editorial comment formatting (keeps bold, italic, underline, strikethrough, code, links, images)
  md.disable([
    "heading",
    "lheading",
    "table",
    "hr",
    "html_block",
    "html_inline",
  ]);

  md.use(underlinePlugin);

  // Whitelist strictly public http:// and https:// URLs (blocks javascript:, data:, localhost, private IPs)
  md.validateLink = (url) => isSafePublicUrl(url);

  // Add safe target/rel attributes on all rendered links
  const defaultLinkOpen =
    md.renderer.rules.link_open ||
    ((tokens, idx, options, env, self) =>
      self.renderToken(tokens, idx, options));

  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    tokens[idx].attrSet("target", "_blank");
    tokens[idx].attrSet("rel", "noopener noreferrer nofollow ugc");
    return defaultLinkOpen(tokens, idx, options, env, self);
  };

  // Enforce image cap, no-referrer privacy, and bounded editorial styling class
  const defaultImageRule =
    md.renderer.rules.image ||
    ((tokens, idx, options, env, self) =>
      self.renderToken(tokens, idx, options));

  md.renderer.rules.image = (tokens, idx, options, env, self) => {
    const stateEnv = env || {};
    stateEnv.imageCount = (stateEnv.imageCount || 0) + 1;
    if (stateEnv.imageCount > MAX_IMAGES_PER_COMMENT) {
      const alt = md.utils.escapeHtml(tokens[idx].content || "image");
      return `[${alt}]`;
    }
    tokens[idx].attrSet("loading", "lazy");
    tokens[idx].attrSet("referrerpolicy", "no-referrer");
    tokens[idx].attrSet("class", "comment-image");
    return defaultImageRule(tokens, idx, options, stateEnv, self);
  };

  // Highlight @[Full Name] and @SingleName inside plain text tokens without touching code/links
  const defaultTextRule = md.renderer.rules.text;
  md.renderer.rules.text = (tokens, idx, options, env, self) => {
    const escaped = defaultTextRule
      ? defaultTextRule(tokens, idx, options, env, self)
      : md.utils.escapeHtml(tokens[idx].content);

    return escaped
      .replace(BRACKET_MENTION_RE, '$1<span class="comment-mention">@$2</span>')
      .replace(SIMPLE_MENTION_RE, '$1<span class="comment-mention">@$2</span>');
  };

  return md;
}

const commentMd = createCommentMarkdownParser();

export function renderCommentMarkdown(rawText) {
  const input = String(rawText || "").trim();
  if (!input) return "";
  return commentMd.render(input, { imageCount: 0 }).trim();
}

export function extractMentions(rawText) {
  const input = String(rawText || "");
  if (!input) return [];

  // Strip fenced and inline code blocks so @decorators in code aren't treated as mentions
  let withoutCode = input
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ");

  const seen = new Set();
  const mentions = [];

  // 1. Extract full-name bracket mentions: @[Sochima Biereagu]
  BRACKET_MENTION_RE.lastIndex = 0;
  withoutCode = withoutCode.replace(BRACKET_MENTION_RE, (full, lead, name) => {
    const normalized = String(name || "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      mentions.push(normalized);
    }
    return lead;
  });

  // 2. Extract plain single-word mentions: @Sochima
  SIMPLE_MENTION_RE.lastIndex = 0;
  let match = SIMPLE_MENTION_RE.exec(withoutCode);
  while (match !== null) {
    const handle = match[2].toLowerCase();
    if (!seen.has(handle)) {
      seen.add(handle);
      mentions.push(handle);
    }
    match = SIMPLE_MENTION_RE.exec(withoutCode);
  }
  SIMPLE_MENTION_RE.lastIndex = 0;

  return mentions;
}
