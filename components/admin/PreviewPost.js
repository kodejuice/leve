/* eslint-disable react/no-danger */
import readingTime from "reading-time";
import { site_details as details } from "../../site_config";
import { getPostDate } from "../../utils/date";

export default function PreviewPost({ post, content }) {
  const htmlContent = content || "";
  const stripped = htmlContent.replace(/<[^>]+>/gi, "");
  const timeToRead = readingTime(stripped);

  const dateSource = post.pub_date || post.creation_date || new Date();
  const formattedDate = getPostDate(dateSource);
  const quoteObj = post.postquote || post.post_quote;

  return (
    <div className="page-wrapper post-page-wrapper preview-post-wrapper">
      <div className="page-container post-view-container">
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

            <h1 className="post-main-title">{post.title || "Untitled Post"}</h1>

            <div className="post-meta-byline">
              <span className="post-author-name">{details.name}</span>
              <span className="meta-sep">&bull;</span>
              <time className="post-pub-date">{formattedDate}</time>
              <span className="meta-sep">&bull;</span>
              <span className="post-read-time">{timeToRead.text}</span>
            </div>
          </header>

          {quoteObj && quoteObj.quote ? (
            <blockquote className="featured-post-quote">
              <p className="quote-text">&ldquo;{quoteObj.quote}&rdquo;</p>
              {quoteObj.author ? (
                <cite className="quote-cite">&mdash; {quoteObj.author}</cite>
              ) : null}
            </blockquote>
          ) : null}

          <div
            className="post-content"
            dangerouslySetInnerHTML={{ __html: htmlContent }}
          />
        </article>
      </div>
    </div>
  );
}
