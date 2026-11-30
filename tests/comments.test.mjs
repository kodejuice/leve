import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  renderCommentMarkdown,
  extractMentions,
  computeAvatarHash,
  validateCommentInput,
  formatCommentForClient,
  buildCommentTree,
} from "../utils/commentMarkdown.js";
import {
  resolveNotificationRecipients,
  signUnsubscribeToken,
  verifyUnsubscribeToken,
} from "../utils/commentNotifications.js";
import {
  decodeSignedVotes,
  encodeSignedVotes,
  verifySameOrigin,
} from "../utils/commentSecurity.js";

describe("commentMarkdown: rendering & XSS protection", () => {
  it("renders bold, italic, underline, strikethrough, inline code, links, images, and line breaks", () => {
    const html = renderCommentMarkdown(
      "**Bold** *italic* ++underlined++ ~~struck~~ `const x = 1` [site](https://example.com) ![chart](https://example.com/a.png)\nSecond line"
    );
    assert.match(html, /<strong>Bold<\/strong>/);
    assert.match(html, /<em>italic<\/em>/);
    assert.match(html, /<u>underlined<\/u>/);
    assert.match(html, /<s>struck<\/s>/);
    assert.match(html, /<code>const x = 1<\/code>/);
    assert.match(
      html,
      /<a href="https:\/\/example\.com" target="_blank" rel="noopener noreferrer nofollow ugc">site<\/a>/
    );
    assert.match(
      html,
      /<img src="https:\/\/example\.com\/a\.png" alt="chart" loading="lazy" referrerpolicy="no-referrer" class="comment-image">/
    );
    assert.match(html, /<br>/);
  });

  it("neutralizes raw HTML and script injection", () => {
    const html = renderCommentMarkdown(
      '<script>alert("xss")</script><img src=x onerror=alert(1)>'
    );
    assert.doesNotMatch(html, /<script>/i);
    assert.doesNotMatch(html, /<img/i);
    assert.match(html, /&lt;script&gt;/);
  });

  it("blocks javascript: and data: links and image URLs", () => {
    const html = renderCommentMarkdown(
      "[bad](javascript:alert(1)) ![badimg](javascript:alert(1)) ![badimg2](data:image/svg+xml,<svg/>)"
    );
    assert.doesNotMatch(html, /<a\s+href="javascript:/i);
    assert.doesNotMatch(html, /<img\s+src="javascript:/i);
    assert.doesNotMatch(html, /<img\s+src="data:/i);
  });

  it("disables headings in comments", () => {
    const html = renderCommentMarkdown("# Big Heading");
    assert.doesNotMatch(html, /<h1>/i);
  });

  it("highlights @[Full Name] and @SingleName mentions without touching inline code", () => {
    const html = renderCommentMarkdown(
      "Hey @[Sochima Biereagu] and @Alice check `@decorator` please"
    );
    assert.match(
      html,
      /<span class="comment-mention">@Sochima Biereagu<\/span>/
    );
    assert.match(html, /<span class="comment-mention">@Alice<\/span>/);
    assert.match(html, /<code>@decorator<\/code>/);
  });
});

describe("commentMarkdown: mentions & Gravatar hash", () => {
  it("extracts unique lowercase mentions and ignores code blocks", () => {
    const mentions = extractMentions(
      "Thanks @Sochima and @alice! Also @sochima again. `@ignored` ```\n@alsoIgnored\n```"
    );
    assert.deepEqual(mentions, ["sochima", "alice"]);
  });

  it("computes deterministic lowercase SHA-256 Gravatar hash", () => {
    const h1 = computeAvatarHash("  User@Example.COM ");
    const h2 = computeAvatarHash("user@example.com");
    assert.equal(h1, h2);
    assert.equal(h1.length, 64);
    assert.equal(computeAvatarHash(""), "");
  });
});

describe("commentMarkdown: input validation", () => {
  it("flags non-empty honeypot as spam", () => {
    const res = validateCommentInput({
      author_name: "Bot",
      body: "Buy crypto",
      website: "https://spam.example",
    });
    assert.equal(res.valid, false);
    assert.equal(res.spam, true);
  });

  it("rejects empty name, empty body, oversized body, and malformed email", () => {
    const empty = validateCommentInput({ author_name: "", body: "" });
    assert.equal(empty.valid, false);
    assert.equal(empty.errors.length, 2);

    const badEmail = validateCommentInput({
      author_name: "Jane",
      author_email: "not-an-email",
      body: "Great essay!",
    });
    assert.equal(badEmail.valid, false);
    assert.match(badEmail.errors[0], /valid email/i);

    const longBody = validateCommentInput({
      author_name: "Jane",
      body: "a".repeat(2001),
    });
    assert.equal(longBody.valid, false);
  });

  it("accepts valid guest and admin submissions", () => {
    const ok = validateCommentInput({
      author_name: "Ada",
      author_email: "ada@example.com",
      body: "Loved the **Shannon** framing!",
      notify_replies: true,
    });
    assert.equal(ok.valid, true);
    assert.equal(ok.cleaned.author_name, "Ada");
    assert.equal(ok.cleaned.author_email, "ada@example.com");
    assert.match(ok.cleaned.body_html, /<strong>Shannon<\/strong>/);

    const adminOk = validateCommentInput({
      author_name: "",
      body: "Thanks for reading!",
      isAdmin: true,
      defaultAuthorName: "Sochima Biereagu",
    });
    assert.equal(adminOk.valid, true);
    assert.equal(adminOk.cleaned.author_name, "Sochima Biereagu");
  });
});

describe("commentMarkdown: privacy formatting & threading", () => {
  it("never leaks author_email or ip_hash in formatted comment payload", () => {
    const formatted = formatCommentForClient(
      {
        id: 1,
        article_slug: "hello",
        parent_id: null,
        author_name: "Ada",
        author_email: "ada@example.com",
        ip_hash: "secret-hash",
        is_author: false,
        body: "Hi",
        body_html: "<p>Hi</p>",
        upvotes: 2,
        pinned: false,
        hidden: false,
        created_at: new Date("2026-11-30T08:00:00Z"),
        updated_at: new Date("2026-11-30T08:00:00Z"),
      },
      { fallbackAuthorEmail: "sochima@example.com" }
    );

    assert.equal("author_email" in formatted, false);
    assert.equal("ip_hash" in formatted, false);
    assert.equal(formatted.avatar_hash, computeAvatarHash("ada@example.com"));
  });

  it("sorts pinned first, newest next, replies chronologically, and filters hidden for guests", () => {
    const rows = [
      {
        id: 1,
        article_slug: "a",
        parent_id: null,
        author_name: "Old",
        body: "old",
        body_html: "<p>old</p>",
        pinned: false,
        hidden: false,
        created_at: "2026-11-28T00:00:00Z",
        updated_at: "2026-11-28T00:00:00Z",
      },
      {
        id: 2,
        article_slug: "a",
        parent_id: null,
        author_name: "Pinned",
        body: "pin",
        body_html: "<p>pin</p>",
        pinned: true,
        hidden: false,
        created_at: "2026-11-27T00:00:00Z",
        updated_at: "2026-11-27T00:00:00Z",
      },
      {
        id: 3,
        article_slug: "a",
        parent_id: null,
        author_name: "Hidden",
        body: "spam",
        body_html: "<p>spam</p>",
        pinned: false,
        hidden: true,
        created_at: "2026-11-29T00:00:00Z",
        updated_at: "2026-11-29T00:00:00Z",
      },
      {
        id: 4,
        article_slug: "a",
        parent_id: 1,
        author_name: "Reply2",
        body: "r2",
        body_html: "<p>r2</p>",
        pinned: false,
        hidden: false,
        created_at: "2026-11-28T05:00:00Z",
        updated_at: "2026-11-28T05:00:00Z",
      },
      {
        id: 5,
        article_slug: "a",
        parent_id: 1,
        author_name: "Reply1",
        body: "r1",
        body_html: "<p>r1</p>",
        pinned: false,
        hidden: false,
        created_at: "2026-11-28T02:00:00Z",
        updated_at: "2026-11-28T02:00:00Z",
      },
    ];

    const guestView = buildCommentTree(rows, { isAdmin: false });
    assert.equal(guestView.count, 4);
    assert.deepEqual(
      guestView.comments.map((c) => c.id),
      [2, 1]
    );
    assert.deepEqual(
      guestView.comments[1].replies.map((r) => r.id),
      [5, 4]
    );

    const adminView = buildCommentTree(rows, { isAdmin: true });
    assert.equal(adminView.count, 5);
    assert.deepEqual(
      adminView.comments.map((c) => c.id),
      [2, 3, 1]
    );
  });
});

describe("commentNotifications: recipients & signed unsubscribe tokens", () => {
  it("deduplicates reply, @mention, and author notifications without self-notifying", () => {
    const recipients = resolveNotificationRecipients({
      newComment: {
        author_name: "Bob",
        author_email: "bob@example.com",
        is_author: false,
        body: "Thanks @Alice and @Charlie and @Bob!",
      },
      parentComment: {
        author_name: "Alice",
        author_email: "alice@example.com",
        notify_replies: true,
      },
      threadCommenters: [
        {
          author_name: "Alice",
          author_email: "ALICE@example.com",
          notify_replies: true,
        },
        {
          author_name: "Charlie Smith",
          author_email: "charlie@example.com",
          notify_replies: true,
        },
        {
          author_name: "Muted",
          author_email: "muted@example.com",
          notify_replies: false,
        },
      ],
      siteAuthorEmail: "sochima@example.com",
    });

    assert.deepEqual(recipients, [
      { email: "alice@example.com", name: "Alice", reason: "reply" },
      {
        email: "charlie@example.com",
        name: "Charlie Smith",
        reason: "mention",
      },
      { email: "sochima@example.com", name: "Author", reason: "author" },
    ]);
  });

  it("signs and verifies unsubscribe tokens and rejects tampered tokens", () => {
    const token = signUnsubscribeToken({
      email: "Alice@Example.com",
      slug: "my-post",
    });
    const verified = verifyUnsubscribeToken(token);
    assert.deepEqual(verified, {
      email: "alice@example.com",
      slug: "my-post",
    });

    assert.equal(verifyUnsubscribeToken(`${token}tampered`), null);
    assert.equal(verifyUnsubscribeToken(""), null);
  });
});

describe("commentNotifications: full-name disambiguation", () => {
  it("disambiguates two users with the same first name via @[Full Name]", () => {
    const recipients = resolveNotificationRecipients({
      newComment: {
        author_name: "Sochima Biereagu",
        author_email: "sochima@example.com",
        is_author: true,
        body: "Great point @[John Smith]!",
      },
      threadCommenters: [
        {
          author_name: "John Doe",
          author_email: "johndoe@example.com",
          notify_replies: true,
        },
        {
          author_name: "John Smith",
          author_email: "johnsmith@example.com",
          notify_replies: true,
        },
      ],
      siteAuthorEmail: "sochima@example.com",
    });

    assert.deepEqual(recipients, [
      {
        email: "johnsmith@example.com",
        name: "John Smith",
        reason: "mention",
      },
    ]);
  });
});

describe("security hardening: abuse cases", () => {
  it("blocks guests from impersonating the site author name or email", () => {
    const fakeName = validateCommentInput({
      author_name: "Sochima Biereagu",
      body: "Trust me I am the author",
      isAdmin: false,
      reservedAuthorName: "Sochima Biereagu",
      reservedAuthorEmail: "sochima.eb@gmail.com",
    });
    assert.equal(fakeName.valid, false);
    assert.match(fakeName.errors[0], /reserved/i);

    const fakeEmail = validateCommentInput({
      author_name: "Imposter",
      author_email: "SOCHIMA.EB@gmail.com",
      body: "Trying to steal author gravatar",
      isAdmin: false,
      reservedAuthorName: "Sochima Biereagu",
      reservedAuthorEmail: "sochima.eb@gmail.com",
    });
    assert.equal(fakeEmail.valid, false);

    const realAdmin = validateCommentInput({
      author_name: "Sochima Biereagu",
      body: "Actual author reply",
      isAdmin: true,
      reservedAuthorName: "Sochima Biereagu",
      reservedAuthorEmail: "sochima.eb@gmail.com",
    });
    assert.equal(realAdmin.valid, true);
  });

  it("blocks private/loopback/metadata URLs and caps images at 3 per comment", () => {
    const ssrf = renderCommentMarkdown(
      "[meta](http://169.254.169.254/latest) ![local](http://127.0.0.1:8080/a.png) ![lan](http://192.168.1.1/x.png)"
    );
    assert.doesNotMatch(ssrf, /<a\s+href="http:\/\/169\.254/);
    assert.doesNotMatch(ssrf, /<img\s+src="http:\/\/127\.0\.0\.1/);
    assert.doesNotMatch(ssrf, /<img\s+src="http:\/\/192\.168/);

    const fiveImages = renderCommentMarkdown(
      [1, 2, 3, 4, 5]
        .map((n) => `![img${n}](https://example.com/${n}.png)`)
        .join(" ")
    );
    const imgTags = fiveImages.match(/<img\s/g) || [];
    assert.equal(imgTags.length, 3);
  });

  it("strips control and bidi spoofing characters from name and body", () => {
    const res = validateCommentInput({
      author_name: "Ada\u202ELovelace\r\nInjected",
      body: "Hello\u0000\u202Eworld",
    });
    assert.equal(res.valid, true);
    assert.equal(res.cleaned.author_name, "AdaLovelaceInjected");
    assert.equal(res.cleaned.body, "Helloworld");
  });

  it("caps notification recipients at 5 to prevent mention-bombing", () => {
    const commenters = Array.from({ length: 12 }, (_, i) => ({
      author_name: `User${i}`,
      author_email: `user${i}@example.com`,
      notify_replies: true,
    }));
    const body = commenters.map((c) => `@[${c.author_name}]`).join(" ");
    const recipients = resolveNotificationRecipients({
      newComment: {
        author_name: "Spammer",
        author_email: "spammer@example.com",
        is_author: false,
        body,
      },
      threadCommenters: commenters,
      siteAuthorEmail: "sochima@example.com",
    });
    assert.equal(recipients.length, 5);
  });

  it("signs and verifies HMAC vote cookies and rejects tampering", () => {
    const encoded = encodeSignedVotes([12, 45, 12]);
    const decoded = decodeSignedVotes(encoded);
    assert.deepEqual(Array.from(decoded), [12, 45]);

    // Tamper with payload
    const [, sig] = encoded.split(".");
    const forgedPayload = Buffer.from(JSON.stringify([999]), "utf8").toString(
      "base64url"
    );
    assert.equal(decodeSignedVotes(`${forgedPayload}.${sig}`).size, 0);
    assert.equal(decodeSignedVotes("invalid").size, 0);
  });

  it("enforces same-origin CSRF checks on mutating requests", () => {
    assert.equal(
      verifySameOrigin({
        headers: {
          host: "sochimab.vercel.app",
          origin: "https://sochimab.vercel.app",
        },
      }),
      true
    );
    assert.equal(
      verifySameOrigin({
        headers: {
          host: "sochimab.vercel.app",
          origin: "https://evil-attacker.example",
        },
      }),
      false
    );
    assert.equal(
      verifySameOrigin({
        headers: {
          host: "sochimab.vercel.app",
          "sec-fetch-site": "cross-site",
        },
      }),
      false
    );
  });
});
