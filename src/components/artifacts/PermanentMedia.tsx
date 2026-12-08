"use client";

import { useEffect, useState } from "react";
import { useChainConfig } from "@/contexts/ChainConfigContext";
import { useWallet } from "@/contexts/WalletContext";
import { useIsRepMember } from "@/hooks/useIsRepMember";
import { useStorageCopy } from "@/hooks/useStorageCopy";
import { arweaveGateway, loadVerifiedImage } from "@/lib/contentScan/media";
import { deferEffect } from "@/lib/deferEffect";
import { errorMessage } from "@/lib/errors";
import { loadUploadPolicy, uploadBlob, type UploadPolicy } from "@/lib/imageUpload/client";
import { rememberUpload } from "@/lib/imageUpload/myUploads";
import { fitImage, type PreparedImage, type ProfileType } from "@/lib/imagePrepare";
import {
  getStorageRequestByHash,
  invalidateStorage,
  listStorageRequestsByRequester,
  quoteStorageFee,
  subscribeStorageChanges,
} from "@/lib/storageApi";
import { copyArweaveUri, copyFetchTarget, copyMade } from "@/lib/storageCopy";
import { requestCopyMsg } from "@/lib/storageMsgs";
import { backendType, formatBytes, sourceUrlProblem } from "@/lib/storageRules";
import { formatSpark } from "@/lib/utils";
import CopyProgress from "@/components/storage/CopyProgress";
import OperatorFunds from "@/components/storage/OperatorFunds";
import { shortHash, useStorageSetup } from "@/components/storage/shared";
import { requestId, type StorageQuote, type StorageRequest } from "@/types/storage";

// A picture for an artifact, copied to Arweave before the artifact names it.
//
// A token's or class's media is an address the chain stores and never
// fetches, so the picture has to be somewhere that lasts before the artifact
// is made. Here a member uploads it, pays for a permanent copy (x/storage),
// and once a bonded operator has made the copy and this browser has fetched
// it and checked its hash, the form's media address is set to the copy's
// ar:// address and its SHA-256 to the file's hash. The copy takes about half
// an hour, so the files a member asked for are kept (the chain lists their
// requests, this browser remembers the ones it started) and offered again
// whenever a form is opened.

const PROFILE: ProfileType[] = ["image/png", "image/jpeg"];
const REMEMBERED = 20;

const rememberKey = (chainId: string, address: string) => `artifact-media-copies:${chainId}:${address}`;

function remembered(chainId: string, address: string): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(rememberKey(chainId, address)) || "[]") as unknown;
    return Array.isArray(raw) ? raw.filter((s): s is string => typeof s === "string" && /^[0-9a-f]{64}$/.test(s)) : [];
  } catch {
    return [];
  }
}

function remember(chainId: string, address: string, sha256: string): void {
  try {
    const next = [sha256, ...remembered(chainId, address).filter((s) => s !== sha256)].slice(0, REMEMBERED);
    localStorage.setItem(rememberKey(chainId, address), JSON.stringify(next));
  } catch {
    // Storage blocked: the chain still lists the member's own requests.
  }
}

/** What a permanent copy of the picked file would be and cost. */
interface CopyPlan {
  prepared: PreparedImage;
  /** A request that already exists for these exact bytes: nothing more to pay. */
  existing: StorageRequest | null;
  quote: StorageQuote | null;
}

/** One file with a copy request: its progress, and "Use" once the copy exists. */
function CopyRow({ sha256, onUse }: { sha256: string; onUse: (uri: string, sha256: string) => void }) {
  const state = useStorageCopy(sha256);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const made = copyMade(state.copy?.request);
  const arUri = copyArweaveUri(state.copy);

  // The address goes into the form only after this browser has fetched the
  // copy and found the file that was asked for, so the artifact never names
  // a copy on the operator's word alone.
  const use = async () => {
    if (!arUri || !state.copy) return;
    setBusy(true);
    setProblem(null);
    try {
      const target = copyFetchTarget(state.copy, await arweaveGateway());
      const res = target ? await loadVerifiedImage(target, sha256, { fallback: false }).catch(() => null) : null;
      if (res?.ok) onUse(arUri, sha256);
      else setProblem("The copy is not served yet, or does not match the file. Try again in a few minutes.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="space-y-1.5 rounded-lg bg-zinc-900/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-zinc-400">
          File <span className="font-mono">{shortHash(sha256)}</span>
          {state.copy?.request && (
            <span className="text-zinc-500">
              {" "}
              · {state.copy.request.content_type === "image/png" ? "PNG" : "JPEG"},{" "}
              {formatBytes(Number(state.copy.request.size_bytes))}
            </span>
          )}
        </p>
        {made && arUri && !state.refused && (
          <button type="button" onClick={() => void use()} disabled={busy} className="sd-btn sd-btn-secondary">
            {busy ? "Checking the copy…" : "Use this image"}
          </button>
        )}
      </div>
      {made ? (
        <p className="break-all text-xs text-emerald-300">
          Permanent copy made{arUri ? <>: <span className="font-mono">{arUri}</span></> : null}
        </p>
      ) : (
        <CopyProgress state={state} link />
      )}
      {state.refused && <p className="text-xs text-amber-300">Content scanners are holding this file, so it can&apos;t be used.</p>}
      {problem && <p className="text-xs text-amber-300">{problem}</p>}
    </li>
  );
}

/**
 * Sits under a media address field. `onUse` receives the ar:// address of a
 * checked permanent copy and the file's SHA-256.
 */
export default function PermanentMedia({
  onUse,
  disabled,
}: {
  onUse: (uri: string, sha256: string) => void;
  disabled?: boolean;
}) {
  const { address, signerAddress, sessionActive, signAndBroadcast } = useWallet();
  const { config } = useChainConfig();
  const isMember = useIsRepMember(address);
  const [open, setOpen] = useState(false);
  const [policy, setPolicy] = useState<UploadPolicy | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [plan, setPlan] = useState<CopyPlan | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [used, setUsed] = useState<string | null>(null);
  const [hashes, setHashes] = useState<string[]>([]);
  const [round, setRound] = useState(0);
  const { params: storageParams, backends } = useStorageSetup();

  useEffect(() => {
    if (!open || policy) return;
    let cancelled = false;
    void loadUploadPolicy().then((p) => {
      if (!cancelled) setPolicy(p);
    });
    return () => {
      cancelled = true;
    };
  }, [open, policy]);

  // The files to offer: the ones this browser asked a copy of, then the
  // member's own requests as the chain lists them, newest first.
  useEffect(() => deferEffect(() => {
    if (!open || !address) {
      setHashes([]);
      return;
    }
    let live = true;
    const local = remembered(config.chainId, address);
    setHashes(local);
    listStorageRequestsByRequester(address, { reverse: true, limit: String(REMEMBERED) })
      .then((res) => {
        if (!live) return;
        const mine = (res.requests || [])
          .filter((r) => PROFILE.includes(r.content_type as ProfileType))
          .map((r) => r.sha256);
        setHashes([...new Set([...local, ...mine])].slice(0, REMEMBERED));
      })
      .catch(() => {
        // The remembered files are still shown.
      });
    return () => {
      live = false;
    };
  }), [open, address, config.chainId, round]);
  useEffect(() => subscribeStorageChanges(() => setRound((n) => n + 1)), []);

  const ownWallet = !sessionActive && !!signerAddress && signerAddress === address;
  const backend = backends.find((b) => b.enabled && PROFILE.some((t) => backendType(b, t))) ?? null;
  const copyMaxBytes = policy?.copy_max_bytes ?? 0;
  const copiesOn =
    !!policy?.enabled && !!backend && storageParams?.enabled !== false && policy.permanent_copies !== false && copyMaxBytes > 0;
  const canRequest = copiesOn && !!address && isMember === true && ownWallet;
  const resolving = open && (policy === null || (!!address && isMember === null));

  let why: string | null = null;
  if (!resolving && !canRequest) {
    if (!address) why = "Connect your wallet to upload an image.";
    else if (!copiesOn) why = "Permanent copies aren't available on this site right now. You can still enter an address above.";
    else if (!ownWallet) why = "Not available with a session key: the request pays a fee, which needs your own wallet.";
    else why = "Uploading images is for members. You can still enter an address above.";
  }

  // The picked file is prepared for the storage profile here, so its size,
  // and so its price, is known before anything is uploaded or signed.
  useEffect(() => deferEffect(() => {
    setPlan(null);
    setPlanError(null);
    if (!file || !backend || !copyMaxBytes || !canRequest) return;
    let live = true;
    (async () => {
      const types = PROFILE.filter((t) => backendType(backend, t));
      const networkMax = Math.min(...types.map((t) => Number(backendType(backend, t)!.max_size)));
      const prepared = await fitImage(file, { maxBytes: Math.min(copyMaxBytes, networkMax), maxSide: Infinity, types });
      const existing = (await getStorageRequestByHash(backend.name, prepared.sha256))?.request ?? null;
      const quote = existing ? null : await quoteStorageFee(backend.name, prepared.contentType, prepared.bytes.length);
      if (live) setPlan({ prepared, existing, quote });
    })().catch((err) => live && setPlanError(errorMessage(err) || "The image could not be prepared."));
    return () => {
      live = false;
    };
  }), [file, backend, copyMaxBytes, canRequest]);

  const feeLabel = plan?.quote ? `${formatSpark(plan.quote.total)} ${config.displayDenom}` : "";

  const request = async () => {
    if (!file || !plan || !backend || !address || busy || !canRequest) return;
    const { prepared, existing, quote } = plan;
    setBusy(true);
    setError(null);
    try {
      if (!existing) {
        if (!quote) throw new Error("The fee for the copy could not be read.");
        // The file the operator copies from. The site keeps it only until
        // the copy is made, and stores it only once a scanner has cleared it.
        setStep("Checking and uploading…");
        const full = await uploadBlob(new Blob([prepared.bytes as BlobPart], { type: prepared.contentType }), {
          chainId: config.chainId,
          address,
          signer: signerAddress ?? undefined,
          kind: "copy",
        });
        if (full.sha256 !== prepared.sha256) throw new Error("The site stored a different file than the one prepared.");
        rememberUpload(full.url, full.sha256);
        const bad = sourceUrlProblem(full.url, storageParams?.max_url_bytes ?? 512);
        if (bad) throw new Error(`The file's address can't be used. ${bad}`);
        setStep("Waiting for your signature…");
        await signAndBroadcast([
          requestCopyMsg({
            requester: address,
            backend: backend.name,
            sha256: prepared.sha256,
            sizeBytes: prepared.bytes.length,
            contentType: prepared.contentType,
            url: full.url,
            // The quote is the ceiling: if the price rose since, the chain
            // refuses instead of charging more.
            maxFee: quote.total,
          }),
        ]);
        invalidateStorage();
      }
      remember(config.chainId, address, prepared.sha256);
      setHashes((prev) => [prepared.sha256, ...prev.filter((s) => s !== prepared.sha256)].slice(0, REMEMBERED));
      setFile(null);
    } catch (err) {
      setError(errorMessage(err) || "The request didn't go through.");
    } finally {
      setBusy(false);
      setStep(null);
    }
  };

  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => setOpen(true)}
          disabled={disabled}
          className="text-xs text-zinc-400 transition-colors hover:text-white disabled:opacity-50"
        >
          + Upload an image and keep it on Arweave
        </button>
        {used && <span className="text-xs text-emerald-300">Using the permanent copy {shortHash(used)}.</span>}
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-900/30 p-4">
      <div>
        <p className="text-sm font-medium text-zinc-200">Image with a permanent copy</p>
        <p className="mt-1 text-xs text-zinc-500">
          The chain stores only an address for the image, so the image has to be somewhere that lasts. Upload it here
          and a bonded operator copies it to Arweave, usually in about half an hour. You can leave this page: when the
          copy is made, open this form again and choose Use this image.
        </p>
      </div>

      {hashes.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-zinc-300">Your images</p>
          <ul className="space-y-2">
            {hashes.map((h) => (
              <CopyRow
                key={h}
                sha256={h}
                onUse={(uri, sha) => {
                  onUse(uri, sha);
                  setUsed(sha);
                  setOpen(false);
                }}
              />
            ))}
          </ul>
        </div>
      )}

      {resolving ? (
        <p className="text-xs text-zinc-500">Checking whether you can upload here...</p>
      ) : why ? (
        <p className="text-xs text-zinc-500">{why}</p>
      ) : (
        <div className="space-y-2">
          <label className="block text-xs font-medium text-zinc-300">
            New image
            <input
              type="file"
              accept="image/*"
              disabled={busy}
              // A new key empties the control once its file has been sent.
              key={file ? "picked" : "empty"}
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setError(null);
              }}
              className="mt-1 block w-full text-xs font-normal text-zinc-400 file:mr-3 file:rounded-md file:border-0 file:bg-zinc-800 file:px-3 file:py-1.5 file:text-xs file:text-zinc-200 hover:file:bg-zinc-700"
            />
          </label>
          {file && !plan && !planError && <p className="text-xs text-zinc-500">Preparing the image…</p>}
          {planError && <p className="text-xs text-red-400">{planError}</p>}
          {plan && (
            <p className="text-xs text-zinc-400">
              Kept as {plan.prepared.contentType === "image/png" ? "PNG" : "JPEG"}, {plan.prepared.width} x{" "}
              {plan.prepared.height}, {formatBytes(plan.prepared.bytes.length)}, with no metadata or transparency.{" "}
              {plan.existing ? (
                <>This exact image already has a permanent copy request (#{requestId(plan.existing)}), so there is nothing to pay.</>
              ) : plan.quote ? (
                <>
                  Costs {feeLabel}: {formatSpark(plan.quote.copy_fee)} for the copy, returned if it is not made, and{" "}
                  {formatSpark(plan.quote.request_fee)} request fee, burned when the request is sent.
                </>
              ) : null}
            </p>
          )}
          {plan && !plan.existing && backend && <OperatorFunds backend={backend} sizeBytes={plan.prepared.bytes.length} compact />}
          {file && (
            <p className="text-xs text-zinc-500">
              A content scanner checks the image before it is stored. You sign the request with your wallet, which is
              public. A permanent copy can never be deleted or changed, by you or anyone else.
            </p>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-lg border border-red-800 bg-red-900/20 px-3 py-2 text-sm text-red-400">
          {error}
        </p>
      )}
      <div className="flex items-center gap-3">
        {!resolving && !why && (
          <button type="button" onClick={() => void request()} disabled={!plan || busy} className="sd-btn sd-btn-secondary">
            {busy
              ? step || "Working…"
              : plan?.existing
                ? "Follow this copy"
                : feeLabel
                  ? `Upload and pay ${feeLabel}`
                  : "Upload and request the copy"}
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setFile(null);
            setError(null);
          }}
          disabled={busy}
          className="text-xs text-zinc-400 transition-colors hover:text-white disabled:opacity-50"
        >
          Close
        </button>
      </div>
    </div>
  );
}
