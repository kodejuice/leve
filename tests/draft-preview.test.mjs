import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeDraftSecret, verifyDraftSecret } from "../utils/draftPreview.js";

describe("draftPreview: secret generation & verification", () => {
  it("generates a deterministic 16-char hex secret per post", () => {
    const post = { id: 42, slug: "my-draft-essay" };
    const s1 = computeDraftSecret(post);
    const s2 = computeDraftSecret({ id: 42, slug: "my-draft-essay" });
    const other = computeDraftSecret({ id: 43, slug: "my-draft-essay" });

    assert.match(s1, /^[a-f0-9]{16}$/);
    assert.equal(s1, s2);
    assert.notEqual(s1, other);
  });

  it("verifies matching secrets and rejects mismatched or empty ones", () => {
    const post = { id: 7, slug: "information-theory" };
    const secret = computeDraftSecret(post);

    assert.equal(verifyDraftSecret(post, secret), true);
    assert.equal(verifyDraftSecret(post, `  ${secret}  `), true);
    assert.equal(verifyDraftSecret(post, "0000000000000000"), false);
    assert.equal(verifyDraftSecret(post, "short"), false);
    assert.equal(verifyDraftSecret(post, ""), false);
    assert.equal(verifyDraftSecret(null, secret), false);
  });
});
