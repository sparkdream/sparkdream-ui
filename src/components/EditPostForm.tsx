"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useWallet } from "@/contexts/WalletContext";
import { MsgTypeUrls } from "@/lib/tx";
import { buildCreateTagMsgs, useCanCreateTags, useTagRegistry } from "@/lib/tags";
import { invalidatePost, invalidatePostsLists } from "@/lib/api";
import type { Post } from "@/types/blog";
import { CONTENT_TYPE_INFO, contentTypeNumber } from "@/types/blog";
import TagPicker from "@/components/contribute/TagPicker";
import ContentLicenseNotice from "@/components/license/ContentLicenseNotice";
import MediaWriteNotice from "@/components/MediaWriteNotice";
import { BodyImagePreviews } from "@/components/content/BodyWithImages";
import ImageInsert from "@/components/content/ImageInsert";
import { bodyFormat } from "@/lib/contentScan/bodyFormat";
import { useMediaGate } from "@/hooks/useMediaGate";
import { useDreamDenom } from "@/hooks/useDreamDenom";
import { labelBody } from "@/lib/mediaLabels";
import { describeTxError } from "@/lib/errors";
import { useMyAliases } from "@/hooks/useMyAliases";
import { useChainConfig } from "@/contexts/ChainConfigContext";
import { LostImagesNotice, WaitingCopiesPanel, useDraftCopies, useLostImages } from "@/components/storage/DraftCopies";
import { clearDraft, editScope, loadDraft, saveDraft, type DraftCopy } from "@/lib/dreamDraft";
import { invalidateStorage } from "@/lib/storageApi";
import { deferEffect } from "@/lib/deferEffect";

interface EditPostFormProps {
  post: Post;
}

export default function EditPostForm({ post }: EditPostFormProps) {
  const router = useRouter();
  const { address, connected, signAndBroadcast, sessionActive } = useWallet();
  const { isMine } = useMyAliases();
  const [title, setTitle] = useState(post.title);
  const [body, setBody] = useState(post.body);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [contentType, setContentType] = useState<number>(contentTypeNumber(post.content_type));
  const [repliesEnabled, setRepliesEnabled] = useState(!!post.replies_enabled);
  const [minReplyTrustLevel, setMinReplyTrustLevel] = useState(post.min_reply_trust_level);
  const [tags, setTags] = useState<string[]>(post.tags || []);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // An image picked in the image box but not yet placed in the body.
  const [imagePending, setImagePending] = useState(false);
  // The permanent copies asked for in this edit, and the unsaved edit itself,
  // kept in this browser so that waiting for a copy survives a closed tab
  // (as CreatePostForm does for a new dream).
  const { config: chain } = useChainConfig();
  const scope = editScope(String(post.id));
  const [copies, setCopies] = useState<DraftCopy[]>([]);
  const draftCopies = useDraftCopies(body, copies);
  const { withDream, holding } = draftCopies;
  const { lost, recheck: recheckImages } = useLostImages(body, contentType);
  const draftOwner = address ? `${chain.chainId}|${address}|${scope}` : null;
  const [draftRead, setDraftRead] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  // The save still waiting for its delay (written at once when the form
  // closes or the account changes), and whether saving is over: the edit was
  // saved to the chain or discarded, and nothing may bring the draft back.
  const pendingSave = useRef<(() => void) | null>(null);
  const draftDone = useRef(false);
  useEffect(() => deferEffect(() => {
    if (!address || draftRead === draftOwner) return;
    // Another account's unsaved edit goes under its own key first.
    pendingSave.current?.();
    const d = loadDraft(chain.chainId, address, scope);
    if (d) {
      setTitle(d.title);
      setBody(d.body);
      setContentType(d.contentType);
      setTags(d.tags);
      setMinReplyTrustLevel(d.minReplyTrustLevel);
      if (typeof d.repliesEnabled === "boolean") setRepliesEnabled(d.repliesEnabled);
      setCopies(d.copies);
      setRestored(true);
    } else if (draftRead !== null) {
      // The account changed and this one kept nothing: back to the published
      // dream, or the other account's edit and copies would be saved as this one's.
      setTitle(post.title);
      setBody(post.body);
      setContentType(contentTypeNumber(post.content_type));
      setTags(post.tags || []);
      setMinReplyTrustLevel(post.min_reply_trust_level);
      setRepliesEnabled(!!post.replies_enabled);
      setCopies([]);
      setRestored(false);
      setError(null);
    }
    setDraftRead(draftOwner);
    // The published dream is only what the form goes back to.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [address, chain.chainId, scope, draftOwner, draftRead]);
  // Only an edit that differs from the published dream, or has a copy on its
  // way, is worth keeping.
  const changed =
    title !== post.title ||
    body !== post.body ||
    contentType !== contentTypeNumber(post.content_type) ||
    repliesEnabled !== !!post.replies_enabled ||
    minReplyTrustLevel !== post.min_reply_trust_level ||
    tags.join("\n") !== (post.tags || []).join("\n");
  useEffect(() => {
    if (!address || draftRead !== draftOwner) return;
    const save = () => {
      pendingSave.current = null;
      if (draftDone.current) return;
      if (changed || copies.length > 0) {
        saveDraft(chain.chainId, address, { title, body, contentType, tags, minReplyTrustLevel, authorBond: "", repliesEnabled, copies }, scope);
      } else clearDraft(chain.chainId, address, scope);
    };
    pendingSave.current = save;
    const timer = setTimeout(save, 400);
    return () => clearTimeout(timer);
  }, [address, chain.chainId, scope, draftOwner, draftRead, changed, title, body, contentType, tags, minReplyTrustLevel, repliesEnabled, copies]);
  // "Closing keeps your changes": what was typed just before leaving is written too.
  useEffect(() => () => pendingSave.current?.(), []);
  const discardEdit = () => {
    draftDone.current = true;
    if (address) clearDraft(chain.chainId, address, scope);
    router.push(`/imaginarium/${post.id}`);
  };
  const canCreateTags = useCanCreateTags(address);
  const { tags: availableTags, loading: loadingTags, refresh: refreshTags } = useTagRegistry();
  const dream = useDreamDenom();
  // Labels are recomputed on every edit, and edits into media have no bond
  // path (docs/content-scanning.md §9).
  const mediaFlags = labelBody(contentType, body.trim());
  const mediaGate = useMediaGate({
    module: "blog",
    flags: mediaFlags,
    address,
    anonymous: false,
    bondAllowed: false,
  });

  const handleSubmit = async (e: React.FormEvent, opts: { withoutWaiting?: boolean } = {}) => {
    e.preventDefault();
    if (!connected || !title.trim() || !body.trim() || imagePending) return;
    if ((holding && !opts.withoutWaiting) || lost.length > 0) return;
    if (mediaGate.blockReason) {
      setError(mediaGate.blockReason);
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      // x/blog's UpdatePost overwrites val.Tags = msg.Tags unconditionally and
      // diffs old vs new to drop the post from removed tags' index entries
      // (see x/blog/keeper/msg_server_update_post.go), so we must always
      // include the current tag set or every edit wipes the post's tags. Any
      // newly typed tag that isn't yet in the registry is pre-created via
      // MsgCreateTag — same pattern as CreatePostForm.
      const tagMsgs = buildCreateTagMsgs(address!, tags, availableTags);
      // The requests for copies that go with the edit, in the same transaction.
      const copyMsgs = await draftCopies.requestMsgs(address!);
      if (copyMsgs.length > 0 && sessionActive) {
        throw new Error(
          "The request for the permanent copy can't be signed with a session key. Switch off session mode and save with your main wallet, or take the image out."
        );
      }
      await signAndBroadcast([
        ...tagMsgs,
        ...copyMsgs,
        {
          typeUrl: MsgTypeUrls.UpdatePost,
          value: {
            creator: address,
            title: title.trim(),
            // Each copy that exists and was checked here is named by its own address.
            body: draftCopies.finalBody(body.trim()),
            // post id is uint64; pass BigInt so sparkdreamjs's amino override
            // `!== BigInt(0)` survives strict equality (Number !== BigInt is
            // always true, which would sign "id":"0" for any zero id and
            // mismatch the chain's omit-zero aminojson on sigverify).
            id: BigInt(post.id),
            contentType,
            repliesEnabled,
            minReplyTrustLevel,
            tags,
          },
        },
      ]);
      if (copyMsgs.length > 0) invalidateStorage();
      draftDone.current = true;
      clearDraft(chain.chainId, address!, scope);
      invalidatePost(post.id);
      invalidatePostsLists(address!);
      if (tagMsgs.length > 0) refreshTags();
      router.push(`/imaginarium/${post.id}`);
    } catch (err) {
      setError(describeTxError(err, { dreamDenom: dream }) || "Failed to update dream");
    } finally {
      setSubmitting(false);
    }
  };

  if (!connected || !isMine(post.creator)) {
    return (
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-8 text-center">
        <p className="text-zinc-400">You can only edit your own dreams</p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {restored && (
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 px-4 py-3 text-sm text-zinc-300">
          These are the changes you had not saved, kept in this browser.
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
      </div>

      <div className="space-y-4 rounded-lg border border-zinc-800 bg-zinc-900/30 p-4">
        <div className="flex items-center justify-between">
          <label htmlFor="repliesEnabled" className="text-sm font-medium text-zinc-300">
            Replies enabled
          </label>
          <button
            type="button"
            id="repliesEnabled"
            onClick={() => setRepliesEnabled(!repliesEnabled)}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
              repliesEnabled ? "bg-indigo-600" : "bg-zinc-700"
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                repliesEnabled ? "translate-x-6" : "translate-x-1"
              }`}
            />
          </button>
        </div>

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
        </div>
      </div>

      <LostImagesNotice lost={lost} body={body} onChange={setBody} onRestored={recheckImages} />

      <WaitingCopiesPanel copies={draftCopies} what="changes" />

      {withDream.some((c) => c.maxFee) && (
        <p className="text-xs text-zinc-500">
          {withDream.filter((c) => c.maxFee).length === 1 ? "The request for the permanent copy is" : "The requests for the permanent copies are"} sent and
          paid when you save, in the same signature. A session key can&apos;t sign it.
        </p>
      )}

      <MediaWriteNotice flags={mediaFlags} gate={mediaGate} noun="dream" />

      {imagePending && (
        <div className="rounded-lg border border-amber-800/70 bg-amber-900/10 px-4 py-3 text-sm text-amber-300">
          You picked an image that has not been added yet. Finish adding it in the image box above, or cancel it
          there, before you publish.
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-800 bg-red-900/20 px-4 py-3 text-sm text-red-400">
          {error}
        </div>
      )}

      <ContentLicenseNotice what="Your edit" />
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={submitting || !title.trim() || !body.trim() || !!mediaGate.blockReason || imagePending || holding || lost.length > 0}
          className="sd-btn sd-btn-primary"
        >
          {submitting ? "Saving..." : holding ? "Waiting for the copy" : "Save changes"}
        </button>
        {holding && (
          <button
            type="button"
            disabled={submitting || !title.trim() || !body.trim() || !!mediaGate.blockReason || imagePending || lost.length > 0}
            onClick={(e) => void handleSubmit(e, { withoutWaiting: true })}
            className="text-sm text-zinc-300 underline transition-colors hover:text-white disabled:opacity-50"
          >
            Save now without waiting
          </button>
        )}
        <button
          type="button"
          onClick={() => router.push(`/imaginarium/${post.id}`)}
          className="sd-btn sd-btn-secondary"
        >
          {changed || copies.length > 0 ? "Close" : "Cancel"}
        </button>
        {(changed || copies.length > 0) && (
          <button type="button" onClick={discardEdit} className="text-sm text-zinc-500 transition-colors hover:text-red-300">
            Discard changes
          </button>
        )}
      </div>
      {(changed || copies.length > 0) && (
        <p className="text-xs text-zinc-600">
          Closing keeps your changes in this browser. Discarding them never removes a permanent copy that was asked
          for: it is kept and stays public.
        </p>
      )}
    </form>
  );
}
