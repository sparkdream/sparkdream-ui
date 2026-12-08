// Copying federated posts' images ahead of readers (README "Federated posts'
// images"). The cache (server.ts) makes a copy when a reader's browser first
// asks for an image; an image nobody looks at before its origin instance
// deletes it would be lost. So the server looks through the chain's federated
// posts on a timer and copies every image attachment as soon as the content
// scanners have cleared it. Server only.

import { listFederatedContent } from "@/lib/api";
import { federatedMedia } from "@/lib/federationMedia";
import { FederatedContentStatus, type FederatedContent } from "@/types/federation";
import { cacheConfig, cachedImage, externalPolicy, realDeps, serverUriVerdict, type CacheConfig, type CacheOutcome, type UriVerdict } from "./server";
import type { ExternalPolicy } from "./policy";

export interface PrefetchDeps {
  /** One page of federated posts, newest first. */
  list: (key: string | undefined) => Promise<{ content: FederatedContent[]; nextKey: string | undefined }>;
  /** The verdict for an attachment's address, at the elevated quorum. */
  verdict: (uri: string) => Promise<UriVerdict>;
  copy: (uri: string) => Promise<CacheOutcome>;
}

export interface PrefetchResult {
  /** Image attachments looked at. */
  seen: number;
  /** Copies now in the bucket (made in this pass or found there). */
  copied: number;
  /** Cleared, but the copy could not be made (host down, another file there). */
  failed: number;
}

const PAGE = "200";
// The most posts looked through in one pass, newest first.
const MAX_PAGES = 25;

// Attachments already copied, by address and hash: asked of nothing again.
const done = new Set<string>();

/** For tests. */
export function resetPrefetchMemory(): void {
  done.clear();
}

/**
 * One pass: copy every image attachment of a federated post that is cleared
 * as the file the post's record names. Hidden and rejected posts are passed
 * over. An attachment not cleared yet is simply met again on the next pass.
 */
export async function prefetchFederatedImages(deps: PrefetchDeps): Promise<PrefetchResult> {
  const out: PrefetchResult = { seen: 0, copied: 0, failed: 0 };
  let key: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await deps.list(key);
    for (const c of res.content) {
      if (c.status === FederatedContentStatus.HIDDEN || c.status === FederatedContentStatus.REJECTED) continue;
      for (const image of federatedMedia(c.protocol_metadata).images) {
        out.seen++;
        const memo = `${image.url}|${image.sha256}`;
        if (done.has(memo)) {
          out.copied++;
          continue;
        }
        let verdict: UriVerdict;
        try {
          verdict = await deps.verdict(image.url);
        } catch {
          continue;
        }
        // Only the file the record names: readers are shown nothing else.
        if (verdict.state !== "clean" || verdict.sha256 !== image.sha256) continue;
        const copy = await deps.copy(image.url).catch((): CacheOutcome => ({ ok: false, status: 503, reason: "unavailable" }));
        if (copy.ok && copy.sha256 === image.sha256) {
          out.copied++;
          done.add(memo);
          if (done.size > 20_000) done.delete(done.values().next().value as string);
        } else out.failed++;
      }
    }
    key = res.nextKey;
    if (!key) break;
  }
  return out;
}

export function realPrefetchDeps(cfg: CacheConfig, policy: ExternalPolicy): PrefetchDeps {
  const cacheDeps = realDeps(cfg);
  return {
    list: async (key) => {
      const res = await listFederatedContent({ limit: PAGE, reverse: true, ...(key ? { key } : {}) });
      return { content: res.content || [], nextKey: res.pagination?.next_key || undefined };
    },
    verdict: (uri) => serverUriVerdict(uri, true),
    copy: (uri) => cachedImage(cfg, policy, uri, cacheDeps),
  };
}

const on = (v: string | undefined) => /^(1|true|yes|on)$/i.test((v || "").trim());

/**
 * Whether the server copies federated images ahead of readers: it needs the
 * copy storage, https images not switched off, and
 * FEDERATED_IMAGE_PREFETCH_DISABLED unset. Read on every pass, so the switch
 * takes effect without a rebuild.
 */
export function prefetchOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return !on(env.FEDERATED_IMAGE_PREFETCH_DISABLED) && cacheConfig(env) !== null && externalPolicy(env).https === "cache";
}

const INTERVAL_MS = 2 * 60 * 1000;
let started = false;
let running = false;

/** Start the timer (once per server process; instrumentation-node.ts). */
export function startFederatedImagePrefetch(): void {
  if (started) return;
  started = true;
  const pass = async () => {
    if (running || !prefetchOn()) return;
    running = true;
    try {
      const cfg = cacheConfig()!;
      const res = await prefetchFederatedImages(realPrefetchDeps(cfg, externalPolicy()));
      if (res.failed > 0) console.warn(`media cache: ${res.failed} cleared federated image(s) could not be copied; tried again later`);
    } catch (err) {
      // The chain or the verdict feeds didn't answer: the next pass tries again.
      console.warn(`media cache: federated image pass failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      running = false;
    }
  };
  // Not held against the process exiting, and not at once: the server is
  // still starting when this is called.
  setTimeout(() => void pass(), 20_000).unref();
  setInterval(() => void pass(), INTERVAL_MS).unref();
}
