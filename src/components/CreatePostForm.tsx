"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useWallet } from "@/contexts/WalletContext";
import { MsgTypeUrls } from "@/lib/tx";
import { buildCreateTagMsgs, useCanCreateTags, useTagRegistry } from "@/lib/tags";
import { getRepParams, invalidatePostsLists } from "@/lib/api";
import { parseDreamToUdream } from "@/lib/utils";
import { ContentType, CONTENT_TYPE_INFO } from "@/types/blog";
import NumberInput from "@/components/NumberInput";
import TagPicker from "@/components/contribute/TagPicker";
import { useDreamDenom } from "@/hooks/useDreamDenom";
import AnonymousToggle from "@/components/AnonymousToggle";
import { SHIELD_PHASE_LABELS, useAnonymousSubmit } from "@/hooks/useShieldIdentity";
import ContentLicenseNotice from "@/components/license/ContentLicenseNotice";
import MediaWriteNotice from "@/components/MediaWriteNotice";
import { BodyImagePreviews } from "@/components/content/BodyWithImages";
import ImageInsert from "@/components/content/ImageInsert";
import { bodyFormat } from "@/lib/contentScan/bodyFormat";
import { useMediaGate } from "@/hooks/useMediaGate";
import { labelBody } from "@/lib/mediaLabels";
import { describeTxError } from "@/lib/errors";
import { useChainConfig } from "@/contexts/ChainConfigContext";
import { LostImagesNotice, WaitingCopiesPanel, useDraftCopies, useLostImages } from "@/components/storage/DraftCopies";
import { buildCopyImageMarkdown } from "@/lib/contentScan/bodyImages";
import { arweaveGateway, loadVerifiedImage } from "@/lib/contentScan/media";
import { clearDraft, copiesNamedInBody, loadDraft, saveDraft, type DraftCopy } from "@/lib/dreamDraft";
import { invalidateStorage } from "@/lib/storageApi";
import { copyArweaveUri, copyFetchTarget } from "@/lib/storageCopy";
import { deferEffect } from "@/lib/deferEffect";

interface CreatePostFormProps {
  onCreated?: () => void;
  onCancel?: () => void;
  /** A copy request's id: start from the image it copied (the Storage page's "Write a dream with this image"). */
  fromCopy?: string;
  /** The image of `fromCopy` is in the text: the request should not be started from again. */
  onFromCopyAdded?: () => void;
}

function formatMicroDream(amount: string): string {
  try {
    const n = BigInt(amount);
    const whole = n / BigInt(1_000_000);
    const frac = n % BigInt(1_000_000);
    if (frac === BigInt(0)) return whole.toLocaleString();
    return `${whole.toLocaleString()}.${frac.toString().padStart(6, "0").replace(/0+$/, "")}`;
  } catch {
    return amount;
  }
}

export default function CreatePostForm({ onCreated, onCancel, fromCopy, onFromCopyAdded }: CreatePostFormProps = {}) {
  const dream = useDreamDenom();
  const router = useRouter();
  const { address, connected, signAndBroadcast, signerAddress, sessionActive } = useWallet();
  const { config: chain } = useChainConfig();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [contentType, setContentType] = useState<number>(ContentType.TEXT);
  const [minReplyTrustLevel, setMinReplyTrustLevel] = useState(0);
  const [authorBond, setAuthorBond] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const { tags: availableTags, loading: loadingTags, refresh: refreshTags } = useTagRegistry();
  const canCreateTags = useCanCreateTags(address);
  const [maxBond, setMaxBond] = useState<string | null>(null);
  const [anonymous, setAnonymous] = useState(false);
  // An image picked in the image box but not yet placed in the body.
  const [imagePending, setImagePending] = useState(false);
  // The permanent copies this member asked for while writing. A copy's
  // request names its requester on chain next to the file, so such an image
  // in an anonymous dream would say who wrote it.
  const [copies, setCopies] = useState<DraftCopy[]>([]);
  const draftCopies = useDraftCopies(body, copies);
  const { waiting, withDream, holding } = draftCopies;
  // Any trace of the image counts, not only its link to the copy: the picture
  // alone, or the copied file's address, is what the public request names.
  const namedImage = anonymous && copiesNamedInBody(body, copies).length > 0;
  // Uploaded images this site has dropped since they were added (a draft
  // kept for days): the dream is held until they are put back or taken out.
  const { lost, recheck: recheckImages } = useLostImages(body, contentType);
  // The draft is kept in this browser (lib/dreamDraft.ts). Nothing is saved
  // until what was kept has been read, or an empty form would overwrite it.
  const [draftRead, setDraftRead] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const { submit: submitAnonymously, phase: anonPhase, shield } = useAnonymousSubmit();
  // The chain labels the body as stored (trimmed, as sent below) and gates
  // media writes on trust level or an author bond (docs/content-scanning.md §9).
  const mediaFlags = labelBody(contentType, body.trim());
  const mediaGate = useMediaGate({
    module: "blog",
    flags: mediaFlags,
    address,
    anonymous,
    authorBond: parseDreamToUdream(authorBond),
    bondAllowed: true,
  });

  useEffect(() => {
    getRepParams()
      .then((res) => {
        const raw = (res.params as Record<string, unknown>)?.max_author_bond_per_content;
        if (typeof raw === "string" && raw) setMaxBond(raw);
      })
      .catch(() => {});
  }, []);

  const draftOwner = address ? `${chain.chainId}|${address}` : null;
  // The save that is still waiting for its delay, so that closing the form
  // or switching account writes it at once instead of dropping it.
  const pendingSave = useRef<(() => void) | null>(null);
  useEffect(() => deferEffect(() => {
    if (!address || draftRead === draftOwner) return;
    // Another account's draft was open: its last words go under its own key
    // before the form is handed to this one.
    pendingSave.current?.();
    const d = loadDraft(chain.chainId, address);
    if (d || draftRead !== null) {
      // With nothing kept for this account the form is emptied, or the other
      // account's dream, and its copies, would be saved and published as this one's.
      setTitle(d?.title ?? "");
      setBody(d?.body ?? "");
      setContentType(d?.contentType ?? ContentType.TEXT);
      setTags(d?.tags ?? []);
      setMinReplyTrustLevel(d?.minReplyTrustLevel ?? 0);
      setAuthorBond(d?.authorBond ?? "");
      setCopies(d?.copies ?? []);
      setRestored(!!d);
      setConfirmDiscard(false);
      setError(null);
    }
    setDraftRead(draftOwner);
  }), [address, chain.chainId, draftOwner, draftRead]);

  useEffect(() => {
    if (!address || draftRead !== draftOwner) return;
    const save = () => {
      pendingSave.current = null;
      saveDraft(chain.chainId, address, { title, body, contentType, tags, minReplyTrustLevel, authorBond, copies });
    };
    pendingSave.current = save;
    const timer = setTimeout(save, 400);
    return () => clearTimeout(timer);
  }, [address, chain.chainId, draftOwner, draftRead, title, body, contentType, tags, minReplyTrustLevel, authorBond, copies]);
  // "Closing keeps your draft": what was typed just before the form closed is written too.
  useEffect(() => () => pendingSave.current?.(), []);

  // Starting from an image that already has a permanent copy: the copy is
  // fetched and checked against its hash, a small version is uploaded for the
  // dream to show, and the image goes in linked to the copy.
  const [copyStart, setCopyStart] = useState<{ id: string; state: "working" | "done" | "error"; message?: string } | null>(null);
  useEffect(() => deferEffect(() => {
    if (!fromCopy || !address || draftRead !== draftOwner || copyStart?.id === fromCopy) return;
    setCopyStart({ id: fromCopy, state: "working" });
    let live = true;
    (async () => {
      const [{ getStorageRequest, listStorageBackends }, { uploadImage }] = await Promise.all([
        import("@/lib/storageApi"),
        import("@/lib/imageUpload/client"),
      ]);
      const r = (await getStorageRequest(fromCopy)).request;
      const backend = (await listStorageBackends()).find((b) => b.name === r.backend);
      const found = backend ? { request: r, backend, withheld: false } : null;
      const ar = copyArweaveUri(found);
      const target = copyFetchTarget(found, await arweaveGateway());
      if (!ar || !target) throw new Error("That request has no copy yet.");
      if (!live) return;
      if (body.includes(`"sha256:${r.sha256}"`)) {
        setCopyStart({ id: fromCopy, state: "done" });
        onFromCopyAdded?.();
        return;
      }
      const got = await loadVerifiedImage(target, r.sha256, { fallback: false });
      if (!got.ok) throw new Error("The copy could not be fetched and checked. Try again later.");
      const blob = await (await fetch(got.url)).blob();
      const done = await uploadImage(blob, { chainId: chain.chainId, address, signer: signerAddress ?? undefined });
      const md = buildCopyImageMarkdown(done.url, "", { target: ar, sha256: r.sha256 });
      if (!md) throw new Error("The image's address can't be used here.");
      if (!live) return;
      setBody((prev) => (prev.trim() ? `${prev.replace(/\n+$/, "")}\n${md}\n` : `${md}\n`));
      // Known to the form, so the image is kept out of an anonymous dream.
      setCopies((prev) => [
        ...prev.filter((p) => p.sha256 !== r.sha256),
        { sha256: r.sha256, backend: r.backend, displayUrl: done.url, sourceUrl: target, sizeBytes: Number(r.size_bytes) || 0, contentType: r.content_type, mode: "now" },
      ]);
      setCopyStart({ id: fromCopy, state: "done" });
      onFromCopyAdded?.();
    })().catch((err) => {
      if (live) setCopyStart({ id: fromCopy, state: "error", message: err instanceof Error ? err.message : "The image could not be added." });
    });
    return () => {
      live = false;
      // A run cut short (the account changed under it) is forgotten, so the
      // next one starts over instead of leaving "Adding the image" up for good.
      setCopyStart((s) => (s?.id === fromCopy && s.state === "working" ? null : s));
    };
    // Runs once per request id, after the kept draft has been read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [fromCopy, address, draftRead, draftOwner]);

  const discard = () => {
    pendingSave.current = null;
    if (address) clearDraft(chain.chainId, address);
    setTitle("");
    setBody("");
    setTags([]);
    setAuthorBond("");
    setCopies([]);
    draftCopies.reset();
    setRestored(false);
    setConfirmDiscard(false);
    if (onCancel) onCancel();
  };

  const handleSubmit = async (e: React.FormEvent, opts: { withoutWaiting?: boolean } = {}) => {
    e.preventDefault();
    if (!connected || !title.trim() || !body.trim() || imagePending) return;
    if ((holding && !opts.withoutWaiting) || lost.length > 0) return;
    if (mediaGate.blockReason) {
      setError(mediaGate.blockReason);
      return;
    }
    if (namedImage) return;

    setSubmitting(true);
    setError(null);

    try {
      const finalBody = draftCopies.finalBody(body.trim());
      // The requests that go with the dream, in the transaction that publishes it.
      const copyMsgs = anonymous ? [] : await draftCopies.requestMsgs(address!);
      if (copyMsgs.length > 0 && sessionActive) {
        throw new Error(
          "The request for the permanent copy can't be signed with a session key. Switch off session mode and publish with your main wallet, or take the image out."
        );
      }
      const value: Record<string, unknown> = {
        creator: address,
        title: title.trim(),
        body: finalBody,
        contentType,
        minReplyTrustLevel,
        // MsgCreatePost.initiative_id is uint64, so sparkdreamjs's amino
        // override compares `message.initiativeId !== BigInt(0)`. Passing the
        // JS number 0 made that ternary truthy (Number !== BigInt is always
        // true) and signed `"initiative_id":"0"` — but the chain's aminojson
        // omits uint64 zeros as proto3 defaults, so sigverify failed as
        // "unauthorized" on every Imaginarium post. Omit the field so the
        // override returns `undefined?.toString() = undefined` and aminojson
        // drops it on both sides; fromAmino still seeds initiativeId to
        // BigInt(0) via createBaseMsgCreatePost for the proto round-trip.
        tags,
      };
      const bondUdream = parseDreamToUdream(authorBond);
      if (bondUdream && bondUdream !== "0") {
        value.authorBond = bondUdream;
      }

      const tagMsgs = buildCreateTagMsgs(address!, tags, availableTags);
      if (anonymous) {
        // One message per anonymous exec, signed by the shield module: no tag
        // creation alongside it, and no bond (it would lock the shield's DREAM).
        if (tagMsgs.length > 0) {
          throw new Error("New tags can't be created anonymously. Pick existing tags or post without them.");
        }
        delete value.authorBond;
        await submitAnonymously(MsgTypeUrls.CreatePost, (shieldAddress) => ({ ...value, creator: shieldAddress }));
        pendingSave.current = null;
        clearDraft(chain.chainId, address!);
        invalidatePostsLists(address!);
        if (onCreated) onCreated();
        else router.push("/imaginarium");
        return;
      }
      await signAndBroadcast([
        ...tagMsgs,
        ...copyMsgs,
        { typeUrl: MsgTypeUrls.CreatePost, value },
      ]);
      if (copyMsgs.length > 0) invalidateStorage();
      pendingSave.current = null;
      clearDraft(chain.chainId, address!);
      invalidatePostsLists(address!);
      if (tagMsgs.length > 0) refreshTags();
      if (onCreated) onCreated();
      else router.push("/imaginarium");
    } catch (err) {
      setError(describeTxError(err, { dreamDenom: dream }) || "Failed to publish dream");
    } finally {
      setSubmitting(false);
    }
  };

  if (!connected) {
    return (
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-8 text-center">
        <p className="text-zinc-400">Connect your wallet to publish a dream</p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {copyStart && copyStart.state !== "done" && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${copyStart.state === "error" ? "border-red-800 bg-red-900/20 text-red-300" : "border-zinc-800 bg-zinc-900/40 text-zinc-300"}`}
        >
          {copyStart.state === "error"
            ? `The image of copy request #${copyStart.id} was not added: ${copyStart.message}`
            : `Adding the image of copy request #${copyStart.id}. Your wallet may ask you to sign the upload.`}
        </div>
      )}
      {restored && (
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 px-4 py-3 text-sm text-zinc-300">
          This is the dream you were writing, kept in this browser.
        </div>
      )}
      <div>
        <label htmlFor="title" className="mb-1.5 block text-sm font-medium text-zinc-300">
          Title
        </label>
        <input
          id="title"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Dream title"
          maxLength={256}
          className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-4 py-2.5 text-white placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
        />
      </div>

      <div>
        <label htmlFor="contentType" className="mb-1.5 block text-sm font-medium text-zinc-300">
          Content type
        </label>
        <select
          id="contentType"
          value={contentType}
          onChange={(e) => setContentType(Number(e.target.value))}
          className="sd-select w-full"
        >
          {Object.entries(CONTENT_TYPE_INFO).map(([val, info]) => (
            <option key={val} value={val}>
              {info.label}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="body" className="mb-1.5 block text-sm font-medium text-zinc-300">
          Content
        </label>
        <textarea
          id="body"
          ref={bodyRef}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Write your dream..."
          rows={10}
          className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-4 py-3 text-white placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
        />
        <p className="mt-1 text-xs text-zinc-600">
          {body.length} characters
        </p>
        <div className="mt-2">
          <ImageInsert
            body={body}
            onChange={setBody}
            textareaRef={bodyRef}
            anonymous={anonymous}
            onPendingChange={setImagePending}
            copyModes
            onCopy={(c) => setCopies((prev) => [...prev.filter((p) => p.sha256 !== c.sha256), c])}
          />
        </div>
        <BodyImagePreviews text={body} format={bodyFormat(contentType)} />
      </div>

      <div>
        <label className="mb-1.5 block text-sm font-medium text-zinc-300">Tags</label>
        <TagPicker
          options={availableTags}
          value={tags}
          onChange={setTags}
          placeholder={canCreateTags ? "Select or create tags..." : "Select tags..."}
          loading={loadingTags}
          allowCreate={canCreateTags}
        />
        {canCreateTags && (
          <p className="mt-1 text-xs text-zinc-600">
            New tags burn a small {dream} fee per tag and are added to the shared registry.
          </p>
        )}
      </div>

      <button
        type="button"
        onClick={() => setShowAdvanced(!showAdvanced)}
        className="text-xs text-zinc-500 transition-colors hover:text-zinc-300"
      >
        {showAdvanced ? "Hide" : "Show"} advanced options
      </button>

      {/* Kept open while media needs the bond path, so the bond field is in reach. */}
      {(showAdvanced || mediaGate.needsBond) && (
        <div className="space-y-4 rounded-lg border border-zinc-800 bg-zinc-900/30 p-4">
          <div>
            <label htmlFor="minReplyTrustLevel" className="mb-1.5 block text-sm font-medium text-zinc-300">
              Minimum reply trust level
            </label>
            <select
              id="minReplyTrustLevel"
              value={minReplyTrustLevel}
              onChange={(e) => setMinReplyTrustLevel(Number(e.target.value))}
              className="sd-select w-full"
            >
              <option value={-1}>-1 (No restriction)</option>
              <option value={0}>0 (Default)</option>
              <option value={1}>1 (Basic)</option>
              <option value={2}>2 (Established)</option>
              <option value={3}>3 (Trusted)</option>
              <option value={4}>4 (Highly trusted)</option>
            </select>
            <p className="mt-1 text-xs text-zinc-600">
              Minimum trust level required to reply to this dream
            </p>
          </div>

          {!anonymous && (
          <div>
            <label htmlFor="authorBond" className="mb-1.5 block text-sm font-medium text-zinc-300">
              Author bond ({dream})
            </label>
            <NumberInput
              id="authorBond"
              min="0"
              value={authorBond}
              onChange={(e) => setAuthorBond(e.target.value)}
              placeholder="0"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-4 py-2.5 text-white placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
            <p className="mt-1 text-xs text-zinc-600">
              Optional {dream} amount to lock as an author bond. No minimum
              {maxBond && `; up to ${formatMicroDream(maxBond)} ${dream}`}.
            </p>
          </div>
          )}
        </div>
      )}

      <AnonymousToggle
        typeUrl={MsgTypeUrls.CreatePost}
        checked={anonymous}
        onChange={setAnonymous}
        shield={shield}
        note="Anonymous dreams can't create new tags or carry an author bond, and they expire unless staked conviction keeps them alive."
      />

      {namedImage && (
        <div className="rounded-lg border border-amber-800/70 bg-amber-900/10 px-4 py-3 text-sm text-amber-300">
          This dream has an image you requested a permanent copy of. That request is public and shows your address
          next to the image, so the dream would not be anonymous. Remove the image or post under your name.
        </div>
      )}

      {imagePending && (
        <div className="rounded-lg border border-amber-800/70 bg-amber-900/10 px-4 py-3 text-sm text-amber-300">
          You picked an image that has not been added yet. Finish adding it in the image box above, or cancel it
          there, before you publish.
        </div>
      )}

      <LostImagesNotice lost={lost} body={body} onChange={setBody} onRestored={recheckImages} />

      <WaitingCopiesPanel copies={draftCopies} />

      {withDream.some((c) => c.maxFee) && !anonymous && (
        <p className="text-xs text-zinc-500">
          {withDream.filter((c) => c.maxFee).length === 1 ? "The request for the permanent copy is" : "The requests for the permanent copies are"} sent and
          paid when you publish, in the same signature. A session key can&apos;t sign it.
        </p>
      )}

      <MediaWriteNotice flags={mediaFlags} gate={mediaGate} noun="dream" />

      {error && (
        <div className="rounded-lg border border-red-800 bg-red-900/20 px-4 py-3 text-sm text-red-400">
          {error}
        </div>
      )}

      <ContentLicenseNotice what="Your dream" />
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={submitting || !title.trim() || !body.trim() || !!mediaGate.blockReason || namedImage || imagePending || holding || lost.length > 0}
          className="sd-btn-gold px-6 py-2.5"
        >
          {anonPhase
            ? SHIELD_PHASE_LABELS[anonPhase]
            : submitting
              ? "Publishing..."
              : holding
                ? "Waiting for the copy"
                : anonymous
                  ? "Publish anonymously"
                  : "Publish dream"}
        </button>
        {holding && (
          <button
            type="button"
            disabled={submitting || !title.trim() || !body.trim() || !!mediaGate.blockReason || namedImage || imagePending || lost.length > 0}
            onClick={(e) => void handleSubmit(e, { withoutWaiting: true })}
            className="rounded-lg px-4 py-2.5 text-sm text-zinc-300 underline transition-colors hover:text-white disabled:opacity-50"
          >
            Publish now without waiting
          </button>
        )}
        <button
          type="button"
          onClick={() => (onCancel ? onCancel() : router.back())}
          className="rounded-lg px-4 py-2.5 text-sm text-zinc-400 transition-colors hover:text-white"
        >
          {title.trim() || body.trim() ? "Close" : "Cancel"}
        </button>
        {(title.trim() || body.trim() || copies.length > 0) && !confirmDiscard && (
          <button
            type="button"
            onClick={() => setConfirmDiscard(true)}
            className="rounded-lg px-4 py-2.5 text-sm text-zinc-500 transition-colors hover:text-red-300"
          >
            Discard draft
          </button>
        )}
      </div>
      {(title.trim() || body.trim()) && !confirmDiscard && (
        <p className="text-xs text-zinc-600">Closing keeps your draft in this browser.</p>
      )}
      {confirmDiscard && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-red-900/70 bg-red-900/10 px-4 py-3 text-sm text-red-200">
          <span className="min-w-0 flex-1">
            Your dream will be deleted.
            {waiting.length > 0 ? " The permanent copy is kept and stays public: it is found on the Storage page." : ""}
          </span>
          <button type="button" onClick={discard} className="sd-btn sd-btn-secondary shrink-0">
            Discard
          </button>
          <button type="button" onClick={() => setConfirmDiscard(false)} className="shrink-0 text-xs text-zinc-400 hover:text-white">
            Keep writing
          </button>
        </div>
      )}
    </form>
  );
}
