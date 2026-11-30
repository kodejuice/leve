import { useState } from "react";

const ARCHIVAL_TONES = [
  { bg: "#e8dfd2", fg: "#5c4a38" },
  { bg: "#dde4df", fg: "#385245" },
  { bg: "#dfe2ea", fg: "#3b4761" },
  { bg: "#eae0dd", fg: "#6c3f34" },
  { bg: "#e6e3d5", fg: "#575034" },
];

function getInitials(name) {
  const parts = String(name || "?")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getToneIndex(name) {
  const str = String(name || "");
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) % ARCHIVAL_TONES.length;
  }
  return Math.abs(hash);
}

export default function CommentAvatar({
  name,
  avatarHash,
  isAuthor = false,
  size = 36,
}) {
  const [imgFailed, setImgFailed] = useState(false);

  const showGravatar = Boolean(avatarHash) && !imgFailed;
  const tone = ARCHIVAL_TONES[getToneIndex(name)];

  if (showGravatar) {
    return (
      <span
        className={`comment-avatar ${isAuthor ? "is-author" : ""}`}
        style={{ width: size, height: size }}
      >
        <img
          src={`https://www.gravatar.com/avatar/${avatarHash}?s=${
            size * 2
          }&d=404`}
          alt={name || "Commenter"}
          width={size}
          height={size}
          loading="lazy"
          onError={() => setImgFailed(true)}
        />
      </span>
    );
  }

  return (
    <span
      className={`comment-avatar comment-avatar-monogram ${
        isAuthor ? "is-author" : ""
      }`}
      style={{
        width: size,
        height: size,
        ...(isAuthor ? {} : { backgroundColor: tone.bg, color: tone.fg }),
      }}
      aria-hidden="true"
    >
      {getInitials(name)}
    </span>
  );
}
