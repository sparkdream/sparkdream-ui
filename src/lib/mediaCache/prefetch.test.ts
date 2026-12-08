import { test } from "node:test";
import assert from "node:assert/strict";
import { prefetchFederatedImages, prefetchOn, resetPrefetchMemory, type PrefetchDeps } from "./prefetch";
import type { UriVerdict } from "./server";
import type { FederatedContent } from "../../types/federation";

const A = "a".repeat(64);
const B = "b".repeat(64);
const meta = (atts: unknown[]) => Buffer.from(JSON.stringify({ hash_rule: "ap-canonical-v2", attachments: atts })).toString("base64");
const post = (id: string, status: string, atts: unknown[]) =>
  ({ id, status: `FEDERATED_CONTENT_STATUS_${status}`, protocol_metadata: meta(atts) }) as unknown as FederatedContent;
const img = (url: string, sha: string) => ({ media_type: "image/png", url, digest: `sha256:${sha}` });

test("cleared federated images are copied once; the rest wait or are passed over", async () => {
  resetPrefetchMemory();
  const pages: Record<string, { content: FederatedContent[]; nextKey: string | undefined }> = {
    "": {
      content: [
        post("9", "ACTIVE", [img("https://aurora.example/1.png", A), { media_type: "video/mp4", url: "https://aurora.example/v.mp4", digest: `sha256:${A}` }]),
        post("8", "HIDDEN", [img("https://aurora.example/hidden.png", A)]),
        post("7", "REJECTED", [img("https://aurora.example/rejected.png", A)]),
      ],
      nextKey: "p2",
    },
    p2: {
      content: [
        post("6", "PENDING_VERIFICATION", [img("https://aurora.example/unchecked.png", A)]),
        post("5", "VERIFIED", [img("https://aurora.example/swapped.png", A)]), // cleared, but as another file
        post("4", "ACTIVE", [img("https://aurora.example/down.png", B)]), // cleared, host down
      ],
      nextKey: undefined,
    },
  };
  const verdicts: Record<string, UriVerdict> = {
    "https://aurora.example/1.png": { state: "clean", sha256: A, flagged: [] },
    "https://aurora.example/swapped.png": { state: "clean", sha256: B, flagged: [] },
    "https://aurora.example/down.png": { state: "clean", sha256: B, flagged: [] },
    "https://aurora.example/hidden.png": { state: "clean", sha256: A, flagged: [] },
  };
  const copied: string[] = [];
  const deps: PrefetchDeps = {
    list: async (key) => pages[key || ""],
    verdict: async (uri) => verdicts[uri] || { state: "unchecked", flagged: [] },
    copy: async (uri) => {
      copied.push(uri);
      if (uri.endsWith("down.png")) return { ok: false, status: 503, reason: "unavailable" };
      return { ok: true, url: "https://images.test/ext/x.png", sha256: verdicts[uri].sha256! };
    },
  };
  assert.deepEqual(await prefetchFederatedImages(deps), { seen: 4, copied: 1, failed: 1 });
  assert.deepEqual(copied, ["https://aurora.example/1.png", "https://aurora.example/down.png"]);

  // The next pass: the copy made is not asked for again; the one that failed
  // is tried again, and an image cleared since is copied.
  verdicts["https://aurora.example/unchecked.png"] = { state: "clean", sha256: A, flagged: [] };
  copied.length = 0;
  assert.deepEqual(await prefetchFederatedImages(deps), { seen: 4, copied: 2, failed: 1 });
  assert.deepEqual(copied, ["https://aurora.example/unchecked.png", "https://aurora.example/down.png"]);
});

test("prefetch runs only with copy storage, https images on, and its switch unset", () => {
  const env = {
    IMAGE_S3_ENDPOINT: "https://s3.test",
    IMAGE_S3_BUCKET: "images",
    IMAGE_S3_ACCESS_KEY: "k",
    IMAGE_S3_SECRET_KEY: "s",
    IMAGE_PUBLIC_BASE: "https://images.test",
  } as unknown as NodeJS.ProcessEnv;
  assert.equal(prefetchOn(env), true);
  assert.equal(prefetchOn({} as NodeJS.ProcessEnv), false);
  assert.equal(prefetchOn({ ...env, FEDERATED_IMAGE_PREFETCH_DISABLED: "true" }), false);
  assert.equal(prefetchOn({ ...env, EXTERNAL_HTTPS_IMAGES_DISABLED: "true" }), false);
});
