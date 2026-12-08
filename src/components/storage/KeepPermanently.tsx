"use client";

import { useEffect, useState } from "react";
import { useChainConfig } from "@/contexts/ChainConfigContext";
import { useWallet } from "@/contexts/WalletContext";
import { useIsRepMember } from "@/hooks/useIsRepMember";
import { useStorageCopy } from "@/hooks/useStorageCopy";
import { sniffImageType } from "@/lib/contentScan/media";
import { errorMessage } from "@/lib/errors";
import { fileProfileProblem } from "@/lib/fileProfile";
import { loadUploadPolicy } from "@/lib/imageUpload/client";
import { invalidateStorage, quoteStorageFee } from "@/lib/storageApi";
import { copyArweaveUri, copyFailed, copyMade } from "@/lib/storageCopy";
import { requestCopyMsg } from "@/lib/storageMsgs";
import { backendType, formatBytes, sourceUrlProblem } from "@/lib/storageRules";
import { formatSpark } from "@/lib/utils";
import CopyProgress from "@/components/storage/CopyProgress";
import { useStorageSetup } from "@/components/storage/shared";
import type { StorageQuote } from "@/types/storage";

// "Keep permanently" for an image this site shows but did not take in itself
// (a federated post's attachment): a member pays for a permanent copy on
// Arweave (x/storage). Nothing is uploaded: the request names the address the
// image is already served at, the content scanners clear the request, and a
// bonded operator makes the copy. Once it exists the image is shown from it
// whenever its own address stops serving it.
//
// The copy must be the exact file the record names, so a file outside the
// chain's storage profile (PNG or JPEG, one still image, no transparency, no
// metadata, no colour management) can't be kept: re-encoding it would make a
// different file.

/** What keeping the shown file would take, worked out from its bytes. */
type Plan =
  | { ok: true; contentType: string; size: number; quote: StorageQuote; source: string }
  | { ok: false; why: string };

/** Where an operator can fetch the file from: the site's own copy when it keeps one, else the image's address. */
async function sourceFor(url: string, sha256: string): Promise<string> {
  try {
    const p = (await loadUploadPolicy()).external;
    if (p.https === "cache") {
      const res = await fetch(`/api/media-cache?uri=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(30_000) });
      if (res.ok) {
        const body = (await res.json()) as { url?: string; sha256?: string };
        if (body.url && body.sha256 === sha256) return body.url;
      }
    }
  } catch {
    // The image's own address is used.
  }
  return url;
}

export default function KeepPermanently({
  url,
  sha256,
  blobUrl,
}: {
  /** The address the image is served at. */
  url: string;
  /** The file's SHA-256, as the record names it. */
  sha256: string;
  /** The verified bytes as this browser holds them, once the image is shown. */
  blobUrl: string | null;
}) {
  const { address, signerAddress, sessionActive, signAndBroadcast } = useWallet();
  const { config } = useChainConfig();
  const isMember = useIsRepMember(address);
  const state = useStorageCopy(sha256);
  const { params, backends } = useStorageSetup();
  const [open, setOpen] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ownWallet = !sessionActive && !!signerAddress && signerAddress === address;

  useEffect(() => {
    if (!open || !blobUrl) return;
    let live = true;
    (async (): Promise<Plan> => {
      if (params?.enabled === false) return { ok: false, why: "Permanent copies are switched off on this network." };
      if ((await loadUploadPolicy()).permanent_copies === false) return { ok: false, why: "Permanent copies are switched off on this site." };
      const bytes = new Uint8Array(await (await fetch(blobUrl)).arrayBuffer());
      const contentType = sniffImageType(bytes);
      const backend = contentType ? backends.find((b) => b.enabled && backendType(b, contentType)) : undefined;
      if (!contentType || !backend) {
        return { ok: false, why: "Only PNG and JPEG images can be kept permanently, and this one is neither." };
      }
      const outside = fileProfileProblem(contentType, bytes);
      if (outside) {
        return {
          ok: false,
          why: `This file can't be kept as it is: ${outside}. A permanent copy has to be the exact file the post names, so it can't be converted.`,
        };
      }
      const max = Number(backendType(backend, contentType)!.max_size);
      if (bytes.length > max) return { ok: false, why: `The file is ${formatBytes(bytes.length)}; the largest that can be kept is ${formatBytes(max)}.` };
      const source = await sourceFor(url, sha256);
      const bad = sourceUrlProblem(source, params?.max_url_bytes ?? 512);
      if (bad) return { ok: false, why: `The image's address can't be used for a copy request. ${bad}.` };
      const quote = await quoteStorageFee(backend.name, contentType, bytes.length);
      return { ok: true, contentType, size: bytes.length, quote, source };
    })()
      .catch((err): Plan => ({ ok: false, why: errorMessage(err) || "The cost of a copy could not be worked out." }))
      .then((p) => {
        if (live) setPlan(p);
      });
    return () => {
      live = false;
    };
  }, [open, blobUrl, backends, params, url, sha256]);

  // A request already exists (anyone's): show where it has got to.
  const r = state.copy?.request;
  if (r && !copyFailed(r)) {
    const arUri = copyArweaveUri(state.copy);
    return copyMade(r) ? (
      <p className="break-all text-xs text-emerald-300/80">
        Kept permanently on Arweave{arUri ? <>: <span className="font-mono">{arUri}</span></> : null}
      </p>
    ) : (
      <div className="space-y-1">
        <p className="text-xs text-zinc-400">A permanent copy of this image is being made.</p>
        <CopyProgress state={state} link />
      </div>
    );
  }
  // Nothing to offer until the image is shown (its bytes are what is checked
  // and priced), or while the chain hasn't said whether a request exists.
  if (!blobUrl || state.copy === undefined || backends.length === 0) return null;

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-xs text-zinc-400 underline decoration-dotted hover:text-zinc-200">
        Keep permanently
      </button>
    );
  }

  let why: string | null = null;
  if (!address) why = "Connect your wallet to keep this image permanently.";
  else if (isMember === false) why = "Keeping an image permanently is for members.";
  else if (!ownWallet) why = "Not available with a session key: the request pays a fee, which needs your own wallet.";

  const request = async () => {
    if (!plan?.ok || !address || busy || why) return;
    setBusy(true);
    setError(null);
    try {
      const backend = backends.find((b) => b.enabled && backendType(b, plan.contentType));
      if (!backend) throw new Error("No storage backend takes this file.");
      await signAndBroadcast([
        requestCopyMsg({
          requester: address,
          backend: backend.name,
          sha256,
          sizeBytes: plan.size,
          contentType: plan.contentType,
          url: plan.source,
          // The quote is the ceiling: if the price rose since, the chain
          // refuses instead of charging more.
          maxFee: plan.quote.total,
        }),
      ]);
      invalidateStorage();
    } catch (err) {
      setError(errorMessage(err) || "The request didn't go through.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 rounded-lg bg-zinc-900/60 p-3 text-xs text-zinc-400">
      <p>
        A bonded operator copies this image to Arweave, where it stays for good, and it goes on showing here if its own
        address stops serving it. A permanent copy can&apos;t be removed afterwards.
      </p>
      {plan === null ? (
        <p className="text-zinc-500">Checking the file…</p>
      ) : !plan.ok ? (
        <p className="text-amber-300">{plan.why}</p>
      ) : why || isMember === null ? (
        <p className="text-zinc-500">{why || "Checking whether you can ask for a copy…"}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1">
            {plan.contentType === "image/png" ? "PNG" : "JPEG"}, {formatBytes(plan.size)}. The copy costs{" "}
            <span className="text-zinc-200">
              {formatSpark(plan.quote.total)} {config.displayDenom}
            </span>
            .
          </span>
          <button type="button" onClick={() => void request()} disabled={busy} className="sd-btn sd-btn-secondary shrink-0">
            {busy ? "Waiting for your signature…" : "Pay and keep"}
          </button>
        </div>
      )}
      {error && <p className="text-amber-300">{error}</p>}
      <button type="button" onClick={() => setOpen(false)} className="text-zinc-500 underline decoration-dotted hover:text-zinc-300">
        Close
      </button>
    </div>
  );
}
