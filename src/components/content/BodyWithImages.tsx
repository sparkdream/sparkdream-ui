"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useAutoLoadImages } from "@/hooks/useAutoLoadImages";
import { useStorageCopy } from "@/hooks/useStorageCopy";
import { useMyUpload } from "@/hooks/useMyUpload";
import { useVerdict } from "@/hooks/useVerdict";
import { CopyImageAddress, ImageLoadBar, RescanButton } from "@/components/content/ScannedMedia";
import MarkdownText from "@/components/content/MarkdownText";
import { splitBodyImages, type CopyLink } from "@/lib/contentScan/bodyImages";
import { arweaveGateway, loadVerifiedImage } from "@/lib/contentScan/media";
import { copyFetchTarget, copyMade, requestHref } from "@/lib/storageCopy";
import { bodyImages, type BodyFormat } from "@/lib/contentScan/bodyFormat";
import { deferEffect } from "@/lib/deferEffect";

// A body that has already passed the scanner display policy (useScannedBody),
// with its embedded image links rendered as images. The text stays plain
// text. Each image is its own scanner subject: it is never fetched until its
// URI has a clean verdict, and then only as the bytes the scanners checked
// (docs/content-scanning.md §6). With `markdown`, the text between images is
// formatted as Markdown (MarkdownText), which fetches nothing either.

export function BodyImage({ uri, alt, copy }: { uri: string; alt: string; copy?: CopyLink }) {
  const [src, setSrc] = useState<string | null>(null);
  // The copied file, once loaded: the full-size picture, or the picture
  // itself when the address the dream shows it from no longer serves it.
  const [full, setFull] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const shown = full ?? src;
  const rescanned = () => {
    setSrc(null);
    setFailed(false);
  };
  return (
    <figure className="my-3">
      {/* An https:// image on another host can change, so it carries a refresh
          symbol: in its top right corner once shown, beside the bar before
          that. The site's own uploads show none. */}
      {shown ? (
        <span className="relative inline-block max-w-full overflow-hidden rounded-lg align-top">
          {/* A verified blob URL, so next/image has nothing to optimise. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={shown} alt={alt} className="block max-h-[80vh] max-w-full" />
          <CopyImageAddress uri={uri} besideRescan />
          <RescanButton overlay uri={uri} onChanged={rescanned} />
        </span>
      ) : (
        <>
          <ImageLoadBar uri={uri} onLoaded={setSrc} onFailed={() => setFailed(true)} />
          <RescanButton uri={uri} onChanged={rescanned} />
        </>
      )}
      {alt && <figcaption className="text-xs text-zinc-500">{alt}</figcaption>}
      {copy && (
        <CopyUnderImage copy={copy} imageShown={!!src} imageFailed={failed} full={full} onFull={setFull} />
      )}
    </figure>
  );
}

/** The copied file's bytes from the first address that serves them, as a blob URL. */
async function loadCopy(targets: string[], sha256: string): Promise<string | null> {
  for (const t of targets) {
    const res = await loadVerifiedImage(t, sha256, { fallback: false }).catch(() => null);
    if (res?.ok) return res.url;
  }
  return null;
}

/**
 * Under an image that links to its permanent copy: where the copy has got
 * to, and the copied file itself on request. The file is shown under the
 * same policy as any image: only once content scanners have cleared it (they
 * sign a storage request as its own record), and only as bytes that hash to
 * what the dream names. The member who uploaded it sees it at once.
 */
function CopyUnderImage({
  copy,
  imageShown,
  imageFailed,
  full,
  onFull,
}: {
  copy: CopyLink;
  imageShown: boolean;
  imageFailed: boolean;
  full: string | null;
  onFull: (url: string) => void;
}) {
  const state = useStorageCopy(copy.sha256);
  const [auto] = useAutoLoadImages();
  const mine = useMyUpload(copy.target) === copy.sha256;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const r = state.copy?.request;
  const made = copyMade(r);
  const allowed = !state.refused && (state.scannersCleared === true || mine);

  const load = async () => {
    setBusy(true);
    setError(false);
    const gateway = await arweaveGateway();
    const targets = [copyFetchTarget(state.copy, gateway), copy.target].filter((t): t is string => !!t);
    const got = await loadCopy([...new Set(targets)], copy.sha256);
    setBusy(false);
    if (got) onFull(got);
    else setError(true);
  };

  // The dream's own image is gone: the copy takes its place by itself for a
  // reader who lets images load.
  const stepIn = imageFailed && !imageShown && !full && allowed && made && auto && !busy && !error;
  useEffect(() => deferEffect(() => {
    if (stepIn) void load();
    // `load` reads the current state; stepIn says when to run it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [stepIn]);

  let line: string;
  if (state.refused) line = "Permanent copy not available on this site.";
  else if (state.copy === undefined) line = "Permanent copy: checking…";
  else if (!r) line = /^ar:\/\//i.test(copy.target) ? "Permanent copy on Arweave." : "Permanent copy: not requested yet.";
  else if (made) line = "Permanent copy on Arweave.";
  else line = `${state.stage?.line ?? "Permanent copy requested"}.`;

  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500">
      <span>
        {line}
        {r && (
          <>
            {" "}
            <Link href={requestHref(r)} className="text-indigo-300 underline" onClick={(e) => e.stopPropagation()}>
              Details
            </Link>
          </>
        )}
      </span>
      {full ? (
        <a href={full} target="_blank" rel="noopener noreferrer" className="text-indigo-300 underline" onClick={(e) => e.stopPropagation()}>
          Open the copied file in a new tab
        </a>
      ) : (
        allowed && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void load();
            }}
            disabled={busy}
            className="text-indigo-300 underline disabled:opacity-60"
          >
            {busy ? "Loading…" : imageShown ? "Show the copied file" : "Show the image from its copy"}
          </button>
        )
      )}
      {error && <span className="text-amber-400">The copied file didn&apos;t load. Try again later.</span>}
    </div>
  );
}

function PreviewImage({ uri, alt, copy }: { uri: string; alt: string; copy?: CopyLink }) {
  const mine = useMyUpload(uri) !== "";
  const verdict = useVerdict({ uri });
  // Already judged (an image from an earlier version of the dream, or one
  // used elsewhere): shown, or refused, as any reader would see it.
  if (mine || verdict.state !== "unchecked") return <BodyImage uri={uri} alt={alt} copy={copy} />;
  // A newly linked image has no verdict until the dream is onchain, so there
  // is nothing to show yet, and fetching it here would skip the check.
  return (
    <p className="my-3 rounded-lg bg-zinc-900/60 px-3 py-2 text-xs text-zinc-400 [overflow-wrap:anywhere]">
      Linked image: {uri}. It shows in the dream once content scanners have cleared it, usually a minute or two
      after you publish.
    </p>
  );
}

/**
 * The images a body being written embeds, shown under the composer. An image
 * this browser uploaded is shown as it will appear; a linked one is named.
 * `format` is how the body will be rendered, which decides what counts as an
 * image in it.
 * Renders nothing when the body has no images.
 */
export function BodyImagePreviews({ text, format }: { text: string; format?: BodyFormat | null }) {
  const images = useMemo(() => bodyImages(text, format), [text, format]);
  if (images.length === 0) return null;
  return (
    <div className="mt-3">
      <p className="text-xs font-medium text-zinc-300">{images.length === 1 ? "Image in this dream" : "Images in this dream"}</p>
      {images.map((s, i) => (
        <PreviewImage key={`${i}|${s.uri}`} uri={s.uri} alt={s.alt} copy={s.copy} />
      ))}
    </div>
  );
}

export default function BodyWithImages({ text, markdown }: { text: string; markdown?: boolean }) {
  const segments = useMemo(() => splitBodyImages(text), [text]);
  return (
    <>
      {segments.map((s, i) =>
        s.type === "text" ? (
          markdown ? <MarkdownText key={i} text={s.text} /> : <span key={i}>{s.text}</span>
        ) : (
          <BodyImage key={`${i}|${s.uri}`} uri={s.uri} alt={s.alt} copy={s.copy} />
        )
      )}
    </>
  );
}
