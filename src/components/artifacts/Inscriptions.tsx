"use client";

// Inscriptions: images stored on chain (x/artifact MsgInscribe).
// InscriptionMedia shows one and InscribeImage stores a new one from a picked
// file. The list view is InscriptionsView.tsx.
//
// This file imports nothing from ./shared, which imports it.

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useWallet } from "@/contexts/WalletContext";
import { useChainConfig } from "@/contexts/ChainConfigContext";
import { useContentLicense } from "@/hooks/useContentLicense";
import { useTxAction } from "@/hooks/useTxAction";
import { useSessionPermits } from "@/hooks/useSessionPermits";
import { useVerdict } from "@/hooks/useVerdict";
import SessionKeyOffer from "@/components/SessionKeyOffer";
import { getTxMsgResponses } from "@/lib/api";
import {
  getArtifactParams,
  getInscription,
  getInscriptionByHash,
  invalidateArtifacts,
} from "@/lib/artifactApi";
import { describeTxError } from "@/lib/errors";
import { fitImage, type PreparedImage } from "@/lib/imagePrepare";
import {
  MAX_INSCRIPTION_DIMENSION,
  inscriptionFee,
  inscriptionRecord,
  inscriptionUri,
  loadInscriptionImage,
  type InscriptionLoad,
} from "@/lib/inscription";
import { formatBytes } from "@/lib/storageRules";
import { ArtifactMsgTypeUrls } from "@/lib/tx";
import { formatSpark } from "@/lib/utils";
import type { ArtifactParams, Inscription } from "@/types/artifact";
import { MsgInscribeResponse, type MsgInscribe } from "@sparkdreamnft/sparkdreamjs/sparkdream/artifact/v1/tx";

function failure(prefix: string) {
  return (raw: string) => {
    const nice = describeTxError(raw);
    return nice ? `${prefix}: ${nice}` : `${prefix}.`;
  };
}

// ---- Showing one ----------------------------------------------------------

/**
 * The image of one inscription. It loads on its own once the scanners have
 * cleared it. Before that the viewer may ask for it: the bytes come from this
 * chain's node, so asking shares nothing with a third party, but nobody has
 * looked at the picture yet. A flagged one never loads. Nothing on the chain
 * hides or removes an inscription; a node operator may decline to serve one.
 */
export function InscriptionMedia({ id, size = "lg" }: { id: string; size?: "sm" | "lg" }) {
  // undefined: loading; null: no such inscription.
  const [found, setFound] = useState<{ id: string; rec: Inscription | null } | "error" | undefined>(undefined);
  const [asked, setAsked] = useState(false);
  const [img, setImg] = useState<{ key: string; res: InscriptionLoad } | null>(null);

  useEffect(() => {
    let live = true;
    getInscription(id)
      .then((rec) => live && setFound({ id, rec }))
      .catch(() => live && setFound("error"));
    return () => {
      live = false;
    };
  }, [id]);

  const rec = found && found !== "error" && found.id === id ? found.rec : undefined;
  const verdict = useVerdict(rec ? { record: inscriptionRecord(id), sha256: rec.hash, author: rec.inscriber } : null);
  const blocked = verdict.state === "removed" || verdict.state === "held";
  const want = !!rec && !verdict.imagesDisabled && !blocked && (verdict.state === "clean" || asked);
  const key = rec ? `${id}|${rec.hash}` : "";

  useEffect(() => {
    if (!want || !rec) return;
    let on = true;
    loadInscriptionImage(id, rec.hash).then((res) => on && setImg({ key: `${id}|${rec.hash}`, res }));
    return () => {
      on = false;
    };
  }, [want, id, rec]);

  const res = want && img && img.key === key ? img.res : null;
  const url = res?.ok ? res.url : null;
  const box = size === "sm" ? "h-12 w-12" : "aspect-square w-full max-w-xs";

  const placeholder = (
    <svg
      className={`m-auto text-zinc-600 ${size === "sm" ? "h-5 w-5" : "h-10 w-10"}`}
      aria-label="Image not shown"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.5}
    >
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <circle cx="9" cy="10" r="1.5" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M21 16l-5-5-8 8" />
    </svg>
  );

  const frame = (
    <div
      className={`relative ${box} flex ${size === "sm" ? "shrink-0 rounded-lg bg-zinc-800" : "rounded-xl bg-zinc-900/70"} overflow-hidden`}
    >
      {url ? (
        /* A blob URL of bytes already checked against the record's hash. */
        <Image src={url} alt="" fill sizes={size === "sm" ? "48px" : "320px"} unoptimized className="object-contain" />
      ) : (
        placeholder
      )}
    </div>
  );
  if (size === "sm") return frame;

  let note: React.ReactNode = null;
  if (found === "error") note = "The inscription couldn't be read from the chain.";
  else if (rec === null) note = `There is no inscription #${id}.`;
  else if (blocked) note = "The content scanners flagged this image, so it isn't shown.";
  else if (verdict.imagesDisabled) note = "Images are switched off on this site.";
  else if (res && !res.ok) {
    note =
      res.reason === "withheld"
        ? "This node does not serve this image. Its record is still on the chain."
        : res.reason === "mismatch"
          ? "The node returned a file that doesn't match the inscription's hash, so it isn't shown."
          : "The image couldn't be read from the chain.";
  }

  return (
    <div className="space-y-2">
      {frame}
      {note && <p className="max-w-xs text-xs text-zinc-500">{note}</p>}
      {!note && rec && !want && verdict.reason !== "loading" && (
        <div className="flex max-w-xs flex-wrap items-center gap-2 rounded-lg bg-zinc-900/60 px-3 py-2 text-xs text-zinc-400">
          <span className="min-w-0 flex-1">
            This image is stored on the chain. The content scanners haven&apos;t cleared it yet.
          </span>
          <button type="button" onClick={() => setAsked(true)} className="sd-btn sd-btn-secondary shrink-0">
            Show image
          </button>
        </div>
      )}
      {rec && (
        <p className="max-w-xs text-xs text-zinc-600">
          Inscription #{id}
          {rec.width && rec.height ? `, ${rec.width} x ${rec.height}` : ""}
          {rec.byte_size ? `, ${formatBytes(Number(rec.byte_size))}` : ""}, stored on chain
        </p>
      )}
    </div>
  );
}

// ---- Inscribing -----------------------------------------------------------

interface Draft {
  image: PreparedImage;
  preview: string;
  /** The inscription that already holds these exact bytes, if any. */
  existing: Inscription | null;
}

/**
 * Pick an image, fit it into what the chain stores (PNG or JPEG without
 * transparency or metadata, within the size limits) and inscribe it. Calls
 * onInscribed with the uri and hash to put in a metadata form. When the same
 * bytes are already inscribed, that inscription is used and nothing is signed.
 */
export function InscribeImage({
  onInscribed,
  disabled,
  label = "Inscribe an image on chain",
}: {
  onInscribed: (uri: string, hash: string, id: string) => void;
  disabled?: boolean;
  label?: string;
}) {
  const { address, signAndBroadcast, sessionActive } = useWallet();
  const permits = useSessionPermits();
  const { config } = useChainConfig();
  const license = useContentLicense();
  const { pending, error, clearError, run } = useTxAction();
  const [params, setParams] = useState<ArtifactParams | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [agreed, setAgreed] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    getArtifactParams()
      .then((r) => live && setParams(r.params))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  // A refusal belongs to the identity that signed: drop it when session mode
  // changes who signs.
  useEffect(() => {
    clearError();
  }, [sessionActive, clearError]);

  // Free the preview when the draft goes away.
  useEffect(() => {
    const url = draft?.preview;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [draft]);

  const pick = (file: File | undefined) => {
    if (!file) return;
    run("prepare", async () => {
      const p = params ?? (await getArtifactParams()).params;
      setParams(p);
      if (!p.inscriptions_enabled) throw new Error("Inscribing is switched off on this chain right now.");
      const maxBytes = Number(p.max_inscription_bytes || 0);
      if (!maxBytes) throw new Error("This chain doesn't store inscriptions.");
      const image = await fitImage(file, {
        maxBytes,
        maxSide: MAX_INSCRIPTION_DIMENSION,
        types: ["image/png", "image/jpeg"],
      });
      const existing = await getInscriptionByHash(image.sha256);
      setAgreed(false);
      setDraft({
        image,
        preview: URL.createObjectURL(new Blob([image.bytes as BlobPart], { type: image.contentType })),
        existing,
      });
    }, (raw) => raw || "The picture couldn't be prepared.");
  };

  const close = () => {
    setDraft(null);
    clearError();
    if (input.current) input.current.value = "";
  };

  const useExisting = () => {
    if (!draft?.existing) return;
    onInscribed(inscriptionUri(draft.existing.id), draft.existing.hash, draft.existing.id);
    close();
  };

  const inscribe = () =>
    run("inscribe", async () => {
      if (!address || !draft) return;
      if (!agreed) throw new Error("Confirm the public domain dedication first.");
      const value: MsgInscribe = {
        creator: address,
        contentType: draft.image.contentType,
        data: draft.image.bytes,
        acceptedContentLicense: license.license,
      };
      const txHash = await signAndBroadcast([{ typeUrl: ArtifactMsgTypeUrls.Inscribe, value }]);
      invalidateArtifacts();
      let id: string | null = null;
      try {
        for (const r of await getTxMsgResponses(txHash)) {
          if (r.typeUrl === "/sparkdream.artifact.v1.MsgInscribeResponse") id = MsgInscribeResponse.decode(r.value).id.toString();
        }
      } catch {
        // Fall back to the hash lookup.
      }
      if (!id) id = (await getInscriptionByHash(draft.image.sha256))?.id ?? null;
      if (!id) throw new Error("The image was inscribed, but its id couldn't be read back. Find it under Inscriptions.");
      onInscribed(inscriptionUri(id), draft.image.sha256, id);
      close();
    }, (raw) => (raw.startsWith("Confirm the public") || raw.startsWith("The image was inscribed") ? raw : failure("Couldn't inscribe the image")(raw)));

  const busy = pending !== null;
  const keyCannotInscribe = sessionActive && !permits(ArtifactMsgTypeUrls.Inscribe);
  const fee = draft ? inscriptionFee(params?.inscription_fee_per_byte, draft.image.bytes.length) : BigInt(0);
  const denom = config.displayDenom;

  return (
    <div className="space-y-2">
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => pick(e.target.files?.[0])}
      />
      <SessionKeyOffer typeUrl={ArtifactMsgTypeUrls.Inscribe} action="inscribe images" />
      {keyCannotInscribe && (
        <p className="text-xs text-amber-300">
          This session key isn&apos;t allowed to inscribe. Switch off session mode to inscribe with your main wallet.
        </p>
      )}
      {!draft && (
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={disabled || busy || !address}
          className="text-xs text-zinc-400 hover:text-zinc-200 disabled:opacity-50"
        >
          {pending === "prepare" ? "Preparing the picture…" : `+ ${label}`}
        </button>
      )}
      {error && !draft && <p className="text-xs text-red-400">{error}</p>}
      {draft && (
        <div className="space-y-3 rounded-lg border border-zinc-700 bg-zinc-900/50 p-3">
          <div className="flex gap-3">
            <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-lg bg-zinc-800">
              <Image src={draft.preview} alt="" fill sizes="96px" unoptimized className="object-contain" />
            </div>
            <div className="min-w-0 space-y-1 text-xs text-zinc-400">
              <p className="text-sm text-zinc-200">
                {draft.image.width} x {draft.image.height}, {formatBytes(draft.image.bytes.length)},{" "}
                {draft.image.contentType === "image/png" ? "PNG" : "JPEG"}
              </p>
              {draft.image.changes.map((c) => (
                <p key={c}>{c}</p>
              ))}
              <p className="break-all font-mono text-[11px] text-zinc-500">{draft.image.sha256}</p>
            </div>
          </div>
          {draft.existing ? (
            <>
              <p className="text-xs text-zinc-400">
                This exact file is already on the chain as inscription #{draft.existing.id}. Using it costs nothing.
              </p>
              <div className="flex gap-2">
                <button type="button" onClick={useExisting} className="sd-btn sd-btn-primary">
                  Use inscription #{draft.existing.id}
                </button>
                <button type="button" onClick={close} className="sd-btn sd-btn-secondary">
                  Cancel
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-xs text-zinc-400">
                Inscribing burns {formatSpark(fee)} {denom} and can&apos;t be undone: nobody can edit or delete an
                inscription, including you. Content scanners check it, and sites don&apos;t show one they flag.
              </p>
              <label className="flex items-start gap-2 text-xs text-zinc-300">
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                  disabled={busy}
                  className="mt-0.5"
                />
                <span>{license.dedication}</span>
              </label>
              {error && <p className="text-xs text-red-400">{error}</p>}
              <div className="flex gap-2">
                <button type="button" onClick={inscribe} disabled={busy || !agreed} className="sd-btn sd-btn-primary">
                  {pending === "inscribe" ? "Inscribing…" : "Inscribe"}
                </button>
                <button type="button" onClick={close} disabled={busy} className="sd-btn sd-btn-secondary">
                  Cancel
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
