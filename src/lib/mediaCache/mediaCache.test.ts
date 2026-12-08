import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  cacheConfig,
  cachedImage,
  externalPolicy,
  requestRescan,
  rescanConfig,
  resetCacheMemory,
  resetRescanMemory,
  type CacheDeps,
  type RescanDeps,
  type UriVerdict,
} from "./server";
import { externalKind, externalMode, ipfsId } from "./policy";
import { getPublicHttps } from "../publicUrl";

const env = {
  IMAGE_S3_ENDPOINT: "https://s3.test",
  IMAGE_S3_BUCKET: "images",
  IMAGE_S3_ACCESS_KEY: "k",
  IMAGE_S3_SECRET_KEY: "s",
  IMAGE_PUBLIC_BASE: "https://images.test/",
  IPFS_GATEWAY: "https://gw.test/ipfs/{id}",
} as unknown as NodeJS.ProcessEnv;

const png = new Uint8Array([...Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), 1, 2, 3]);
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const CID = "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";

function fake(verdicts: Record<string, UriVerdict>, files: Record<string, Uint8Array>) {
  const bucket = new Map<string, Uint8Array>();
  const fetched: string[] = [];
  let now = 1_000_000;
  const deps: CacheDeps = {
    verdict: async (uri) => verdicts[uri] || { state: "unchecked", flagged: [] },
    get: async (url, maxBytes) => {
      fetched.push(url);
      const b = files[url];
      if (!b) return { ok: false, reason: "status", status: 404 };
      if (b.length > maxBytes) return { ok: false, reason: "too-large" };
      return { ok: true, bytes: b, contentType: "application/octet-stream" };
    },
    list: async (prefix) => [...bucket.keys()].filter((k) => k.startsWith(prefix)),
    put: async (key, bytes) => void bucket.set(key, bytes),
    del: async (key) => void bucket.delete(key),
    now: () => now,
  };
  return { deps, bucket, fetched, advance: (ms: number) => (now += ms) };
}

test("policy: kinds, modes and the two switches", () => {
  assert.deepEqual(externalPolicy(env), { ipfs: "cache", https: "cache", image_base: "https://images.test", rescan: false });
  // Without copy storage: https from its host as before, ipfs not shown.
  assert.deepEqual(externalPolicy({} as NodeJS.ProcessEnv), { ipfs: "off", https: "direct", image_base: "", rescan: false });
  // Storage but no gateway: only ipfs is off.
  assert.equal(externalPolicy({ ...env, IPFS_GATEWAY: "" }).ipfs, "off");
  assert.equal(externalPolicy({ ...env, EXTERNAL_IPFS_IMAGES_DISABLED: "true" }).ipfs, "off");
  assert.equal(externalPolicy({ ...env, EXTERNAL_IPFS_IMAGES_DISABLED: "true" }).https, "cache");
  assert.equal(externalPolicy({ ...env, EXTERNAL_HTTPS_IMAGES_DISABLED: "1" }).https, "off");
  // The switch also stops direct loading on a site without storage.
  assert.equal(externalPolicy({ EXTERNAL_HTTPS_IMAGES_DISABLED: "on" } as unknown as NodeJS.ProcessEnv).https, "off");

  const p = externalPolicy(env);
  assert.equal(externalKind("https://images.test/img/abc.webp", p.image_base), null); // the site's own upload
  assert.equal(externalMode("https://images.test/img/abc.webp", p), null);
  assert.equal(externalMode("https://aurora.example/a.png", p), "cache");
  assert.equal(externalMode(`ipfs://${CID}`, p), "cache");
  assert.equal(externalMode("ar://" + "a".repeat(43), p), null);
  assert.equal(externalMode("http://aurora.example/a.png", p), null);
});

test("ipfs ids", () => {
  assert.equal(ipfsId(`ipfs://${CID}`), CID);
  assert.equal(ipfsId(`ipfs://${CID}/art/1.png`), `${CID}/art/1.png`);
  for (const bad of [`ipfs://${CID}/../x`, `ipfs://${CID}?x=1`, `ipfs://${CID}#f`, "ipfs://short", `ipfs://${CID}//x`, `ipfs://${CID}/a b`]) {
    assert.equal(ipfsId(bad), null, bad);
  }
});

test("a cleared file is copied once and served from the bucket", async () => {
  resetCacheMemory();
  const cfg = cacheConfig(env)!;
  const policy = externalPolicy(env);
  const uri = "https://aurora.example/a.png";
  const ipfs = `ipfs://${CID}/a.png`;
  const clean: UriVerdict = { state: "clean", sha256: sha(png), flagged: [] };
  const f = fake({ [uri]: clean, [ipfs]: clean }, { [uri]: png, [`https://gw.test/ipfs/${CID}/a.png`]: png });

  const first = await cachedImage(cfg, policy, uri, f.deps);
  assert.deepEqual(first, { ok: true, url: `https://images.test/ext/${sha(png)}.png`, sha256: sha(png) });
  assert.equal(f.bucket.size, 1);
  // The same file by another address, and again: no second fetch or copy.
  assert.deepEqual(await cachedImage(cfg, policy, ipfs, f.deps), first);
  assert.deepEqual(await cachedImage(cfg, policy, uri, f.deps), first);
  assert.deepEqual(f.fetched, [uri]);

  // A fresh process finds the copy in the bucket.
  resetCacheMemory();
  assert.deepEqual(await cachedImage(cfg, policy, ipfs, f.deps), first);
  assert.deepEqual(f.fetched, [uri]);
});

test("nothing is fetched or stored without a clean verdict", async () => {
  resetCacheMemory();
  const cfg = cacheConfig(env)!;
  const policy = externalPolicy(env);
  const uri = "https://aurora.example/a.png";
  const f = fake({}, { [uri]: png });
  assert.deepEqual(await cachedImage(cfg, policy, uri, f.deps), { ok: false, status: 404, reason: "not-cleared" });
  assert.deepEqual(f.fetched, []);
  assert.equal(f.bucket.size, 0);
});

test("a host serving another file, or no image, gets no copy and is left alone for a while", async () => {
  resetCacheMemory();
  const cfg = cacheConfig(env)!;
  const policy = externalPolicy(env);
  const swapped = "https://aurora.example/swapped.png";
  const text = "https://aurora.example/page";
  const html = new TextEncoder().encode("<html>phoenix</html>");
  const f = fake(
    { [swapped]: { state: "clean", sha256: "a".repeat(64), flagged: [] }, [text]: { state: "clean", sha256: sha(html), flagged: [] } },
    { [swapped]: png, [text]: html }
  );
  assert.deepEqual(await cachedImage(cfg, policy, swapped, f.deps), { ok: false, status: 409, reason: "mismatch" });
  assert.deepEqual(await cachedImage(cfg, policy, text, f.deps), { ok: false, status: 415, reason: "not-image" });
  assert.equal(f.bucket.size, 0);
  assert.equal((await cachedImage(cfg, policy, swapped, f.deps)).ok, false);
  assert.equal(f.fetched.length, 2, "a failed address is not asked again at once");
  f.advance(11 * 60 * 1000);
  await cachedImage(cfg, policy, swapped, f.deps);
  assert.equal(f.fetched.length, 3);
});

test("a held or removed verdict deletes the copy", async () => {
  resetCacheMemory();
  const cfg = cacheConfig(env)!;
  const policy = externalPolicy(env);
  const uri = "https://aurora.example/a.png";
  const verdicts: Record<string, UriVerdict> = { [uri]: { state: "clean", sha256: sha(png), flagged: [] } };
  const f = fake(verdicts, { [uri]: png });
  assert.equal((await cachedImage(cfg, policy, uri, f.deps)).ok, true);
  verdicts[uri] = { state: "removed", flagged: [sha(png)] };
  assert.deepEqual(await cachedImage(cfg, policy, uri, f.deps), { ok: false, status: 404, reason: "not-cleared" });
  assert.equal(f.bucket.size, 0);
});

test("a kind that is switched off, and addresses outside the policy, are refused", async () => {
  resetCacheMemory();
  const cfg = cacheConfig(env)!;
  const uri = "https://aurora.example/a.png";
  const clean: UriVerdict = { state: "clean", sha256: sha(png), flagged: [] };
  const f = fake({ [uri]: clean, [`ipfs://${CID}`]: clean }, { [uri]: png });
  const httpsOff = externalPolicy({ ...env, EXTERNAL_HTTPS_IMAGES_DISABLED: "true" });
  assert.deepEqual(await cachedImage(cfg, httpsOff, uri, f.deps), { ok: false, status: 403, reason: "off" });
  const ipfsOff = externalPolicy({ ...env, EXTERNAL_IPFS_IMAGES_DISABLED: "true" });
  assert.deepEqual(await cachedImage(cfg, ipfsOff, `ipfs://${CID}`, f.deps), { ok: false, status: 403, reason: "off" });
  const policy = externalPolicy(env);
  for (const bad of ["http://aurora.example/a.png", "ar://" + "a".repeat(43), "https://images.test/img/x.webp", "file:///etc/passwd", ""]) {
    assert.deepEqual(await cachedImage(cfg, policy, bad, f.deps), { ok: false, status: 400, reason: "bad-address" }, bad);
  }
  assert.deepEqual(f.fetched, []);
});

test("the server never fetches from a non-public address", async () => {
  const opts = { maxBytes: 1000, timeoutMs: 2000 };
  assert.deepEqual(await getPublicHttps("https://inner.example/a.png", { ...opts, resolve: async () => ["10.0.0.5"] }), { ok: false, reason: "refused" });
  assert.deepEqual(await getPublicHttps("https://inner.example/a.png", { ...opts, resolve: async () => ["8.8.8.8", "127.0.0.1"] }), { ok: false, reason: "refused" });
  assert.deepEqual(await getPublicHttps("https://127.0.0.1/a.png", opts), { ok: false, reason: "refused" });
  assert.deepEqual(await getPublicHttps("http://aurora.example/a.png", opts), { ok: false, reason: "refused" });
  assert.deepEqual(await getPublicHttps("https://aurora.example:8443/a.png", opts), { ok: false, reason: "refused" });
});

test("rescan requests: passed on for known https addresses, limited per address", async () => {
  resetRescanMemory();
  const withScanner = { ...env, IMAGE_PRECHECK_URL: "https://scan.test/precheck", IMAGE_PRECHECK_TOKEN: "t".repeat(32) } as NodeJS.ProcessEnv;
  assert.equal(rescanConfig(env), null);
  assert.deepEqual(rescanConfig(withScanner), { url: "https://scan.test/rescan", token: "t".repeat(32) });
  assert.equal(rescanConfig({ ...withScanner, IMAGE_RESCAN_URL: "https://other.test/rescan" })!.url, "https://other.test/rescan");
  assert.equal(externalPolicy(withScanner).rescan, true);
  assert.equal(externalPolicy({ ...withScanner, EXTERNAL_HTTPS_IMAGES_DISABLED: "true" }).rescan, false);

  const cfg = rescanConfig(withScanner);
  const policy = externalPolicy(withScanner);
  const uri = "https://aurora.example/a.png";
  const sent: string[] = [];
  let now = 5_000_000;
  let answer = 202;
  const deps: RescanDeps = {
    known: async (u) => u === uri,
    send: async (_c, u) => {
      sent.push(u);
      return { status: answer, retryAfter: answer === 429 ? 120 : undefined };
    },
    now: () => now,
  };
  assert.deepEqual(await requestRescan(null, policy, uri, deps), { ok: false, status: 503, reason: "off" });
  for (const bad of [`ipfs://${CID}`, "ar://" + "a".repeat(43), "http://aurora.example/a.png", "https://images.test/img/x.webp", ""]) {
    assert.deepEqual(await requestRescan(cfg, policy, bad, deps), { ok: false, status: 400, reason: "bad-address" }, bad);
  }
  // An address no scanner has judged is not passed on.
  assert.deepEqual(await requestRescan(cfg, policy, "https://zenith.example/x.png", deps), { ok: false, status: 404, reason: "unknown-address" });
  assert.deepEqual(sent, []);

  assert.deepEqual(await requestRescan(cfg, policy, uri, deps), { ok: true });
  const again = await requestRescan(cfg, policy, uri, deps);
  assert.equal(again.ok, false);
  assert.equal(!again.ok && again.reason, "too-soon");
  assert.deepEqual(sent, [uri]);
  now += 31 * 60 * 1000;
  // The scanner's own limit is passed back to the reader.
  answer = 429;
  assert.deepEqual(await requestRescan(cfg, policy, uri, deps), { ok: false, status: 429, reason: "too-soon", retryAfter: 120 });
  now += 31 * 60 * 1000;
  answer = 500;
  assert.deepEqual(await requestRescan(cfg, policy, uri, deps), { ok: false, status: 503, reason: "unavailable" });
});
