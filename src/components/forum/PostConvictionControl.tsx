"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useWallet } from "@/contexts/WalletContext";
import { useTrustRank } from "@/hooks/useTrustRank";
import { ForumMsgTypeUrls } from "@/lib/tx";
import { getForumParams } from "@/lib/api";
import type { PostConvictionStake } from "@/types/forum";
import { useDreamDenom } from "@/hooks/useDreamDenom";
import { useMyAliases } from "@/hooks/useMyAliases";
import { backingStakeAnchor } from "@/components/contribute/BackingAuthorsSection";

// ESTABLISHED trust rank (see useTrustRank): the chain requires ESTABLISHED+
// to open a post-conviction stake.
const ESTABLISHED_RANK = 2;
const UDREAM = 1_000_000;

function formatDream(udream: string): string {
  if (!udream || udream === "0") return "0";
  const n = BigInt(udream);
  const divisor = BigInt(UDREAM);
  const whole = n / divisor;
  const frac = n % divisor;
  // Never round a real stake down to "0": integer division showed a 0.43 DREAM
  // stake as no stake at all. Sub-DREAM amounts keep their full fraction,
  // larger ones two decimals, and anything past 1,000 DREAM stays whole.
  if (frac === BigInt(0) || whole >= BigInt(1000)) return whole.toLocaleString();
  const digits = whole > BigInt(0) ? 2 : 6;
  const fracStr = frac.toString().padStart(6, "0").slice(0, digits).replace(/0+$/, "");
  return fracStr ? `${whole.toLocaleString()}.${fracStr}` : whole.toLocaleString();
}

interface Props {
  postId: string;
  author: string;
  // The post's tags. The chain credits conviction rep per tag and refuses a
  // stake on an untagged post, so with no tags there is nothing to offer.
  tags: string[];
  // The connected viewer's open (unreleased) stakes on this post, fetched once
  // by the parent thread via listPostConvictionStakesByStaker. After a stake or
  // release, onChanged triggers the parent to refetch and flow new stakes down.
  stakes: PostConvictionStake[];
  onChanged?: () => void;
}

export default function PostConvictionControl({ postId, author, tags, stakes, onChanged }: Props) {
  const dream = useDreamDenom();
  const { address, signAndBroadcast } = useWallet();
  const { isMine } = useMyAliases();
  const rank = useTrustRank(address);

  const [showForm, setShowForm] = useState(false);
  const [amount, setAmount] = useState("");
  const [minStake, setMinStake] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [nowSec, setNowSec] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  // A coarse clock for the unlock countdown; release only flips available once
  // a minute, which is plenty for a lock measured in days.
  useEffect(() => {
    setNowSec(Math.floor(Date.now() / 1000));
    const t = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 60_000);
    return () => clearInterval(t);
  }, []);

  // Don't surface anything to the author (they can't stake on their own post)
  // or to disconnected viewers with nothing staked. The ban covers every
  // address the author has held, not just this one.
  if (!address || isMine(author)) return null;
  // Untagged: OpenPostConvictionStake rejects it ("conviction stake would
  // credit no rep"). Keep showing any existing stakes so they can be released.
  if (tags.length === 0 && stakes.length === 0) return null;
  const eligible = rank !== null && rank >= ESTABLISHED_RANK;
  if (!eligible && stakes.length === 0) {
    return (
      <span
        className="text-xs text-zinc-600"
        title="Backing an author with a conviction stake requires Established trust level or higher"
      >
        Back author
      </span>
    );
  }

  const openForm = async () => {
    setShowForm(true);
    setNotice(null);
    if (minStake === null) {
      const res = await getForumParams().catch(() => null);
      if (res) setMinStake(res.params?.min_post_conviction_stake || "0");
    }
  };

  const handleStake = async () => {
    if (!address) return;
    const dream = parseFloat(amount);
    if (!Number.isFinite(dream) || dream <= 0) {
      setNotice(`Enter a ${dream} amount greater than zero.`);
      return;
    }
    const udream = BigInt(Math.round(dream * UDREAM)).toString();
    setLoading(true);
    setNotice(null);
    try {
      await signAndBroadcast([
        {
          typeUrl: ForumMsgTypeUrls.StakePostConviction,
          value: { creator: address, postId: BigInt(postId), amount: udream },
        },
      ]);
      setShowForm(false);
      setAmount("");
      onChanged?.();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to open conviction stake.");
    } finally {
      setLoading(false);
    }
  };

  const handleRelease = async (stake: PostConvictionStake) => {
    if (!address) return;
    setLoading(true);
    setNotice(null);
    try {
      await signAndBroadcast([
        {
          typeUrl: ForumMsgTypeUrls.ReleasePostConviction,
          value: { creator: address, stakeId: BigInt(stake.id) },
        },
      ]);
      onChanged?.();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to release stake.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {stakes.map((s) => {
        const unlocksAt = parseInt(s.unlocks_at || "0", 10);
        const unlocked = unlocksAt > 0 && nowSec >= unlocksAt;
        const mins = Math.max(0, Math.ceil((unlocksAt - nowSec) / 60));
        // Still locked: link to the stake on the Staking page, which says
        // exactly when it unlocks and offers Release once it has.
        if (!unlocked) {
          return (
            <Link
              key={s.id}
              href={`/contribute?view=staking#${backingStakeAnchor(s.id)}`}
              title={`Locked for ~${mins >= 60 ? `${Math.ceil(mins / 60)}h` : `${mins}m`} more. See when it unlocks.`}
              className="rounded border border-emerald-700/50 px-2 py-0.5 text-xs text-emerald-400 transition-colors hover:bg-emerald-900/20"
            >
              {`Staked ${formatDream(s.amount)} ${dream} (locked)`}
            </Link>
          );
        }
        return (
          <button
            key={s.id}
            onClick={() => handleRelease(s)}
            disabled={loading || !unlocked}
            title={
              unlocked
                ? `Release your ${formatDream(s.amount)} ${dream} conviction stake`
                : `Locked for ~${mins >= 60 ? `${Math.ceil(mins / 60)}h` : `${mins}m`} more`
            }
            className="rounded border border-emerald-700/50 px-2 py-0.5 text-xs text-emerald-400 transition-colors hover:bg-emerald-900/20 disabled:opacity-50"
          >
            {unlocked ? `Release ${formatDream(s.amount)} ${dream}` : `Staked ${formatDream(s.amount)} ${dream} (locked)`}
          </button>
        );
      })}

      {tags.length === 0 ? null : !showForm ? (
        <button
          onClick={openForm}
          disabled={!eligible}
          title={eligible ? `Lock ${dream} to stream reputation to this author` : "Requires Established trust level or higher"}
          className="text-xs text-zinc-400 transition-colors hover:text-emerald-400 disabled:opacity-50"
        >
          Back author
        </button>
      ) : (
        <span className="inline-flex items-center gap-1.5">
          <input
            type="number"
            min="0"
            step="any"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder={minStake ? `min ${formatDream(minStake)}` : dream}
            className="w-24 rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-xs text-zinc-200 focus:border-emerald-700 focus:outline-none"
          />
          <span className="text-xs text-zinc-500">{dream}</span>
          <button
            onClick={handleStake}
            disabled={loading}
            className="rounded bg-emerald-700/30 px-2 py-0.5 text-xs text-emerald-400 transition-colors hover:bg-emerald-700/50 disabled:opacity-50"
          >
            {loading ? "..." : "Stake"}
          </button>
          <button
            onClick={() => { setShowForm(false); setNotice(null); }}
            disabled={loading}
            className="text-xs text-zinc-500 hover:text-zinc-300 disabled:opacity-50"
          >
            Cancel
          </button>
        </span>
      )}

      {notice && <span className="text-xs text-amber-400">{notice}</span>}
    </span>
  );
}
