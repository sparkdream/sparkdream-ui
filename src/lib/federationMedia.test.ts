import { test } from "node:test";
import assert from "node:assert/strict";
import { federatedMedia } from "./federationMedia";

const b64 = (v: unknown) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v), "utf8").toString("base64");
const sha = "a".repeat(64);

test("federated media: images with a hash are offered, the rest counted", () => {
  const meta = b64({
    hash_rule: "ap-canonical-v2",
    attachments: [
      { media_type: "image/png", name: "a phoenix, rising ☀", url: "https://aurora.example/m/1.png", digest: `sha256:${sha}`, width: 800, height: 600, blurhash: "x" },
      { media_type: "video/mp4", url: "https://aurora.example/m/2.mp4", digest: `sha256:${sha}` },
      { media_type: "image/jpeg", name: "too large", digest: "oversize" }, // described, not linked
      { media_type: "image/png", url: "https://aurora.example/m/3.png" }, // v1: no digest
      { media_type: "image/svg+xml", url: "https://aurora.example/m/4.svg", digest: `sha256:${sha}` },
      { media_type: "image/png", url: "http://aurora.example/m/5.png", digest: `sha256:${sha}` },
      { media_type: "image/webp", url: "https://aurora.example/m/6.webp", digest: `sha256:${"B".repeat(64)}` }, // not lowercase hex
      "junk",
    ],
    attachments_omitted: 2,
  });
  assert.deepEqual(federatedMedia(meta), {
    images: [{ url: "https://aurora.example/m/1.png", sha256: sha, alt: "a phoenix, rising ☀", width: 800, height: 600 }],
    others: 9,
  });
});

test("federated media: unreadable metadata is no media", () => {
  for (const bad of [undefined, null, "", "%%%", b64("not json"), b64("[]"), b64({ attachments: "x" }), b64({})]) {
    assert.deepEqual(federatedMedia(bad as string), { images: [], others: 0 });
  }
});
