"use client";

import { useEffect, useRef, useState } from "react";
import { useAutoLoadImages } from "@/hooks/useAutoLoadImages";
import { useMyUpload } from "@/hooks/useMyUpload";
import { useVerdict } from "@/hooks/useVerdict";
import type { Verdict } from "@/lib/contentScan/client";
import { askRescan, canRescan, externalImageMode, loadVerifiedImage, type ImageLoad } from "@/lib/contentScan/media";
import { invalidateVerdict, resolveVerdict } from "@/lib/contentScan/client";
import type { ExternalMode } from "@/lib/mediaCache/policy";

// External URIs under the scanner display policy (docs/content-scanning.md §6):
//
//   image URI   never fetched until a clean verdict; then loaded (straight
//               away, or on request if the reader prefers to be asked), as
//               bytes that must hash to what the scanners checked
//   link        URL text shown but not clickable until clean; hidden if removed

function hostOf(uri: string): string | null {
  // An ar:// address names data, not a site; it is read through a gateway.
  if (/^ar:\/\//i.test(uri)) return "Arweave";
  if (/^ipfs:\/\//i.test(uri)) return "IPFS";
  try {
    return new URL(uri).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

// A new image is checked once its address is onchain, which takes a minute
// or two. The card looks again by itself (useVerdict), so say so: it is a
// wait, not a failure.
const PENDING_LINE = "Image being checked. This usually takes a minute or two, and it appears here on its own once it is cleared.";

function uncheckedLine(v: Verdict): string {
  switch (v.reason) {
    case "loading":
      return "Checking whether it has been cleared.";
    case "no-scanners":
      return "No content scanners are running on this network yet, so images stay unloaded for now.";
    case "stale":
      return "The content scanners are behind, so it stays unloaded until they catch up.";
    case "no-crypto":
      return "This browser can't verify scanner results, so it stays unloaded here.";
    case "unreachable":
      return "Scanner results didn't load, so it stays unloaded for now.";
    case "archive":
      return "Images aren't loaded in archived snapshots.";
    default:
      return PENDING_LINE;
  }
}

const LOAD_ERRORS: Record<Exclude<ImageLoad, { ok: true }>["reason"], string> = {
  unsupported: "Its address can't be loaded in a browser.",
  off: "Images at this kind of address are turned off on this site.",
  blocked: "Its host doesn't let the browser check the file, so it can't load here.",
  timeout: "Its host took too long to send it.",
  mismatch: "The host now serves a different file than the one that was checked, so it won't load.",
  "no-crypto": "This browser can't check the file, so it won't load.",
  error: "It didn't load. Try again later.",
};

// Failures that may pass by themselves: a slow host, a dropped connection, a
// gateway error. ("blocked" covers a network failure as well as a host that
// refuses cross-origin reads; the browser doesn't say which.) A different
// file, an unloadable address or a browser without WebCrypto won't change.
const RETRYABLE = new Set<Exclude<ImageLoad, { ok: true }>["reason"]>(["timeout", "error", "blocked"]);
// Waits before the automatic retries; after the last one the bar gives up.
const RETRY_DELAYS_MS = [3_000, 10_000, 30_000];

/**
 * How this site shows the image at `uri` (lib/mediaCache/policy.ts): from its
 * own copy ("cache"), from the address ("direct") or not at all ("off").
 * Null for an address the policy doesn't cover; undefined until it is read.
 */
export function useExternalMode(uri: string): ExternalMode | null | undefined {
  const [state, setState] = useState<{ uri: string; mode: ExternalMode | null } | null>(null);
  useEffect(() => {
    let live = true;
    void externalImageMode(uri)
      .catch(() => null)
      .then((mode) => {
        if (live) setState({ uri, mode });
      });
    return () => {
      live = false;
    };
  }, [uri]);
  return state && state.uri === uri ? state.mode : undefined;
}

// After a rescan is asked for, the verdict is read again this often, for
// this long: the scanner looks on its next pass, and the site's verdict data
// follows within a minute or so.
const RESCAN_WATCH_MS = 30_000;
const RESCAN_WATCH_TRIES = 20;

/**
 * The refresh symbol for an image at an https:// address, whose file can change:
 * asks the content scanners, through the site, to look at the address before
 * they would by themselves. When their verdict names another file, `onChanged`
 * is called so the caller can load it. Shows nothing where the site can't
 * pass the request on, or for an address whose bytes can't change (ar://,
 * ipfs://).
 */
export function RescanButton({
  uri,
  onChanged,
  overlay = false,
}: {
  uri: string;
  onChanged: () => void;
  /** Draw the symbol in the top right corner of the enclosing `relative` box (the image), not as a row of its own. */
  overlay?: boolean;
}) {
  const [can, setCan] = useState<{ uri: string; yes: boolean } | null>(null);
  const [state, setState] = useState<{ uri: string; phase: "asking" | "asked" | "changed" | "same" | "soon" | "error"; minutes?: number } | null>(null);
  const onChangedRef = useRef(onChanged);
  useEffect(() => {
    onChangedRef.current = onChanged;
  });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  useEffect(() => {
    let live = true;
    void canRescan(uri)
      .catch(() => false)
      .then((yes) => {
        if (live) setCan({ uri, yes });
      });
    return () => {
      live = false;
    };
  }, [uri]);

  if (!can || can.uri !== uri || !can.yes) return null;
  const phase = state && state.uri === uri ? state.phase : null;

  const ask = async () => {
    setState({ uri, phase: "asking" });
    const before = await resolveVerdict({ uri }).catch(() => null);
    const res = await askRescan(uri);
    if (!res.ok) {
      setState({ uri, phase: res.reason === "too-soon" ? "soon" : "error", minutes: Math.max(1, Math.ceil((res.retryAfter || 600) / 60)) });
      return;
    }
    setState({ uri, phase: "asked" });
    let tries = 0;
    const watch = async () => {
      tries++;
      invalidateVerdict({ uri });
      const now = await resolveVerdict({ uri }).catch(() => null);
      if (now && before && (now.state !== before.state || now.sha256 !== before.sha256)) {
        setState({ uri, phase: "changed" });
        onChangedRef.current();
      } else if (tries >= RESCAN_WATCH_TRIES) setState({ uri, phase: "same" });
      else timer.current = setTimeout(() => void watch(), RESCAN_WATCH_MS);
    };
    timer.current = setTimeout(() => void watch(), RESCAN_WATCH_MS);
  };

  let note = "";
  if (phase === "asked") note = "Asked the content scanners to look again. If the image at this address has changed, the new one appears here once it is cleared, usually within a few minutes.";
  else if (phase === "changed") note = "The scanners found a change at this address.";
  else if (phase === "same") note = "The scanners haven't reported a different image at this address.";
  else if (phase === "soon") note = `This address was checked again recently. Try again in about ${state?.minutes} min.`;
  else if (phase === "error") note = "The request didn't go through. Try again later.";

  const busy = phase === "asking" || phase === "asked";
  const label = "Check this image again: ask the content scanners to look at its address, in case the image there has changed";
  const icon = (
    <svg
      className={`h-4 w-4 ${busy ? "animate-spin" : ""}`}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M4 4v5h5M20 20v-5h-5M5.6 15a7 7 0 0011.9 2.5L20 15M4 9l2.5-2.5A7 7 0 0118.4 9"
      />
    </svg>
  );
  const button = (className: string) => (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        if (!busy) void ask();
      }}
      disabled={busy}
      title={label}
      aria-label={label}
      className={className}
    >
      {icon}
    </button>
  );

  if (overlay) {
    // Inside the image's own (relative) box: the symbol in the top right
    // corner, and what happened along the bottom edge.
    return (
      <>
        {button(
          "absolute right-2 top-2 z-10 rounded-full bg-black/60 p-1.5 text-zinc-200 backdrop-blur-sm hover:bg-black/80 hover:text-white disabled:opacity-80"
        )}
        {note && (
          <span role="status" className="absolute inset-x-0 bottom-0 z-10 bg-black/75 px-2 py-1.5 text-xs text-zinc-200">
            {note}
          </span>
        )}
      </>
    );
  }
  return (
    <div className="flex items-center gap-2 text-xs text-zinc-500">
      {button("shrink-0 rounded-full p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-80")}
      {note && (
        <span role="status" className="min-w-0 flex-1">
          {note}
        </span>
      )}
    </div>
  );
}

/**
 * A link symbol on a shown image that copies the address the chain records
 * for it (not this site's copy of the file, which is what is on screen for an
 * image hosted elsewhere). It copies and does not link: opening the address
 * would send the reader's browser to the original host. Drawn in the top
 * right corner of the enclosing `relative` box; with `besideRescan` it sits
 * to the left of the refresh symbol whenever that one is shown.
 */
export function CopyImageAddress({ uri, besideRescan = false }: { uri: string; besideRescan?: boolean }) {
  const [rescan, setRescan] = useState<{ uri: string; yes: boolean } | null>(null);
  const [done, setDone] = useState<"copied" | "failed" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  useEffect(() => {
    if (!besideRescan) return;
    let live = true;
    void canRescan(uri)
      .catch(() => false)
      .then((yes) => {
        if (live) setRescan({ uri, yes });
      });
    return () => {
      live = false;
    };
  }, [uri, besideRescan]);

  if (!uri) return null;
  const shifted = besideRescan && !!rescan && rescan.uri === uri && rescan.yes;
  const copy = async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(uri);
      ok = true;
    } catch {
      // No clipboard access (an insecure page, or the browser refused).
    }
    setDone(ok ? "copied" : "failed");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setDone(null), 2000);
  };
  const label = `Copy this image's address: ${uri}`;
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          void copy();
        }}
        title={label}
        aria-label={label}
        className={`absolute top-2 z-10 rounded-full bg-black/60 p-1.5 text-zinc-200 backdrop-blur-sm hover:bg-black/80 hover:text-white ${shifted ? "right-11" : "right-2"}`}
      >
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
          {done === "copied" ? (
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          ) : (
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M13.8 10.2a4 4 0 00-5.6 0l-3 3a4 4 0 005.6 5.6l1.1-1.1M10.2 13.8a4 4 0 005.6 0l3-3a4 4 0 00-5.6-5.6l-1.1 1.1"
            />
          )}
        </svg>
      </button>
      {done && (
        <span
          role="status"
          className={`absolute top-11 z-10 rounded bg-black/75 px-1.5 py-0.5 text-xs text-zinc-200 ${shifted ? "right-11" : "right-2"}`}
        >
          {done === "copied" ? "Address copied" : "Couldn't copy"}
        </span>
      )}
    </>
  );
}

/**
 * The "image not loaded" bar for an external image. Nothing is fetched until
 * the URI has a clean verdict; then the image loads straight away, or, if
 * the reader has chosen to be asked (Settings, Privacy), on "Load image".
 * Either way the verified blob URL is handed back. When the site operator
 * has turned images off (CONTENT_IMAGES_DISABLED) nothing loads.
 */
export function ImageLoadBar({
  uri,
  onLoaded,
  onFailed,
  pinnedSha256 = "",
  clearedSha256 = "",
  lowTrust = false,
}: {
  uri: string;
  onLoaded: (blobUrl: string) => void;
  /** The hash the record itself names for the file (lowercase hex). The
   *  image loads only if this is the file that was cleared. */
  pinnedSha256?: string;
  /** Ask for the elevated quorum: the image comes from someone who is not a
   *  member here (a federated post's author). */
  lowTrust?: boolean;
  /** A hash cleared some other way than a verdict for this address (the
   *  chain's permanent copy of a scanned file). Used while the address has
   *  no verdict of its own; a held or removed verdict still wins. */
  clearedSha256?: string;
  /** Told when the image can't be loaded from its address, after the quiet retries. */
  onFailed?: () => void;
}) {
  const verdict = useVerdict(lowTrust ? { uri, lowTrust: true } : { uri });
  const mode = useExternalMode(uri);
  const [auto] = useAutoLoadImages();
  const [busy, setBusy] = useState(false);
  // The failed attempt, remembered with what it was for, so a new verdict
  // (the scanners re-checked a changed file) gets a fresh automatic try.
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const host = hostOf(uri);

  // An image this browser uploaded shows to its uploader without waiting for
  // the scanners' verdict (lib/imageUpload/myUploads.ts). It loads by itself
  // whatever the reader's setting: it is their own picture, from this site's
  // storage. A verdict of held or removed still wins, as do archived
  // snapshots and the operator's switch.
  const ownSha = useMyUpload(uri);
  const own =
    ownSha !== "" && !verdict.imagesDisabled && verdict.state === "unchecked" && verdict.reason !== "archive";
  const cleared =
    !own && clearedSha256 !== "" && !verdict.imagesDisabled && verdict.state === "unchecked" && verdict.reason !== "archive";
  const checkedSha = own
    ? ownSha
    : verdict.state === "clean" && !verdict.imagesDisabled
      ? verdict.sha256 || ""
      : cleared
        ? clearedSha256
        : "";
  // The scanners cleared a file, but not the one the record names.
  const otherFile = checkedSha !== "" && pinnedSha256 !== "" && checkedSha !== pinnedSha256;
  const sha256 = otherFile ? "" : checkedSha;
  // An external kind the operator has switched off never loads; until the
  // site's policy is read nothing does.
  const canLoad = sha256 !== "" && mode !== undefined && mode !== "off";
  const key = `${uri}|${sha256}`;
  const failure = failed && failed.key === key ? failed.message : null;
  const autoLoading = canLoad && (auto || own) && !failure;

  const onLoadedRef = useRef(onLoaded);
  const onFailedRef = useRef(onFailed);
  useEffect(() => {
    onLoadedRef.current = onLoaded;
    onFailedRef.current = onFailed;
  });

  useEffect(() => {
    if (!autoLoading) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    // A slow or briefly unreachable host is tried again quietly, with the
    // bar still saying "loading". Only when the retries run out, or the
    // failure is one that waiting can't fix, does the reader see it.
    const attempt = (n: number) => {
      loadVerifiedImage(uri, sha256)
        .catch((): ImageLoad => ({ ok: false, reason: "error" }))
        .then((res) => {
          if (cancelled) return;
          if (res.ok) onLoadedRef.current(res.url);
          else if (RETRYABLE.has(res.reason) && n < RETRY_DELAYS_MS.length) {
            timer = setTimeout(() => attempt(n + 1), RETRY_DELAYS_MS[n]);
          } else {
            setFailed({ key: `${uri}|${sha256}`, message: LOAD_ERRORS[res.reason] });
            onFailedRef.current?.();
          }
        });
    };
    attempt(0);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [autoLoading, uri, sha256]);

  let line: string;
  if (mode === "off") line = `Image not shown. ${LOAD_ERRORS.off}`;
  else if (verdict.state === "removed") line = "Image not available on this site.";
  else if (verdict.imagesDisabled) line = "Image not loaded. Images are turned off on this site for now.";
  else if (verdict.state === "held") line = "Image held for review.";
  else if (otherFile) line = "Image not loaded. The file at this address isn't the one this item names.";
  else if (own) line = failure ? "Image not loaded." : "Loading your image…";
  else if (verdict.state === "unchecked" && !cleared) {
    const detail = uncheckedLine(verdict);
    line = detail === PENDING_LINE ? detail : `Image not loaded. ${detail}`;
  }
  else if (autoLoading) line = host && mode !== "cache" ? `Loading image from ${host}…` : "Loading image…";
  else if (auto) line = "Image not loaded.";
  else if (mode === "cache") {
    // Read from this site's copy: its host never sees the reader.
    line = "Image not loaded. It loads from this site's copy when you ask.";
  } else {
    line = host
      ? `Image not loaded. It's hosted on ${host}, and loading it shares your IP address with that site.`
      : "Image not loaded. It only loads if you ask.";
  }

  const load = async () => {
    if (!canLoad) return;
    setBusy(true);
    setFailed(null);
    const res = await loadVerifiedImage(uri, sha256).catch((): ImageLoad => ({ ok: false, reason: "error" }));
    setBusy(false);
    if (res.ok) onLoaded(res.url);
    else {
      setFailed({ key, message: LOAD_ERRORS[res.reason] });
      onFailed?.();
    }
  };

  return (
    <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg bg-zinc-900/60 px-3 py-2 text-xs text-zinc-400">
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        {line}
        {failure && (
          <>
            {" "}
            <span className="text-amber-400">{failure}</span>
          </>
        )}
      </span>
      {canLoad && !autoLoading && (
        <button type="button" onClick={load} disabled={busy} className="sd-btn sd-btn-secondary shrink-0">
          {busy ? "Checking…" : failure ? "Try again" : "Load image"}
        </button>
      )}
    </div>
  );
}

/**
 * An external link: clickable only once its URI has a clean verdict (and, if
 * the record pins a content hash, that hash is the one checked). Before that
 * the URL shows as plain text; a removed link isn't shown.
 */
export function ScannedLink({
  uri,
  contentHash,
  className,
}: {
  uri: string;
  /** The record's own content_hash for the linked file, if it has one (hex). */
  contentHash?: string;
  className?: string;
}) {
  const verdict = useVerdict({ uri });
  if (verdict.state === "removed") {
    return <span className="italic text-zinc-500">Link not available on this site.</span>;
  }
  const pinned = (contentHash || "").trim().toLowerCase();
  const hashOk = !/^[0-9a-f]{64}$/.test(pinned) || pinned === verdict.sha256;
  if (verdict.state === "clean" && hashOk && /^https?:\/\//i.test(uri)) {
    return (
      <a
        href={uri}
        target="_blank"
        rel="noopener noreferrer nofollow"
        referrerPolicy="no-referrer"
        onClick={(e) => e.stopPropagation()}
        className={className}
      >
        {uri}
      </a>
    );
  }
  return (
    <span
      className="select-all text-zinc-400"
      title={verdict.state === "held" ? "Held for review" : "Not clickable until content scanners clear it"}
    >
      {uri}
    </span>
  );
}
