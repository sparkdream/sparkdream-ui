"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { getDiscussions, getForumPost } from "@/lib/api";
import { useWallet } from "@/contexts/WalletContext";
import { useMyAliases } from "@/hooks/useMyAliases";
import { useIsRepMember } from "@/hooks/useIsRepMember";
import { useTxAction } from "@/hooks/useTxAction";
import { ForumMsgTypeUrls } from "@/lib/tx";
import { deferEffect } from "@/lib/deferEffect";
import { startDiscussionHref } from "@/lib/subjects";
import { timeAgo } from "@/lib/utils";
import { bodyFormat, previewText } from "@/lib/contentScan/bodyFormat";
import ScannedText from "@/components/content/ScannedText";
import NameOrAddress from "@/components/NameOrAddress";
import ActionBanner from "@/components/ActionBanner";
import { MAX_DISCUSSION_PINS } from "@/types/forum";
import type { DiscussionThread, ForumPost } from "@/types/forum";

const PAGE_SIZE = "10";

interface DiscussionsProps {
  /** Content reference in the chain's spelling, e.g. "rep/project/5". */
  subject: string;
  /**
   * Addresses that manage the subject (its author, owner, proposer or the
   * like, as x-forum-spec §19.2 lists per kind). A connected manager gets
   * pin controls; the chain is what decides.
   */
  managers?: (string | null | undefined)[];
  className?: string;
}

/**
 * The Swarm threads about one piece of content (chain x-forum-spec §19).
 * The thread points at its subject; the subject's module stores nothing.
 * Pinned threads come first, then every live thread newest first. Anyone
 * may open a thread about a subject; its managers pin up to five and cannot
 * remove anyone's thread.
 */
export default function Discussions({ subject, managers = [], className = "" }: DiscussionsProps) {
  const { address, signAndBroadcast } = useWallet();
  const { isMine } = useMyAliases();
  const isMember = useIsRepMember(address);
  const tx = useTxAction();
  const isManager = managers.some((m) => !!m && isMine(m));

  const [pinned, setPinned] = useState<DiscussionThread[]>([]);
  const [threads, setThreads] = useState<DiscussionThread[]>([]);
  const [nextKey, setNextKey] = useState<string | null>(null);
  const [posts, setPosts] = useState<Record<string, ForumPost>>({});
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  // The list carries ids and authors only; the root posts give each row its
  // opening line. Best effort: a row without one still links to the thread.
  const loadPosts = useCallback((rows: DiscussionThread[]) => {
    rows.forEach((row) => {
      getForumPost(row.post_id)
        .then((r) => setPosts((prev) => ({ ...prev, [row.post_id]: r.post })))
        .catch(() => {});
    });
  }, []);

  const load = useCallback(async (key?: string) => {
    try {
      const res = await getDiscussions(subject, {
        limit: PAGE_SIZE,
        // Newest first; the direction is sent with every page.
        reverse: true,
        ...(key ? { key } : {}),
      });
      const page = res.threads || [];
      if (key) {
        setThreads((prev) => [...prev, ...page.filter((t) => !prev.some((p) => p.post_id === t.post_id))]);
      } else {
        setPinned(res.pinned || []);
        setThreads(page);
        loadPosts(res.pinned || []);
      }
      loadPosts(page);
      setNextKey(res.pagination?.next_key || null);
      setFailed(false);
    } catch {
      // A node from before v1.1.3 has no such query: show nothing.
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [subject, loadPosts]);

  useEffect(() => deferEffect(() => {
    setLoading(true);
    setPinned([]);
    setThreads([]);
    setNextKey(null);
    load();
  }), [load]);

  const setPin = (postId: string, pin: boolean) =>
    tx.run(
      `pin-${postId}`,
      async () => {
        await signAndBroadcast([
          {
            typeUrl: pin ? ForumMsgTypeUrls.PinDiscussion : ForumMsgTypeUrls.UnpinDiscussion,
            value: { creator: address, subject, postId: BigInt(postId) },
          },
        ]);
        await load();
      },
      (raw) => `${pin ? "Pinning" : "Unpinning"} failed: ${raw}`,
    );

  if (failed) return null;

  const pinnedIds = new Set(pinned.map((p) => p.post_id));
  const rest = threads.filter((t) => !pinnedIds.has(t.post_id));
  const rows = [...pinned, ...rest];
  const pinsFull = pinned.length >= MAX_DISCUSSION_PINS;

  const renderRow = (row: DiscussionThread) => {
    const post = posts[row.post_id];
    const isPinned = pinnedIds.has(row.post_id);
    const repointed = !!row.subjects_updated_at && row.subjects_updated_at !== "0";
    const preview = (raw: string) => {
      const text = previewText(raw, { format: bodyFormat(post?.content_type ?? "") });
      return (text.length > 140 ? text.slice(0, 140) + "..." : text) || `Spark #${row.post_id}`;
    };
    return (
      <li key={row.post_id} className="flex items-start justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-900/40 px-3 py-2">
        <div className="min-w-0 flex-1">
          <Link href={`/swarm?thread=${row.post_id}`} className="block text-sm text-zinc-200 hover:text-white">
            {post ? (
              <ScannedText
                input={{
                  kind: "forum-post",
                  id: post.post_id,
                  body: post.content,
                  media_flags: post.media_flags,
                  body_hash: post.body_hash,
                  author: post.author,
                }}
                noun="spark"
                compact
                format={preview}
                className="truncate"
                noticeClassName="truncate text-sm"
              />
            ) : (
              `Spark #${row.post_id}`
            )}
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-zinc-500">
            <NameOrAddress address={row.author} />
            {row.created_at && <span>{timeAgo(row.created_at)}</span>}
            {isPinned && <span className="text-amber-400">Pinned</span>}
            {row.by_manager && (
              <span className="text-indigo-400" title="Opened by someone who manages this content">
                From the team
              </span>
            )}
            {row.has_poll && <span className="text-blue-400">Poll</span>}
            {repointed && (
              <span title="The author pointed this spark here after opening it">Linked later</span>
            )}
          </div>
        </div>
        {isManager && (
          <button
            type="button"
            onClick={() => setPin(row.post_id, !isPinned)}
            disabled={tx.busy || (!isPinned && pinsFull)}
            title={
              isPinned
                ? "Take this spark out of the pinned list"
                : pinsFull
                  ? `At most ${MAX_DISCUSSION_PINS} pinned sparks`
                  : "Show this spark first"
            }
            className="shrink-0 text-xs text-amber-400 transition-colors hover:text-amber-300 disabled:opacity-50"
          >
            {tx.pending === `pin-${row.post_id}` ? "..." : isPinned ? "Unpin" : "Pin"}
          </button>
        )}
      </li>
    );
  };

  return (
    <section className={`rounded-xl sd-hull-tile p-4 ${className}`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-zinc-100">Discussions</h3>
        {isMember === true && (
          <Link
            href={startDiscussionHref(subject)}
            className="rounded-lg border border-zinc-700 px-3 py-1 text-xs text-zinc-300 transition-colors hover:border-zinc-500 hover:text-white"
          >
            Start a discussion
          </Link>
        )}
      </div>

      {loading ? (
        <div className="h-10 animate-pulse rounded-lg bg-zinc-800/50" />
      ) : rows.length === 0 ? (
        <p className="text-xs text-zinc-500">
          No sparks about this yet.
          {isMember === true ? " Open one in the Swarm, or point one of your sparks here from its page." : ""}
        </p>
      ) : (
        <ul className="space-y-2">{rows.map(renderRow)}</ul>
      )}

      {nextKey && (
        <button
          type="button"
          onClick={() => load(nextKey)}
          className="mt-3 text-xs text-zinc-400 hover:text-zinc-200"
        >
          Show more
        </button>
      )}

      <ActionBanner message={tx.error} onDismiss={tx.clearError} className="mt-3" />
    </section>
  );
}

/**
 * Discussions behind a toggle, for cards in a list (proposals, polls): the
 * query runs only once a reader opens it, so a page of cards does not send
 * one request each.
 */
export function DiscussionsToggle({ subject, managers, className = "" }: DiscussionsProps) {
  const [open, setOpen] = useState(false);
  return (
    <div className={className}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="text-xs text-zinc-500 transition-colors hover:text-zinc-300"
      >
        {open ? "Hide discussions" : "Discussions"}
      </button>
      {open && <Discussions subject={subject} managers={managers} className="mt-2" />}
    </div>
  );
}
