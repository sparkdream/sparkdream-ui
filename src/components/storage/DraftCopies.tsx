"use client";

import { useEffect, useMemo, useState } from "react";
import { useChainConfig } from "@/contexts/ChainConfigContext";
import { useWallet } from "@/contexts/WalletContext";
import { useStorageCopy } from "@/hooks/useStorageCopy";
import { bodyFormat, bodyImages } from "@/lib/contentScan/bodyFormat";
import { retargetCopyLink, type CopyLink } from "@/lib/contentScan/bodyImages";
import { arweaveGateway, imageGone, loadVerifiedImage } from "@/lib/contentScan/media";
import { copiesInBody, type DraftCopy } from "@/lib/dreamDraft";
import { uploadBlob, uploadImage } from "@/lib/imageUpload/client";
import { myUploadSha, rememberUpload } from "@/lib/imageUpload/myUploads";
import { copyArweaveUri, copyFailed, copyFetchTarget, copyMade, findCopyRequest } from "@/lib/storageCopy";
import { quoteStorageFee } from "@/lib/storageApi";
import { requestCopyMsg, type StorageMsg } from "@/lib/storageMsgs";
import { formatSpark } from "@/lib/utils";
import CopyProgress from "./CopyProgress";
import { shortHash } from "./shared";

// What the forms that write a dream share about its permanent copies: which
// ones the text still links to, whether the dream is held back for them, the
// body and the messages to publish with, and the repair of an image this
// site no longer stores.

/** What a form needs to know about one copy it is waiting for. */
export interface CopyReport {
  /** "ready": the copy exists and this browser fetched it and checked its hash. */
  state: "progress" | "ready" | "failed";
  /** The copy's own address, once ready. */
  arUri?: string;
}

// How long to leave a made copy that didn't check out before fetching it
// again: a gateway can take a while to serve a fresh upload.
const RECHECK_COPY_MS = 30_000;

/**
 * One permanent copy the dream waits for: where it has got to, and, once the
 * operator says it is made, this browser's own check that the copy is there
 * and is the file that was asked for. The dream names the copy only after
 * that check, so the proof does not rest on the operator's word.
 */
function WaitingCopy({ copy, onReport }: { copy: DraftCopy; onReport: (sha256: string, r: CopyReport) => void }) {
  const state = useStorageCopy(copy.sha256);
  const r = state.copy?.request;
  const made = copyMade(r);
  const failed = copyFailed(r);
  const arUri = copyArweaveUri(state.copy);
  const [checked, setChecked] = useState<"no" | "ok" | "retrying">("no");

  useEffect(() => {
    if (!made || !state.copy || checked === "ok") return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const run = async () => {
      const target = copyFetchTarget(state.copy, await arweaveGateway());
      const res = target ? await loadVerifiedImage(target, copy.sha256, { fallback: false }).catch(() => null) : null;
      if (!live) return;
      if (res?.ok) setChecked("ok");
      else {
        setChecked("retrying");
        timer = setTimeout(run, RECHECK_COPY_MS);
      }
    };
    void run();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
    // The locator names the copy; a new one is a new copy to check.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [made, r?.locator, copy.sha256]);

  const ready = made && checked === "ok" && !!arUri;
  useEffect(() => {
    onReport(copy.sha256, ready ? { state: "ready", arUri: arUri! } : failed ? { state: "failed" } : { state: "progress" });
    // onReport only sets state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [copy.sha256, ready, failed, arUri]);

  return (
    <li className="space-y-1.5 rounded-lg bg-zinc-900/60 p-3">
      <p className="text-xs text-zinc-400">
        File <span className="font-mono">{shortHash(copy.sha256)}</span>
      </p>
      <CopyProgress state={state} link />
      {made && (
        <p className={`text-xs ${checked === "ok" ? "text-emerald-300" : "text-zinc-400"}`}>
          {checked === "ok"
            ? "Fetched from Arweave and checked: it is the file you uploaded."
            : checked === "retrying"
              ? "The copy is not served yet, or does not match. Checking again shortly."
              : "Fetching the copy to check it…"}
        </p>
      )}
    </li>
  );
}

export interface DraftCopies {
  /** The copies the text still links to: an image taken out is not waited for and its request is not sent. */
  active: DraftCopy[];
  waiting: DraftCopy[];
  /** Copies whose request goes with the dream. */
  withDream: DraftCopy[];
  /** A copy that is neither checked nor over holds the dream back. */
  holding: boolean;
  failed: DraftCopy[];
  report: (sha256: string, r: CopyReport) => void;
  /** The body to publish: each checked copy named by its own address. */
  finalBody: (body: string) => string;
  /**
   * The requests to send with the dream, one per file nobody has asked for
   * yet. A draft can be days old, so each is checked again first: it throws,
   * in words for the member, when the fee has risen above what they agreed
   * to or the file to copy is no longer where the request would point.
   */
  requestMsgs: (requester: string) => Promise<StorageMsg[]>;
  reset: () => void;
}

export function useDraftCopies(body: string, copies: DraftCopy[]): DraftCopies {
  const { config } = useChainConfig();
  const [reports, setReports] = useState<Record<string, CopyReport>>({});
  const report = (sha256: string, r: CopyReport) =>
    setReports((prev) => (prev[sha256]?.state === r.state && prev[sha256]?.arUri === r.arUri ? prev : { ...prev, [sha256]: r }));
  const active = copiesInBody(body, copies);
  const waiting = active.filter((c) => c.mode === "wait");
  const withDream = active.filter((c) => c.mode === "now");
  return {
    active,
    waiting,
    withDream,
    holding: waiting.some((c) => (reports[c.sha256]?.state ?? "progress") === "progress"),
    failed: waiting.filter((c) => reports[c.sha256]?.state === "failed"),
    report,
    // A copy that exists and was checked here is named by its own address;
    // one still on its way keeps the address it is being copied from, and
    // readers find the copy through its request once it is made.
    finalBody: (text) => {
      let out = text;
      for (const c of active) {
        const ar = reports[c.sha256]?.state === "ready" ? reports[c.sha256]?.arUri : undefined;
        if (ar) out = retargetCopyLink(out, c.sha256, ar);
      }
      return out;
    },
    requestMsgs: async (requester) => {
      const msgs: StorageMsg[] = [];
      for (const c of withDream) {
        // One request per file: one someone sent in the meantime is used as it is.
        if (!c.maxFee || (await findCopyRequest(c.sha256).catch(() => null))) continue;
        // The fee was quoted when the image was added. If it rose since, the
        // chain would refuse the whole transaction, dream included, so the
        // member is told here instead. A quote that can't be read holds
        // nothing back: the saved ceiling still protects them.
        const quote = await quoteStorageFee(c.backend, c.contentType, c.sizeBytes).catch(() => null);
        if (quote && /^[0-9]+$/.test(quote.total) && BigInt(quote.total) > BigInt(c.maxFee)) {
          throw new Error(
            `The fee for the permanent copy rose from ${formatSpark(c.maxFee)} to ${formatSpark(quote.total)} ${config.displayDenom} since you added the image. Take the image out and add it again to agree to the new fee.`
          );
        }
        // The request fee is burned as soon as the request is sent, so the
        // file has to be there for an operator to copy.
        const source = await loadVerifiedImage(c.sourceUrl, c.sha256, { fallback: false }).catch(() => null);
        if (source && imageGone(source)) {
          throw new Error(
            "The file for the permanent copy is no longer stored on this site, so the copy could not be made. Take the image out and add it again."
          );
        }
        msgs.push(
          requestCopyMsg({
            requester,
            backend: c.backend,
            sha256: c.sha256,
            sizeBytes: c.sizeBytes,
            contentType: c.contentType,
            url: c.sourceUrl,
            maxFee: c.maxFee,
          })
        );
      }
      return msgs;
    },
    reset: () => setReports({}),
  };
}

/** The copies a dream waits for, with their progress. `what` names what is published: "dream" or "changes". */
export function WaitingCopiesPanel({ copies, what = "dream" }: { copies: DraftCopies; what?: "dream" | "changes" }) {
  const { waiting, holding, failed, report } = copies;
  const [asked, setAsked] = useState(false);
  if (waiting.length === 0) return null;
  // Only rendered once a draft has been read in the browser, so Notification is there to ask.
  const canNotify = !asked && typeof Notification !== "undefined" && Notification.permission === "default";
  const subject = what === "dream" ? "Your dream" : "Your changes";
  return (
    <div className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-900/30 p-4">
      <div>
        <p className="text-sm font-medium text-zinc-200">
          {holding
            ? waiting.length === 1
              ? "Waiting for the permanent copy"
              : "Waiting for the permanent copies"
            : failed.length > 0
              ? "A permanent copy was not made"
              : what === "dream"
                ? "Ready to publish"
                : "Ready to save"}
        </p>
        <p className="mt-1 text-xs text-zinc-500">
          {holding
            ? `${subject} ${what === "dream" ? "is" : "are"} saved in this browser. You can leave this page and come back: ${what === "dream" ? "it can be published" : "they can be saved"} once every copy exists and has been checked here.`
            : failed.length > 0
              ? `You can ${what === "dream" ? "publish" : "save"} without that copy, ask for it again from the Storage page, or take the image out.`
              : `Every copy exists and was fetched and checked here. ${subject} will name each copy by its Arweave address.`}
        </p>
      </div>
      <ul className="space-y-2">
        {waiting.map((c) => (
          <WaitingCopy key={c.sha256} copy={c} onReport={report} />
        ))}
      </ul>
      {holding && canNotify && (
        <button
          type="button"
          className="text-xs text-indigo-300 underline"
          onClick={() => void Notification.requestPermission().then(() => setAsked(true))}
        >
          Tell me when it is ready
        </button>
      )}
    </div>
  );
}

// ---- Images this site no longer stores -------------------------------------------

/** An uploaded image in the text that its address no longer serves. */
export interface LostImage {
  uri: string;
  /** The hash of what was uploaded there. */
  sha256: string;
  /** Its permanent copy, when it links to one: what it can be restored from. */
  copy?: CopyLink;
}

/**
 * The images in a body that this browser uploaded and that no longer load.
 * The site drops an uploaded image that no published dream shows after a
 * couple of days (scripts/images-gc.mts), so a draft kept longer than that
 * can name an image that is gone. Only a plain "not there" or "a different
 * file" counts: a slow or unreachable host says nothing.
 */
export function useLostImages(body: string, contentType: number): { lost: LostImage[]; recheck: () => void } {
  const [gone, setGone] = useState<Record<string, boolean>>({});
  const [round, setRound] = useState(0);
  const images = useMemo(() => bodyImages(body, bodyFormat(contentType)), [body, contentType]);
  const mine = images.map((i) => ({ ...i, sha256: myUploadSha(i.uri) })).filter((i) => i.sha256 !== "");
  const key = mine.map((i) => `${i.uri}|${i.sha256}`).join(" ");

  useEffect(() => {
    if (!key) return;
    let live = true;
    for (const entry of key.split(" ")) {
      const at = entry.lastIndexOf("|");
      const uri = entry.slice(0, at);
      const sha = entry.slice(at + 1);
      loadVerifiedImage(uri, sha, { fallback: false })
        .catch(() => null)
        .then((res) => {
          if (!live || !res) return;
          const missing = imageGone(res);
          setGone((prev) => (!!prev[uri] === missing ? prev : { ...prev, [uri]: missing }));
        });
    }
    return () => {
      live = false;
    };
  }, [key, round]);

  return {
    lost: mine.filter((i) => gone[i.uri]).map((i) => ({ uri: i.uri, sha256: i.sha256, copy: i.copy })),
    recheck: () => setRound((n) => n + 1),
  };
}

/**
 * Says which uploaded images are gone and puts back the ones that have a
 * permanent copy: the copied file is fetched, checked against its hash and
 * uploaded again, and the text is pointed at the new image.
 */
export function LostImagesNotice({
  lost,
  body,
  onChange,
  onRestored,
}: {
  lost: LostImage[];
  body: string;
  onChange: (next: string) => void;
  onRestored: () => void;
}) {
  const { address, signerAddress } = useWallet();
  const { config } = useChainConfig();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (lost.length === 0) return null;
  const restorable = lost.filter((l) => l.copy);

  const restore = async () => {
    if (!address) return;
    setBusy(true);
    setError(null);
    try {
      const who = { chainId: config.chainId, address, signer: signerAddress ?? undefined };
      const gateway = await arweaveGateway();
      let next = body;
      for (const l of restorable) {
        const copy = l.copy!;
        const found = await findCopyRequest(copy.sha256).catch(() => null);
        const targets = [copyFetchTarget(found, gateway), copy.target].filter((t): t is string => !!t);
        let url: string | null = null;
        for (const t of [...new Set(targets)]) {
          const res = await loadVerifiedImage(t, copy.sha256, { fallback: false }).catch(() => null);
          if (res?.ok) {
            url = res.url;
            break;
          }
        }
        if (!url) throw new Error("its permanent copy could not be fetched yet");
        const blob = await (await fetch(url)).blob();
        if (copy.sha256 === l.sha256) {
          // The image was the copied file itself: the same bytes go back to the same address.
          const done = await uploadBlob(blob, who);
          rememberUpload(done.url, done.sha256);
          if (done.url !== l.uri) next = next.split(l.uri).join(done.url);
        } else {
          const done = await uploadImage(blob, who);
          next = next.split(l.uri).join(done.url);
        }
      }
      if (next !== body) onChange(next);
      onRestored();
    } catch (err) {
      setError(err instanceof Error ? err.message : "the upload didn't go through");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 rounded-lg border border-amber-800/70 bg-amber-900/10 px-4 py-3 text-sm text-amber-300">
      <p>
        {lost.length === 1 ? "An image in this dream is" : `${lost.length} images in this dream are`} no longer stored on
        this site. Uploaded images that are not published within a couple of days are removed.
        {restorable.length === lost.length
          ? " It can be put back from its permanent copy."
          : restorable.length > 0
            ? " Those with a permanent copy can be put back from it; take the others out and add them again."
            : " Take it out of the text and add it again."}
      </p>
      {restorable.length > 0 && (
        <button type="button" onClick={() => void restore()} disabled={busy} className="sd-btn sd-btn-secondary">
          {busy ? "Restoring…" : "Restore from the permanent copy"}
        </button>
      )}
      {error && <p className="text-xs text-red-300">It was not restored: {error}.</p>}
    </div>
  );
}
