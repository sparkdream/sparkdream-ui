"use client";

import { useEffect, useState, useCallback } from "react";
import StakeOnTarget from "@/components/StakeOnTarget";
import { StakeTargetType } from "@/types/rep";
import { isAnonymousAddress } from "@/lib/shield";
import { useParams } from "next/navigation";
import Link from "next/link";
import type { Post, Reply } from "@/types/blog";
import { PostStatus, contentTypeNumber } from "@/types/blog";
import RichBody from "@/components/content/RichBody";
import { bodyFormat } from "@/lib/contentScan/bodyFormat";
import {
  getPost,
  invalidatePost,
  invalidatePostsLists,
  invalidateReplies,
  listReplies,
} from "@/lib/api";
import { formatTime, timeAgo } from "@/lib/utils";
import CopyableAddress from "@/components/CopyableAddress";
import ReactionBar from "@/components/ReactionBar";
import ActionMenu, { ACTION_ICONS, type ActionMenuItem } from "@/components/ActionMenu";
import { useSessionPermits } from "@/hooks/useSessionPermits";
import ReplyThread from "@/components/ReplyThread";
import ReplyForm from "@/components/ReplyForm";
import { useWallet } from "@/contexts/WalletContext";
import { useCanPin } from "@/hooks/useCanPin";
import { useCanMakePermanent } from "@/hooks/useCanMakePermanent";
import { MsgTypeUrls } from "@/lib/tx";
import ErrorState from "@/components/ErrorState";
import ContentNotice from "@/components/content/ContentNotice";
import { useScannedBody } from "@/hooks/useScannedBody";
import { bodyForUpdate } from "@/lib/contentScan/body";
import { useMyAliases } from "@/hooks/useMyAliases";
import { deferEffect } from "@/lib/deferEffect";

export default function PostDetailPage() {
  const params = useParams();
  const id = params.id as string;
  const { address, connected, signAndBroadcast } = useWallet();
  const { isMine } = useMyAliases();
  const permits = useSessionPermits();
  const canPin = useCanPin(address);
  const canMakePermanent = useCanMakePermanent(address);

  const [post, setPost] = useState<Post | null>(null);
  const [replies, setReplies] = useState<Reply[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [actionLoading, setActionLoading] = useState(false);
  // Scanner display policy: plain text at once, media only once cleared.
  const scanned = useScannedBody(
    post ? { kind: "blog-post", id: post.id, body: post.body, media_flags: post.media_flags, body_hash: post.body_hash, author: post.creator } : null
  );

  const fetchData = useCallback(async () => {
    if (!/^\d+$/.test(id)) {
      setError("Not found");
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const [postRes, repliesRes] = await Promise.all([
        getPost(id),
        listReplies(id, { limit: "100", countTotal: true }),
      ]);
      setPost(postRes.post);
      setReplies(repliesRes.replies || []);
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => deferEffect(() => {
    fetchData();
  }), [fetchData]);

  // After a mutation, drop the cached post/replies/feed pages so the refetch
  // (and the feed on navigation back) reads the chain instead of the cache.
  const refetchFresh = useCallback(async () => {
    invalidatePost(id);
    invalidateReplies(id);
    invalidatePostsLists(address ?? undefined);
    await fetchData();
  }, [id, address, fetchData]);

  const handleDelete = async () => {
    if (!confirm("Are you sure you want to delete this dream?")) return;
    setActionLoading(true);
    try {
      await signAndBroadcast([
        {
          typeUrl: MsgTypeUrls.DeletePost,
          // post id is uint64; pass BigInt so sparkdreamjs's amino override
          // `!== BigInt(0)` works under JS strict equality (Number-vs-BigInt
          // is always inequal, which silently signs "id":"0" for zero ids).
          value: { creator: address, id: BigInt(id) },
        },
      ]);
      await refetchFresh();
    } catch (err) {
      console.error("Delete failed:", err);
    } finally {
      setActionLoading(false);
    }
  };

  const handleHide = async () => {
    setActionLoading(true);
    try {
      const isHidden = post?.status === PostStatus.HIDDEN;
      await signAndBroadcast([
        {
          typeUrl: isHidden ? MsgTypeUrls.UnhidePost : MsgTypeUrls.HidePost,
          // post id is uint64; pass BigInt so sparkdreamjs's amino override
          // `!== BigInt(0)` works under JS strict equality (Number-vs-BigInt
          // is always inequal, which silently signs "id":"0" for zero ids).
          value: { creator: address, id: BigInt(id) },
        },
      ]);
      await refetchFresh();
    } catch (err) {
      console.error("Hide/unhide failed:", err);
    } finally {
      setActionLoading(false);
    }
  };

  const handleToggleReplies = async () => {
    if (!post) return;
    setActionLoading(true);
    try {
      const newRepliesEnabled = !post.replies_enabled;
      // A media-labelled body arrives as ""; resend the stored one.
      const body = await bodyForUpdate("blog-post", id, post);
      await signAndBroadcast([
        {
          typeUrl: MsgTypeUrls.UpdatePost,
          value: {
            creator: address,
            id: BigInt(id),
            title: post.title,
            body,
            contentType: contentTypeNumber(post.content_type),
            repliesEnabled: newRepliesEnabled,
            minReplyTrustLevel: post.min_reply_trust_level,
          },
        },
      ]);
      await refetchFresh();
    } catch (err) {
      console.error("Toggle replies failed:", err);
    } finally {
      setActionLoading(false);
    }
  };

  // Pin / Unpin are display-only "feature" markers and only apply to permanent
  // posts — the chain rejects pinning an ephemeral post (ErrCannotPinEphemeral).
  const handlePin = async (pin: boolean) => {
    setActionLoading(true);
    try {
      await signAndBroadcast([
        {
          typeUrl: pin ? MsgTypeUrls.PinPost : MsgTypeUrls.UnpinPost,
          // post id is uint64; pass BigInt so sparkdreamjs's amino override
          // `!== BigInt(0)` works under JS strict equality (Number-vs-BigInt
          // is always inequal, which silently signs "id":"0" for zero ids).
          value: { creator: address, id: BigInt(id) },
        },
      ]);
      await refetchFresh();
    } catch (err) {
      console.error(pin ? "Pin failed:" : "Unpin failed:", err);
    } finally {
      setActionLoading(false);
    }
  };

  // Promote an ephemeral post to permanent. Separate lifecycle action from
  // pinning, gated on the lower make_permanent_min_trust_level.
  const handleMakePermanent = async () => {
    setActionLoading(true);
    try {
      await signAndBroadcast([
        {
          typeUrl: MsgTypeUrls.MakePostPermanent,
          value: { creator: address, id: BigInt(id) },
        },
      ]);
      await refetchFresh();
    } catch (err) {
      console.error("Make permanent failed:", err);
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <div className="h-8 w-48 animate-pulse rounded bg-zinc-800" />
        <div className="mt-4 h-64 animate-pulse sd-hull-tile rounded-xl" />
      </div>
    );
  }

  if (error || !post) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <ErrorState error={error} fallback="Dream not found" />
        <Link
          href="/imaginarium"
          className="mt-3 inline-block text-sm text-indigo-400 hover:text-indigo-300"
        >
          Back to imaginarium
        </Link>
      </div>
    );
  }

  const isOwner = connected && isMine(post.creator);
  const isHidden = post.status === PostStatus.HIDDEN;
  const isDeleted = post.status === PostStatus.DELETED;
  // Conceal a hidden dream's title and body from the public (e.g. a direct
  // link). Blog posts are moderated by their author, so the owner still sees it.
  const concealPost = isHidden && !isOwner;
  const isEphemeral = Boolean(post.expires_at && post.expires_at !== "0");

  // Owner / moderator actions, collapsed into the ⋯ overflow menu (matches the
  // reply action row). Each action is also gated on the active session
  // permitting its message type, so we don't surface a button that the session
  // key would reject at broadcast.
  const menuActions: ActionMenuItem[] = [];
  if (connected && !isDeleted && isEphemeral && canMakePermanent === true && permits(MsgTypeUrls.MakePostPermanent)) {
    menuActions.push({
      key: "permanent",
      label: "Make permanent",
      onClick: handleMakePermanent,
      icon: ACTION_ICONS.lock,
      className: "text-emerald-400",
    });
  }
  if (connected && !isDeleted && !isEphemeral && canPin === true) {
    if (post.pinned_by && permits(MsgTypeUrls.UnpinPost)) {
      menuActions.push({
        key: "unpin",
        label: "Unpin",
        onClick: () => handlePin(false),
        icon: ACTION_ICONS.pin,
      });
    } else if (!post.pinned_by && permits(MsgTypeUrls.PinPost)) {
      menuActions.push({
        key: "pin",
        label: "Pin",
        onClick: () => handlePin(true),
        icon: ACTION_ICONS.pin,
        className: "text-amber-400",
      });
    }
  }
  if (isOwner && !isDeleted) {
    if (permits(MsgTypeUrls.UpdatePost)) {
      menuActions.push({
        key: "edit",
        label: "Edit",
        href: `/imaginarium/${id}/edit`,
        icon: ACTION_ICONS.edit,
      });
    }
    if (permits(isHidden ? MsgTypeUrls.UnhidePost : MsgTypeUrls.HidePost)) {
      menuActions.push({
        key: "hide",
        label: isHidden ? "Unhide" : "Hide",
        onClick: handleHide,
        icon: ACTION_ICONS.eye,
      });
    }
    if (permits(MsgTypeUrls.DeletePost)) {
      menuActions.push({
        key: "delete",
        label: "Delete",
        onClick: handleDelete,
        icon: ACTION_ICONS.trash,
        className: "text-red-400",
      });
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      {/* Breadcrumb */}
      <Link
        href="/imaginarium"
        className="mb-6 inline-flex items-center gap-1 text-sm text-zinc-500 transition-colors hover:text-zinc-300"
      >
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
        </svg>
        Back to dreams
      </Link>

      {/* Post */}
      <article
        className={`sd-hull-tile rounded-xl p-6 ${
          isHidden ? "opacity-60" : ""
        }`}
      >
        {/* Status badges */}
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {post.pinned_by && (
            <span className="rounded bg-amber-900/30 px-2 py-0.5 text-xs text-amber-400">
              Pinned
            </span>
          )}
          {/* The creator's x/season profile names this dream as their bio. */}
          {post.profile_bio && (
            <Link
              href={`/member/${post.creator}`}
              title="This dream is its author's profile bio"
              className="rounded bg-indigo-900/30 px-2 py-0.5 text-xs text-indigo-300 hover:text-indigo-200"
            >
              Profile bio
            </Link>
          )}
          {isHidden && (
            <span className="rounded bg-red-900/30 px-2 py-0.5 text-xs text-red-400">
              Hidden
            </span>
          )}
          {isDeleted && (
            <span className="rounded bg-red-900/30 px-2 py-0.5 text-xs text-red-400">
              Deleted
            </span>
          )}
          {post.expires_at && post.expires_at !== "0" && (
            <span className="rounded bg-yellow-900/30 px-2 py-0.5 text-xs text-yellow-400" title={`Expires ${formatTime(post.expires_at)}`}>
              Ephemeral
            </span>
          )}
          {post.conviction_sustained && (
            <span className="rounded bg-green-900/30 px-2 py-0.5 text-xs text-green-400">
              Conviction sustained
            </span>
          )}
          {post.initiative_id && post.initiative_id !== "0" && (
            <span className="rounded bg-blue-900/30 px-2 py-0.5 text-xs text-blue-400">
              Initiative #{post.initiative_id}
            </span>
          )}
        </div>

        {/* Meta */}
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-zinc-500">
          <CopyableAddress className="font-mono" address={post.creator} resolveName />
          <span>&middot;</span>
          <span title={formatTime(post.created_at)}>{timeAgo(post.created_at)}</span>
          {post.edited && (
            <>
              <span>&middot;</span>
              <span className="italic" title={`Edited ${formatTime(post.edited_at)}`}>
                edited
              </span>
            </>
          )}
        </div>

        {/* Title & Body */}
        <h1 className="mb-4 text-2xl font-bold text-white">
          {concealPost ? "Hidden dream" : post.title}
        </h1>
        <div className="mb-6 whitespace-pre-wrap text-zinc-300 leading-relaxed">
          {isDeleted ? (
            <p className="italic text-zinc-600">[This dream has been deleted]</p>
          ) : concealPost ? (
            <p className="italic text-zinc-500">This dream was hidden by moderation.</p>
          ) : scanned.status === "show" ? (
            bodyFormat(post.content_type) ? (
              <RichBody text={scanned.text} format={bodyFormat(post.content_type)!} title={post.title} />
            ) : (
              scanned.text
            )
          ) : (
            <ContentNotice status={scanned.status} reason={scanned.reason} noun="dream" />
          )}
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-3 border-t border-zinc-800 pt-4">
          <ReactionBar postId={post.id} minReplyTrustLevel={post.min_reply_trust_level} postCreator={post.creator} />
          <ActionMenu items={menuActions} disabled={actionLoading} />
        </div>
        {!isDeleted && !isHidden && (
          <StakeOnTarget
            className="mt-4"
            targetType={StakeTargetType.BLOG_CONTENT}
            targetId={post.id}
            owner={post.creator}
            renewal={isEphemeral && isAnonymousAddress(post.creator) ? "blog" : null}
          />
        )}
      </article>

      {/* Replies section */}
      {!isDeleted && (
        <section className="mt-8">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold text-white">
              Replies ({replies.length})
            </h2>
            {isOwner && (
              <button
                onClick={handleToggleReplies}
                disabled={actionLoading}
                className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                  post.replies_enabled
                    ? "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-300"
                    : "bg-indigo-600/20 text-indigo-400 hover:bg-indigo-600/30"
                }`}
              >
                <span
                  className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                    post.replies_enabled ? "bg-indigo-600" : "bg-zinc-700"
                  }`}
                >
                  <span
                    className={`inline-block h-2.5 w-2.5 transform rounded-full bg-white transition-transform ${
                      post.replies_enabled ? "translate-x-3.5" : "translate-x-1"
                    }`}
                  />
                </span>
                {post.replies_enabled ? "Replies on" : "Replies off"}
              </button>
            )}
          </div>

          {post.replies_enabled ? (
            <>
              <div className="mb-6">
                <ReplyForm postId={post.id} variant="dream" minReplyTrustLevel={post.min_reply_trust_level} postCreator={post.creator} onSubmitted={fetchData} />
              </div>

              <ReplyThread
                replies={replies}
                postId={post.id}
                postCreator={post.creator}
                postMinReplyTrustLevel={post.min_reply_trust_level}
                onReplySubmitted={fetchData}
              />
            </>
          ) : (
            <>
              <div className="sd-hull-tile rounded-xl p-4 mb-6 text-center text-sm text-zinc-500">
                New replies are disabled for this dream.
              </div>
              {replies.length > 0 && (
                <ReplyThread
                  replies={replies}
                  postId={post.id}
                  postCreator={post.creator}
                  postMinReplyTrustLevel={post.min_reply_trust_level}
                  repliesEnabled={false}
                  onReplySubmitted={fetchData}
                />
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
