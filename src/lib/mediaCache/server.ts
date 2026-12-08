// Server side of the external image cache (see policy.ts). Runs in the Next
// server only: it holds the storage keys.

import { createHash } from "node:crypto";
import { getVerdictIndex } from "@/lib/contentScan/feedIndex";
import { combine, quorumFor } from "@/lib/contentScan/protocol";
import { sniffImageType } from "@/lib/contentScan/media";
import { deleteObject, listKeys, putObject, type S3Config } from "@/lib/imageUpload/s3";
import { getPublicHttps, type GuardedGet } from "@/lib/publicUrl";
import { DEFAULT_CACHE_MAX_BYTES, cacheKey, externalKind, ipfsId, type ExternalPolicy } from "./policy";

export interface CacheConfig {
  s3: S3Config;
  /** Public URL prefix of the bucket; a copy is served at <base>/<key>. */
  publicBase: string;
  maxBytes: number;
  /** Where ipfs:// addresses are read from, with {id} for `<cid>[/path]`; "" when none is set. */
  ipfsGateway: string;
}

const on = (v: string | undefined) => /^(1|true|yes|on)$/i.test((v || "").trim());

/** IPFS_GATEWAY, if it is an https URL template holding {id}. */
export function ipfsGateway(env: NodeJS.ProcessEnv = process.env): string {
  const g = env.IPFS_GATEWAY || "";
  return /^https:\/\/\S+$/.test(g) && g.includes("{id}") ? g : "";
}

/**
 * The cache settings, or null when this site keeps no copies: it needs the
 * image bucket and its public address (the same ones uploads use; the
 * scanner pre-check is not needed, since a copy is made only of a file the
 * scanners' signed verdicts already clear).
 */
export function cacheConfig(env: NodeJS.ProcessEnv = process.env): CacheConfig | null {
  const s3: S3Config = {
    endpoint: env.IMAGE_S3_ENDPOINT || env.S3_ENDPOINT || "",
    region: env.IMAGE_S3_REGION || env.S3_REGION || "us-west-2",
    bucket: env.IMAGE_S3_BUCKET || "",
    accessKey: env.IMAGE_S3_ACCESS_KEY || env.S3_ACCESS_KEY || "",
    secretKey: env.IMAGE_S3_SECRET_KEY || env.S3_SECRET_KEY || "",
  };
  const publicBase = (env.IMAGE_PUBLIC_BASE || "").replace(/\/+$/, "");
  if (!s3.endpoint || !s3.bucket || !s3.accessKey || !s3.secretKey || !/^https:\/\//i.test(publicBase)) return null;
  const maxBytes = parseInt(env.EXTERNAL_IMAGE_MAX_BYTES || "", 10);
  return {
    s3,
    publicBase,
    maxBytes: Number.isFinite(maxBytes) && maxBytes > 0 ? maxBytes : DEFAULT_CACHE_MAX_BYTES,
    ipfsGateway: ipfsGateway(env),
  };
}

/**
 * How this site shows external images, by kind of address. The two switches
 * (EXTERNAL_IPFS_IMAGES_DISABLED, EXTERNAL_HTTPS_IMAGES_DISABLED) are read on
 * every request, so they take effect without a rebuild: a kind that is off is
 * neither copied nor shown. Without copy storage an https image loads from
 * its own host, as it did before there was a cache, and an ipfs one is not
 * shown (the browser has no gateway of its own).
 */
export function externalPolicy(env: NodeJS.ProcessEnv = process.env): ExternalPolicy {
  const cfg = cacheConfig(env);
  const base = (env.IMAGE_PUBLIC_BASE || "").replace(/\/+$/, "");
  const https = on(env.EXTERNAL_HTTPS_IMAGES_DISABLED) ? "off" : cfg ? "cache" : "direct";
  return {
    ipfs: on(env.EXTERNAL_IPFS_IMAGES_DISABLED) ? "off" : cfg && cfg.ipfsGateway ? "cache" : "off",
    https,
    image_base: /^https:\/\//i.test(base) ? base : "",
    rescan: https !== "off" && rescanConfig(env) !== null,
  };
}

// ---- Asking a scanner to check an address again -------------------------------
//
// The file at an https:// address can change. The scanners look again before
// a verdict lapses (weeks), and until then readers go on seeing the file that
// was cleared. A reader who knows the file changed can ask for an earlier
// look: the site passes the request to its scanner's /rescan endpoint, which
// sits beside the pre-check and takes the same token.

export interface RescanConfig {
  url: string;
  token: string;
}

/**
 * Where rescan requests go: IMAGE_RESCAN_URL, or the pre-check's address with
 * /rescan in place of /precheck. Null when the site has no scanner to ask.
 */
export function rescanConfig(env: NodeJS.ProcessEnv = process.env): RescanConfig | null {
  const token = env.IMAGE_PRECHECK_TOKEN || "";
  const precheck = env.IMAGE_PRECHECK_URL || "";
  const url = env.IMAGE_RESCAN_URL || (/\/precheck\/?$/.test(precheck) ? precheck.replace(/\/precheck\/?$/, "/rescan") : "");
  return token && /^https?:\/\//i.test(url) ? { url, token } : null;
}

export type RescanOutcome =
  | { ok: true }
  | { ok: false; status: number; reason: "off" | "bad-address" | "unknown-address" | "too-soon" | "unavailable"; retryAfter?: number };

export interface RescanDeps {
  /** Whether the scanners have ever judged this address (so a record on chain shows it). */
  known: (uri: string) => Promise<boolean>;
  send: (cfg: RescanConfig, uri: string) => Promise<{ status: number; retryAfter?: number }>;
  now: () => number;
}

export const realRescanDeps: RescanDeps = {
  known: async (uri) => ((await getVerdictIndex()).byUri.get(uri) || []).length > 0,
  send: async (cfg, uri) => {
    const res = await fetch(cfg.url, {
      method: "POST",
      headers: { authorization: `Bearer ${cfg.token}`, "content-type": "application/json" },
      body: JSON.stringify({ uri }),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    let retryAfter: number | undefined;
    try {
      retryAfter = Number(((await res.json()) as { retry_after?: number }).retry_after) || undefined;
    } catch {
      // No body to read.
    }
    return { status: res.status, retryAfter };
  },
  now: Date.now,
};

// The scanner keeps the same per-address interval; this one saves the trip,
// and the cap below keeps one visitor from filling the scanner's queue.
const RESCAN_INTERVAL_MS = 30 * 60 * 1000;
const RESCANS_PER_WINDOW = 30;
const RESCAN_WINDOW_MS = 10 * 60 * 1000;
const rescanned = new Map<string, number>();
let recentRescans: number[] = [];

/** For tests. */
export function resetRescanMemory(): void {
  rescanned.clear();
  recentRescans = [];
}

/**
 * Pass on a reader's request to check an https:// address again. Only an
 * address the scanners have already judged is passed on, so the button can't
 * be used to point a scanner at anything the chain doesn't show.
 */
export async function requestRescan(
  cfg: RescanConfig | null,
  policy: ExternalPolicy,
  uri: string,
  deps: RescanDeps = realRescanDeps
): Promise<RescanOutcome> {
  if (!cfg || !policy.rescan) return { ok: false, status: 503, reason: "off" };
  if (uri.length > 2048 || externalKind(uri, policy.image_base) !== "https") return { ok: false, status: 400, reason: "bad-address" };
  const now = deps.now();
  const last = rescanned.get(uri);
  if (last !== undefined && now - last < RESCAN_INTERVAL_MS) {
    return { ok: false, status: 429, reason: "too-soon", retryAfter: Math.ceil((RESCAN_INTERVAL_MS - (now - last)) / 1000) };
  }
  recentRescans = recentRescans.filter((t) => now - t < RESCAN_WINDOW_MS);
  if (recentRescans.length >= RESCANS_PER_WINDOW) return { ok: false, status: 429, reason: "too-soon", retryAfter: 600 };
  try {
    if (!(await deps.known(uri))) return { ok: false, status: 404, reason: "unknown-address" };
  } catch {
    return { ok: false, status: 503, reason: "unavailable" };
  }
  let sent: { status: number; retryAfter?: number };
  try {
    sent = await deps.send(cfg, uri);
  } catch {
    return { ok: false, status: 503, reason: "unavailable" };
  }
  if (sent.status === 429) {
    remember(rescanned, uri, now, 5000);
    return { ok: false, status: 429, reason: "too-soon", retryAfter: sent.retryAfter || 600 };
  }
  if (sent.status !== 202 && sent.status !== 200) return { ok: false, status: 503, reason: "unavailable" };
  remember(rescanned, uri, now, 5000);
  recentRescans.push(now);
  return { ok: true };
}

/** What the scanners say about one address, as the cache needs it. */
export interface UriVerdict {
  state: "clean" | "held" | "removed" | "unchecked";
  /** The hash a clean quorum agreed on. */
  sha256?: string;
  /** Hashes a held or removed verdict for this address names. */
  flagged: string[];
}

/**
 * The combined verdict for an address, from the server's verdict index.
 * `lowTrust` asks for the elevated quorum, as browsers do for an image from
 * someone who is not a member here (a federated post's author).
 */
export async function serverUriVerdict(uri: string, lowTrust = false): Promise<UriVerdict> {
  const snap = await getVerdictIndex();
  const atts = snap.byUri.get(uri) || [];
  if (snap.setup.quorum < 1) return { state: "unchecked", flagged: [] };
  const res = combine(atts, {
    quorum: quorumFor(snap.setup.quorum, snap.setup.elevatedQuorum, lowTrust),
    now: new Date(),
    chainId: process.env.CHAIN_ID || process.env.NEXT_PUBLIC_CHAIN_ID || undefined,
  });
  const flagged =
    res.verdict === "held" || res.verdict === "removed"
      ? [...new Set(atts.filter((a) => a.verdict !== "clean" && a.subject.sha256).map((a) => a.subject.sha256 as string))]
      : [];
  return { state: res.verdict, sha256: res.verdict === "clean" ? res.sha256 : undefined, flagged };
}

export type CacheOutcome =
  | { ok: true; url: string; sha256: string }
  | { ok: false; status: number; reason: "off" | "bad-address" | "not-cleared" | "unavailable" | "mismatch" | "not-image" | "storage" };

export interface CacheDeps {
  verdict: (uri: string) => Promise<UriVerdict>;
  get: (url: string, maxBytes: number) => Promise<GuardedGet>;
  list: (prefix: string) => Promise<string[]>;
  put: (key: string, bytes: Uint8Array, type: string) => Promise<void>;
  del: (key: string) => Promise<void>;
  now: () => number;
}

export function realDeps(cfg: CacheConfig): CacheDeps {
  return {
    verdict: serverUriVerdict,
    get: (url, maxBytes) => getPublicHttps(url, { maxBytes, timeoutMs: 60_000 }),
    list: (prefix) => listKeys(cfg.s3, prefix),
    put: (key, bytes, type) => putObject(cfg.s3, key, bytes, type),
    del: (key) => deleteObject(cfg.s3, key),
    now: Date.now,
  };
}

const EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/bmp": "bmp",
  "image/webp": "webp",
  "image/avif": "avif",
};

// In memory, per server process; a restart only costs a bucket listing.
const known = new Map<string, string>(); // sha256 -> public URL of the copy
const failed = new Map<string, number>(); // uri|sha256 -> when it may be tried again
const inflight = new Map<string, Promise<CacheOutcome>>();
// A file that could not be copied (host down, wrong bytes) is left alone for
// a while, so a page of readers doesn't make this server ask its host again
// and again.
const RETRY_AFTER_MS = 10 * 60 * 1000;
// Fetches of new files running at once; more wait their turn.
const MAX_FETCHES = 4;
let fetching = 0;
const waiting: (() => void)[] = [];

async function slot<T>(run: () => Promise<T>): Promise<T> {
  if (fetching >= MAX_FETCHES) await new Promise<void>((r) => waiting.push(r));
  fetching++;
  try {
    return await run();
  } finally {
    fetching--;
    waiting.shift()?.();
  }
}

function remember<K, V>(m: Map<K, V>, k: K, v: V, cap: number) {
  m.delete(k);
  m.set(k, v);
  if (m.size > cap) m.delete(m.keys().next().value as K);
}

/** For tests: forget everything remembered in this process. */
export function resetCacheMemory(): void {
  known.clear();
  failed.clear();
  inflight.clear();
}

/**
 * The address of this site's copy of the image at `uri`, making the copy
 * first if there is none. A copy is made only when the scanners' combined
 * verdict for the address is clean, and only of bytes that hash to what they
 * signed. A held or removed verdict deletes the copies of the files it names.
 */
export async function cachedImage(
  cfg: CacheConfig,
  policy: ExternalPolicy,
  uri: string,
  deps: CacheDeps = realDeps(cfg)
): Promise<CacheOutcome> {
  const kind = externalKind(uri, policy.image_base);
  if (!kind || uri.length > 2048) return { ok: false, status: 400, reason: "bad-address" };
  if (policy[kind] !== "cache") return { ok: false, status: 403, reason: "off" };
  let target = uri;
  if (kind === "ipfs") {
    const id = ipfsId(uri);
    if (!id || !cfg.ipfsGateway) return { ok: false, status: 400, reason: "bad-address" };
    target = cfg.ipfsGateway.replace("{id}", id);
  }

  let verdict: UriVerdict;
  try {
    verdict = await deps.verdict(uri);
  } catch {
    return { ok: false, status: 503, reason: "unavailable" };
  }
  if (verdict.state !== "clean" || !verdict.sha256 || !/^[0-9a-f]{64}$/.test(verdict.sha256)) {
    for (const sha of verdict.flagged) {
      if (!/^[0-9a-f]{64}$/.test(sha)) continue;
      known.delete(sha);
      try {
        for (const key of await deps.list(`ext/${sha}.`)) await deps.del(key);
      } catch {
        // Tried again the next time the address is asked for.
      }
    }
    return { ok: false, status: 404, reason: "not-cleared" };
  }
  const sha256 = verdict.sha256;

  const hit = known.get(sha256);
  if (hit) return { ok: true, url: hit, sha256 };
  const memo = `${uri}|${sha256}`;
  if ((failed.get(memo) || 0) > deps.now()) return { ok: false, status: 503, reason: "unavailable" };
  // One copy of a file is made at a time, whoever asks and by which address.
  const running = inflight.get(sha256);
  if (running) return running;

  const work = (async (): Promise<CacheOutcome> => {
    const fail = (status: number, reason: Exclude<CacheOutcome, { ok: true }>["reason"]): CacheOutcome => {
      remember(failed, memo, deps.now() + RETRY_AFTER_MS, 5000);
      return { ok: false, status, reason };
    };
    let keys: string[];
    try {
      keys = await deps.list(`ext/${sha256}.`);
    } catch {
      return { ok: false, status: 503, reason: "storage" };
    }
    if (keys.length > 0) {
      const url = `${cfg.publicBase}/${keys[0]}`;
      remember(known, sha256, url, 5000);
      return { ok: true, url, sha256 };
    }
    const got = await slot(() => deps.get(target, cfg.maxBytes));
    if (!got.ok) return fail(503, "unavailable");
    if (createHash("sha256").update(got.bytes).digest("hex") !== sha256) return fail(409, "mismatch");
    // Identified by its bytes, as the scanners and the browser do; never SVG.
    const type = sniffImageType(got.bytes);
    const ext = type ? EXT[type] : undefined;
    if (!type || !ext) return fail(415, "not-image");
    const key = cacheKey(sha256, ext);
    try {
      await deps.put(key, got.bytes, type);
    } catch {
      return { ok: false, status: 503, reason: "storage" };
    }
    const url = `${cfg.publicBase}/${key}`;
    remember(known, sha256, url, 5000);
    return { ok: true, url, sha256 };
  })();
  inflight.set(sha256, work);
  try {
    return await work;
  } finally {
    inflight.delete(sha256);
  }
}
