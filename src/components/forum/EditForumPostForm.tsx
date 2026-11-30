"use client";

import { useState } from "react";
import { useWallet } from "@/contexts/WalletContext";
import { ForumMsgTypeUrls } from "@/lib/tx";
import { buildCreateTagMsgs, useCanCreateTags, useTagRegistry } from "@/lib/tags";
import { formatSpark } from "@/lib/utils";
import { useOwnBody } from "@/hooks/useScannedBody";
import { useMediaGate } from "@/hooks/useMediaGate";
import { useTxAction } from "@/hooks/useTxAction";
import { useDreamDenom } from "@/hooks/useDreamDenom";
import { labelBody } from "@/lib/mediaLabels";
import { describeTxError } from "@/lib/errors";
import TagPicker from "@/components/contribute/TagPicker";
import ActionBanner from "@/components/ActionBanner";
import MediaWriteNotice from "@/components/MediaWriteNotice";
import { ContentType, CONTENT_TYPE_INFO, contentTypeNumber } from "@/types/blog";
import type { ForumPost, ForumParams } from "@/types/forum";

const FORUM_CONTENT_TYPES = [ContentType.TEXT, ContentType.MARKDOWN, ContentType.HTML];

/** Seconds left to edit a post (x/forum edit_max_window), or null if editing is off. */
export function editSecondsLeft(post: ForumPost, params: ForumParams | null, nowSec: number): number | null {
  if (!params || !params.editing_enabled) return null;
  const created = parseInt(post.created_at || "0", 10);
  const window = parseInt(params.edit_max_window || "0", 10) || 86400;
  if (!created || !nowSec) return null;
  return created + window - nowSec;
}

/** Compact time left to edit: "3h 12m" or "8 min". */
export function formatLeft(sec: number): string {
  if (sec >= 3600) return `${Math.floor(sec / 3600)}h ${Math.floor((sec % 3600) / 60)}m`;
  return `${Math.max(1, Math.ceil(sec / 60))} min`;
}

interface Props {
  post: ForumPost;
  params: ForumParams;
  nowSec: number;
  onSaved: () => void;
  onCancel: () => void;
}

/**
 * The author's edit of their own spark (MsgEditPost): text, content type and
 * tags in one message. A media-labelled body comes back "" from the post
 * queries, so the stored text is loaded and verified first (useOwnBody);
 * seeding the editor with "" would wipe it on save.
 */
export default function EditForumPostForm(props: Props) {
  const { post } = props;
  const own = useOwnBody({
    kind: "forum-post",
    id: post.post_id,
    body: post.content,
    media_flags: post.media_flags,
    body_hash: post.body_hash,
  });

  if (own.error) {
    return (
      <div className="mt-2 rounded-lg border border-zinc-800 bg-zinc-900/50 p-3 text-sm text-zinc-400">
        {own.error}{" "}
        <button onClick={props.onCancel} className="text-zinc-300 underline hover:text-white">
          Close
        </button>
      </div>
    );
  }
  if (!own.ready) {
    return <div className="mt-2 text-sm text-zinc-500">Loading your text...</div>;
  }
  return <EditFields {...props} initialBody={own.body} />;
}

function EditFields({ post, params, nowSec, onSaved, onCancel, initialBody }: Props & { initialBody: string }) {
  const dream = useDreamDenom();
  const { address, signAndBroadcast } = useWallet();
  const initialType = contentTypeNumber(post.content_type);
  const initialTags = post.tags ?? [];
  const [content, setContent] = useState(initialBody);
  const [contentType, setContentType] = useState<number>(initialType);
  const [tags, setTags] = useState<string[]>(initialTags);
  const { busy, error, clearError, setError, run } = useTxAction();
  const { tags: availableTags, loading: loadingTags, refresh: refreshTags } = useTagRegistry();
  const canCreateTags = useCanCreateTags(address);

  const trimmed = content.trim();
  const mediaFlags = labelBody(contentType, trimmed);
  const mediaGate = useMediaGate({
    module: "forum",
    flags: mediaFlags,
    address,
    anonymous: false,
    bondAllowed: false,
  });

  const sameTags =
    tags.length === initialTags.length && tags.every((t) => initialTags.includes(t));
  const unchanged = trimmed === initialBody.trim() && contentType === initialType && sameTags;

  const created = parseInt(post.created_at || "0", 10);
  const grace = parseInt(params.edit_grace_period || "0", 10);
  const age = nowSec - created;
  const left = editSecondsLeft(post, params, nowSec) ?? 0;
  const fee = params.edit_fee_amount && params.edit_fee_amount !== "0" ? params.edit_fee_amount : null;
  const inGrace = age <= grace;
  const growthFee =
    !params.cost_per_byte_exempt &&
    !!params.cost_per_byte_amount &&
    params.cost_per_byte_amount !== "0" &&
    trimmed.length > initialBody.length;

  const handleSave = async () => {
    if (!address || !trimmed || unchanged) return;
    if (mediaGate.blockReason) {
      setError(mediaGate.blockReason);
      return;
    }
    await run("edit", async () => {
      const tagMsgs = buildCreateTagMsgs(address, tags, availableTags);
      await signAndBroadcast([
        ...tagMsgs,
        {
          typeUrl: ForumMsgTypeUrls.EditPost,
          value: {
            creator: address,
            postId: BigInt(post.post_id),
            newContent: trimmed,
            tags,
            contentType,
          },
        },
      ]);
      if (tagMsgs.length > 0) refreshTags();
      onSaved();
    }, (raw) => describeTxError(raw, { dreamDenom: dream }) || "Failed to save the edit");
  };

  return (
    <div className="mt-2 space-y-3">
      <textarea
        value={content}
        onChange={(e) => setContent(e.target.value)}
        rows={5}
        className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 focus:border-zinc-600 focus:outline-none"
      />
      <div>
        <label htmlFor={`editContentType-${post.post_id}`} className="mb-1 block text-sm text-zinc-400">
          Content type
        </label>
        <select
          id={`editContentType-${post.post_id}`}
          value={contentType}
          onChange={(e) => setContentType(Number(e.target.value))}
          className="sd-select w-full"
        >
          {FORUM_CONTENT_TYPES.map((val) => (
            <option key={val} value={val}>
              {CONTENT_TYPE_INFO[val].label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="mb-1 block text-sm text-zinc-400">Tags</label>
        <TagPicker
          options={availableTags}
          value={tags}
          onChange={setTags}
          placeholder={canCreateTags ? "Select or create tags..." : "Select tags..."}
          loading={loadingTags}
          allowCreate={canCreateTags}
        />
        {tags.length === 0 && (
          <p className="mt-1 text-xs text-zinc-600">
            {`Without a tag, members can't back this spark with ${dream}.`}
          </p>
        )}
      </div>
      <MediaWriteNotice flags={mediaFlags} gate={mediaGate} noun="spark" />
      <p className="text-xs text-zinc-500">
        {formatLeft(left)} left to edit.{" "}
        {!fee
          ? "Edits are free."
          : inGrace
            ? `Free for ${formatLeft(Math.max(grace - age, 1))}, then ${formatSpark(fee)} SPARK.`
            : `This edit costs ${formatSpark(fee)} SPARK.`}
        {growthFee && " Longer text also pays the storage fee for the added bytes."}
      </p>
      <ActionBanner message={error} onDismiss={clearError} />
      <div className="flex gap-2">
        <button
          onClick={handleSave}
          disabled={!trimmed || unchanged || busy || !!mediaGate.blockReason}
          className="sd-btn-ember px-4 py-2"
        >
          {busy ? "Saving..." : "Save edit"}
        </button>
        <button
          onClick={onCancel}
          className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-400 transition-colors hover:text-zinc-200"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
