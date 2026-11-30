import { muteCommentNotifications } from "../../../database/comments";
import { verifyUnsubscribeToken } from "../../../utils/commentNotifications";

function renderConfirmationHtml({ title, message }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #faf7f2;
      color: #1c1a17;
      font-family: Georgia, serif;
      padding: 24px;
    }
    .card {
      max-width: 460px;
      background: #f4f0e8;
      border: 1px solid #e2dbce;
      border-radius: 10px;
      padding: 28px 32px;
      text-align: center;
    }
    h1 {
      margin: 0 0 12px;
      font-size: 1.45rem;
      font-weight: 600;
    }
    p {
      margin: 0 0 20px;
      font-family: -apple-system, sans-serif;
      font-size: 0.95rem;
      line-height: 1.6;
      color: #58534b;
    }
    a {
      color: #9e472a;
      font-family: -apple-system, sans-serif;
      font-size: 0.9rem;
      text-decoration: underline;
    }
  </style>
</head>
<body>
  <div class="card">
    <h1>${title}</h1>
    <p>${message}</p>
    <a href="/">Return to site</a>
  </div>
</body>
</html>`;
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).send("Method not allowed");
  }

  const token = Array.isArray(req.query.token)
    ? req.query.token[0]
    : req.query.token;
  const payload = verifyUnsubscribeToken(token);

  res.setHeader("Content-Type", "text/html; charset=utf-8");

  if (!payload) {
    return res.status(400).send(
      renderConfirmationHtml({
        title: "Invalid or expired link",
        message:
          "This unsubscribe link is no longer valid. If you still receive unwanted emails, please reply directly to let us know.",
      })
    );
  }

  try {
    await muteCommentNotifications(payload.email, payload.slug);
    return res.status(200).send(
      renderConfirmationHtml({
        title: "Notifications muted",
        message:
          "You have been unsubscribed from reply and mention notifications for this discussion thread.",
      })
    );
  } catch (err) {
    return res.status(500).send(
      renderConfirmationHtml({
        title: "Something went wrong",
        message:
          "Could not update your preference right now. Please try again.",
      })
    );
  }
}
