"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useWallet } from "@/contexts/WalletContext";
import { getForumPost, listPostConvictionStakesByStaker } from "@/lib/api";
import { ForumMsgTypeUrls } from "@/lib/tx";
import { formatDurationApprox } from "@/lib/utils";
import { describeTxError } from "@/lib/errors";
import { useDreamDenom } from "@/hooks/useDreamDenom";
import NameOrAddress from "@/components/NameOrAddress";
import ScannedText from "@/components/content/ScannedText";
import type { ForumPost, PostConvictionStake } from "@/types/forum";
import { PostStatus } from "@/types/forum";

// Anchor the Swarm "Staked … (locked)" button links to, per stake.
export function backingStakeAnchor(stakeId: string): string {
  return `backing-stake-${stakeId}`;
}

function formatDream(udream: string): string {
  if (!udream || udream === "0") return "0";
  const n = BigInt(udream);
  const whole = n / BigInt(1_000_000);
  const frac = (n % BigInt(1_000_000)).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${whole.toLocaleString()}.${frac}` : whole.toLocaleString();
}

interface Row {
  stake: PostConvictionStake;
  post: ForumPost | null;
}

/**
 * The viewer's open Back author stakes (x/forum PostConvictionStake), which
 * live outside x/rep and so never appear in the stake list above. Each row
 * links to the spark, says when the lock ends, and offers Release after that.
 */
export default function BackingAuthorsSection() {
  const dream = useDreamDenom();
  const { address, signAndBroadcast } = useWallet();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [releasing, setReleasing] = useState<string | null>(null);
  const [error, setError] = useState<{ id: string; message: string } | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);

  // Fetches only; callers set state from the result, after the await.
  const fetchRows = useCallback(async (): Promise<Row[] | null> => {
    if (!address) return null;
    const res = await listPostConvictionStakesByStaker(address, { limit: "200" }).catch(() => null);
    const open = (res?.stakes || []).filter((s) => !s.released);
    const posts = await Promise.all(
      open.map((s) => getForumPost(s.post_id).then((r) => r.post).catch(() => null))
    );
    const next = open
      .map((stake, i) => ({ stake, post: posts[i] }))
      .sort((a, b) => parseInt(a.stake.unlocks_at, 10) - parseInt(b.stake.unlocks_at, 10));
    return next;
  }, [address]);

  useEffect(() => {
    let active = true;
    fetchRows().then((next) => {
      if (!active || !next) return;
      setRows(next);
      // Arriving from a spark's locked button: bring that stake into view.
      const hash = window.location.hash.slice(1);
      const hit = next.find((r) => backingStakeAnchor(r.stake.id) === hash);
      if (hit) {
        setHighlight(hit.stake.id);
        requestAnimationFrame(() =>
          document.getElementById(hash)?.scrollIntoView({ behavior: "smooth", block: "center" })
        );
      }
    });
    const t = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 60_000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, [fetchRows]);

  const release = async (stake: PostConvictionStake) => {
    if (!address) return;
    setReleasing(stake.id);
    setError(null);
    try {
      await signAndBroadcast([
        {
          typeUrl: ForumMsgTypeUrls.ReleasePostConviction,
          value: { creator: address, stakeId: BigInt(stake.id) },
        },
      ]);
      const next = await fetchRows();
      if (next) setRows(next);
    } catch (err) {
      setError({
        id: stake.id,
        message: describeTxError(err, { dreamDenom: dream }) || "Failed to release the stake",
      });
    } finally {
      setReleasing(null);
    }
  };

  if (rows === null || rows.length === 0) return null;

  return (
    <section id="backing-authors" className="mb-6">
      <h3 className="mb-1 text-sm font-semibold text-zinc-200">Backing authors</h3>
      <p className="mb-3 text-xs text-zinc-500">
        {dream} you locked with Back author on a Swarm spark. It streams reputation to the author until you
        release it, which you can do once the lock ends.
      </p>
      <div className="space-y-2">
        {rows.map(({ stake, post }) => {
          const unlocksAt = parseInt(stake.unlocks_at || "0", 10);
          const left = unlocksAt - nowSec;
          const unlocked = unlocksAt > 0 && left <= 0;
          const root = post && Number(post.root_id) > 0 ? post.root_id : stake.post_id;
          const anchor = backingStakeAnchor(stake.id);
          return (
            <div
              key={stake.id}
              id={anchor}
              className={`scroll-mt-24 rounded-xl sd-hull-tile px-4 py-3 ${
                highlight === stake.id ? "ring-1 ring-emerald-500/60" : ""
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                    <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-400">
                      Spark #{stake.post_id}
                    </span>
                    {post && (
                      <span>
                        by <NameOrAddress address={post.author} />
                      </span>
                    )}
                    {post && post.status !== PostStatus.ACTIVE && (
                      <span className="text-red-400">{post.status.replace("POST_STATUS_", "").toLowerCase()}</span>
                    )}
                  </div>
                  {post && post.status !== PostStatus.HIDDEN && (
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
                      className="mt-1 line-clamp-2 text-sm text-zinc-300"
                      noticeClassName="mt-1"
                    />
                  )}
                  <p className="mt-1 text-xs text-zinc-500">
                    {formatDream(stake.amount)} {dream} ·{" "}
                    {unlocked
                      ? `Unlocked. Release it to get your ${dream} back.`
                      : `Unlocks ${new Date(unlocksAt * 1000).toLocaleString()} (in ${formatDurationApprox(left)})`}
                    {" · "}
                    <Link href={`/swarm?thread=${root}`} className="text-indigo-400 hover:text-indigo-300">
                      Open spark
                    </Link>
                  </p>
                </div>
                <button
                  onClick={() => release(stake)}
                  disabled={!unlocked || releasing === stake.id}
                  title={unlocked ? "Unlock this DREAM" : "You can release this once the lock ends"}
                  className="shrink-0 rounded-lg border border-emerald-700/50 px-2.5 py-1 text-xs text-emerald-400 transition-colors hover:bg-emerald-900/20 disabled:opacity-50"
                >
                  {releasing === stake.id ? "..." : "Release"}
                </button>
              </div>
              {error?.id === stake.id && <p className="mt-2 text-xs text-red-400">{error.message}</p>}
            </div>
          );
        })}
      </div>
    </section>
  );
}
