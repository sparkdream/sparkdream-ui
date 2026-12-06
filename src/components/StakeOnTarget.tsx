"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { stakeTargetTypeFromJSON } from "@sparkdreamnft/sparkdreamjs/sparkdream/rep/v1/stake";
import { useWallet } from "@/contexts/WalletContext";
import { useIsRepMember } from "@/hooks/useIsRepMember";
import { useMyAliases } from "@/hooks/useMyAliases";
import { useSessionPermits } from "@/hooks/useSessionPermits";
import { useDreamDenom } from "@/hooks/useDreamDenom";
import { useStakeableDream } from "@/hooks/useStakeableDream";
import { useFundingStakes } from "@/hooks/useFundingStakes";
import FundFromStake, { resolveFunding } from "@/components/FundFromStake";
import { nowSeconds, partialUnstakeMsg } from "@/lib/stakeFunding";
import {
  contentConviction,
  getCollectParams,
  getContentRep,
  getParams as getBlogParams,
  memberStakePool,
  stakesByStaker,
  stakesByTarget,
  tagStakePool,
} from "@/lib/api";
import { RepMsgTypeUrls } from "@/lib/tx";
import { txErrorMessage } from "@/lib/errors";
import { formatMicroDream, microToInput, toMicro } from "@/lib/stakeAmount";
import { StakeTargetType } from "@/types/rep";
import type { ContentRepResponse, RepStake } from "@/types/rep";

type StakeTargetKey = (typeof StakeTargetType)[keyof typeof StakeTargetType];

const CONTENT_TYPES = new Set<string>([
  StakeTargetType.BLOG_CONTENT,
  StakeTargetType.BLOG_REPLY_CONTENT,
  StakeTargetType.FORUM_CONTENT,
  StakeTargetType.COLLECTION_CONTENT,
]);

// Content nobody but its author can hide earns the author reputation only
// while it carries an author bond (x/rep content_rep_min_author_bond): an
// upheld content challenge, which needs the bond, is the only verdict that
// can take that reputation back.
const BOND_GATED_REP = new Set<string>([StakeTargetType.BLOG_CONTENT, StakeTargetType.BLOG_REPLY_CONTENT]);

const NOUNS: Record<string, string> = {
  [StakeTargetType.PROJECT]: "project",
  [StakeTargetType.MEMBER]: "member",
  [StakeTargetType.TAG]: "tag",
  [StakeTargetType.BLOG_CONTENT]: "dream",
  [StakeTargetType.BLOG_REPLY_CONTENT]: "reply",
  [StakeTargetType.FORUM_CONTENT]: "spark",
  [StakeTargetType.COLLECTION_CONTENT]: "collection",
};

export interface StakeOnTargetProps {
  /** One of PROJECT, MEMBER, TAG, BLOG_CONTENT, BLOG_REPLY_CONTENT, FORUM_CONTENT, COLLECTION_CONTENT. */
  targetType: StakeTargetKey;
  /** Numeric id (project, post, reply, collection). */
  targetId?: string;
  /** Member address or tag name. */
  targetIdentifier?: string;
  /** Author, owner or the member itself: the chain refuses a stake from them. */
  owner?: string | null;
  /** Set when the caller knows the chain will refuse a stake (e.g. a completed project). */
  unavailableReason?: string | null;
  /** Set for anonymous ephemeral content, which the chain keeps past its
   * expiry once conviction reaches that module's conviction_renewal_threshold. */
  renewal?: "blog" | "collect" | null;
  /** Tighter layout without the panel frame, for spots such as replies. */
  compact?: boolean;
  /** Mount with the form open (when opened from a menu); Cancel then calls onClose. */
  defaultOpen?: boolean;
  onClose?: () => void;
  className?: string;
}

interface Totals {
  total: string; // micro-DREAM
  stakers: number | null;
  conviction: number | null;
  mine: bigint | null;
}

function sumMine(stakes: RepStake[], isMine: (a: string) => boolean): bigint {
  return stakes.filter((s) => isMine(s.staker)).reduce((sum, s) => sum + BigInt(s.amount || "0"), BigInt(0));
}

/**
 * Inline MsgStake for one target, so a reader can back a project, member,
 * tag, dream, reply, spark or collection where they see it instead of finding it
 * again on the Staking page. Shows what is staked there now; the stake form
 * opens on demand. Unstaking and rewards stay on the Staking page.
 */
export default function StakeOnTarget({
  targetType,
  targetId = "",
  targetIdentifier = "",
  owner,
  unavailableReason,
  renewal,
  compact = false,
  defaultOpen = false,
  onClose,
  className = "",
}: StakeOnTargetProps) {
  const dream = useDreamDenom();
  const { address, connected, signAndBroadcast } = useWallet();
  const { isMine } = useMyAliases();
  const isMember = useIsRepMember(address);
  const permits = useSessionPermits();

  const typeNum = stakeTargetTypeFromJSON(targetType);
  const isContent = CONTENT_TYPES.has(targetType);
  const noun = NOUNS[targetType] || "target";

  const [totals, setTotals] = useState<Totals | null>(null);
  const [open, setOpen] = useState(defaultOpen);
  // Balance and params load once the form opens: this control can sit on
  // every reply in a thread.
  const { stakeable, refresh } = useStakeableDream(open && isMember ? address : null);
  const [amount, setAmount] = useState("");
  const [useMax, setUseMax] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  // Covering a shortfall from another stake needs MsgUnstake too (sessions).
  const canFund = permits(RepMsgTypeUrls.Unstake);
  const { fundingStakes, reloadFundingStakes } = useFundingStakes(open && isMember && canFund ? address : null);
  const [fundId, setFundId] = useState<string | null>(null);
  const [nowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [threshold, setThreshold] = useState(0);
  // What the stakes on this content earned its author this season (x/rep
  // content_rep, chain v1.1.3). Read in the full layout only, so a thread of
  // compact reply controls does not send one request each.
  const [contentRep, setContentRep] = useState<ContentRepResponse | null>(null);
  useEffect(() => {
    if (!isContent || compact || !targetId) return;
    let active = true;
    getContentRep(typeNum, targetId)
      .then((r) => { if (active) setContentRep(r); })
      .catch(() => { /* none recorded, or a node before v1.1.3 */ });
    return () => { active = false; };
  }, [isContent, compact, typeNum, targetId]);
  const repEarned = parseFloat(contentRep?.total || "0") || 0;
  const repNote = contentRep?.record?.barred
    ? `A challenge against this ${noun} was upheld, so stakes on it no longer earn the author reputation.`
    : repEarned > 0
      ? `Stakes on this ${noun} have earned its author ${repEarned.toFixed(2)} reputation this season${
          contentRep?.record?.amounts?.length
            ? ` (${contentRep.record.amounts.map((a) => `#${a.tag}`).join(", ")})`
            : ""
        }.`
      : null;

  useEffect(() => {
    if (!renewal) return;
    let active = true;
    const read =
      renewal === "blog"
        ? getBlogParams().then((r) => r.params?.conviction_renewal_threshold)
        : getCollectParams().then((r) => (r.params as { conviction_renewal_threshold?: string })?.conviction_renewal_threshold);
    read
      .then((v) => {
        if (active) setThreshold(parseFloat(v || "0") || 0);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [renewal]);

  // Fetches only; callers set state from the result, after the await.
  const fetchTotals = useCallback(async (): Promise<Totals | null> => {
    try {
      if (targetType === StakeTargetType.MEMBER || targetType === StakeTargetType.TAG) {
        if (!targetIdentifier) return null;
        const pool =
          targetType === StakeTargetType.MEMBER
            ? await memberStakePool(targetIdentifier)
            : await tagStakePool(targetIdentifier);
        // Pooled targets have no numeric id to list by; the viewer's own share
        // comes from their stake list.
        let mine: bigint | null = null;
        if (address) {
          const own = await stakesByStaker(address, { limit: "200" }).catch(() => null);
          if (own) {
            mine = sumMine(
              (own.stakes || []).filter((s) => s.target_type === targetType && s.target_identifier === targetIdentifier),
              isMine
            );
          }
        }
        return { total: pool.pool?.total_staked || "0", stakers: null, conviction: null, mine };
      }
      if (!targetId || targetId === "0") return null;
      const [list, conv] = await Promise.all([
        stakesByTarget(typeNum, targetId, { limit: "200" }).catch(() => null),
        isContent ? contentConviction(typeNum, targetId).catch(() => null) : Promise.resolve(null),
      ]);
      const stakes = list?.stakes || [];
      const total = conv?.total_staked ?? stakes.reduce((sum, s) => sum + BigInt(s.amount || "0"), BigInt(0)).toString();
      return {
        total,
        stakers: conv ? Number(conv.staker_count || 0) : new Set(stakes.map((s) => s.staker)).size,
        conviction: conv ? parseFloat(conv.total_conviction || "0") : null,
        mine: list && address ? sumMine(stakes, isMine) : null,
      };
    } catch {
      return null;
    }
  }, [targetType, targetId, targetIdentifier, typeNum, isContent, address, isMine]);

  useEffect(() => {
    let active = true;
    fetchTotals().then((next) => {
      if (active) setTotals(next);
    });
    return () => {
      active = false;
    };
  }, [fetchTotals]);

  const isOwner = connected && !!owner && isMine(owner);
  const minStake = BigInt(String(stakeable?.params.min_stake_amount ?? "0") || "0");
  // Per-target and across-all-content caps (content targets only).
  let capLeft: bigint | null = null;
  if (isContent && stakeable) {
    const perTarget = BigInt(String(stakeable.params.max_content_stake_per_member ?? "0") || "0");
    const overall = BigInt(String(stakeable.params.max_total_content_stake_per_member ?? "0") || "0");
    const left: bigint[] = [];
    if (perTarget > BigInt(0) && totals?.mine != null) left.push(perTarget - totals.mine);
    if (overall > BigInt(0)) left.push(overall - stakeable.contentStaked);
    if (left.length) capLeft = left.reduce((a, b) => (b < a ? b : a));
    if (capLeft !== null && capLeft < BigInt(0)) capLeft = BigInt(0);
  }
  const spendable =
    stakeable && capLeft !== null && capLeft < stakeable.available ? capLeft : stakeable?.available ?? null;

  const micro = amount ? toMicro(amount) : null;
  const amountInvalid = amount !== "" && (micro === null || micro <= BigInt(0));
  const belowMin = micro !== null && micro > BigInt(0) && minStake > BigInt(0) && micro < minStake;
  const overAvailable = !useMax && micro !== null && stakeable !== null && micro > stakeable.available;
  const overCap = !useMax && micro !== null && capLeft !== null && micro > capLeft && !overAvailable;
  const minDuration = Number(stakeable?.params.min_stake_duration_seconds ?? 0) || 0;
  const destination = { targetType, targetId, targetIdentifier };
  const shortfall = overAvailable && micro !== null && stakeable ? micro - stakeable.available : BigInt(0);
  const funding = resolveFunding({
    stakes: fundingStakes,
    shortfall,
    minDurationSeconds: minDuration,
    nowSec,
    exclude: destination,
    selectedId: fundId,
  });
  const funded = overAvailable && funding.source !== null;

  // Why the viewer can't stake here, if they can't. Not connected or not a
  // member: no button at all, the totals still show.
  let blocked: string | null = null;
  if (unavailableReason) blocked = unavailableReason;
  else if (isOwner) blocked = targetType === StakeTargetType.MEMBER ? "You can't stake on yourself." : `You can't stake on your own ${noun}.`;
  else if (!permits(RepMsgTypeUrls.Stake)) blocked = "Your session key can't stake. Sign in with your wallet to stake.";
  const canStake = connected && isMember === true && !blocked;

  const handleStake = async () => {
    if (!address || micro === null) return;
    setSubmitting(true);
    setError(null);
    try {
      let value = micro;
      const fresh = await refresh();
      if (fresh && useMax) {
        value = spendable !== null && spendable < fresh.available ? spendable : fresh.available;
        setAmount(microToInput(value));
      }
      if (value <= BigInt(0)) return;
      // Whatever the free DREAM can't cover comes from the chosen stake, in
      // this same tx, sized against the balance just re-read.
      const free = fresh?.available ?? stakeable?.available ?? null;
      const msgs = [];
      if (free !== null && value > free) {
        const { source } = resolveFunding({
          stakes: fundingStakes,
          shortfall: value - free,
          minDurationSeconds: minDuration,
          nowSec: nowSeconds(),
          exclude: destination,
          selectedId: fundId,
        });
        if (!source || !canFund) return; // the inline message explains it
        msgs.push(partialUnstakeMsg(address, source, value - free));
      }
      await signAndBroadcast([
        ...msgs,
        {
          typeUrl: RepMsgTypeUrls.Stake,
          value: {
            staker: address,
            // int32 enum, not the JSON string key (amino sigverify).
            targetType: typeNum,
            // uint64: BigInt so a zero id on MEMBER / TAG is omitted the way
            // the chain's amino renderer omits it.
            targetId: targetId ? BigInt(targetId) : BigInt(0),
            targetIdentifier,
            amount: value.toString(),
          },
        },
      ]);
      setOpen(false);
      setAmount("");
      setUseMax(false);
      setDone(true);
      setFundId(null);
      if (msgs.length) void reloadFundingStakes();
      const [next] = await Promise.all([fetchTotals(), refresh()]);
      if (next) setTotals(next);
    } catch (err) {
      setError(txErrorMessage(err, "Failed to stake"));
    } finally {
      setSubmitting(false);
    }
  };

  const explainer = (() => {
    switch (targetType) {
      case StakeTargetType.PROJECT:
        return `Earns ${dream} rewards while the project is active, plus a bonus when it completes.`;
      case StakeTargetType.MEMBER:
        return `Earns a share of this member's ${dream} earnings.`;
      case StakeTargetType.TAG:
        return `Earns a share of ${dream} from initiatives tagged #${targetIdentifier}.`;
      default:
        // Content stakes pay the staker nothing. From an Established or
        // higher member they earn the author reputation in the content's
        // tags, which a verdict against the content takes back.
        return BOND_GATED_REP.has(targetType)
          ? `Adds conviction to this ${noun} and earns you no rewards. From an Established or higher member it also earns the author reputation, while the ${noun} carries an author bond.`
          : `Adds conviction to this ${noun} and earns you no rewards. From an Established or higher member it also earns the author reputation.`;
    }
  })();

  // Conviction is time-weighted (it ramps up while the DREAM stays staked) and
  // counted in micro-DREAM, so show progress toward the threshold, not units.
  const renewalNote =
    renewal && isContent && threshold > 0 && totals?.conviction != null
      ? totals.conviction >= threshold
        ? `Conviction is enough to keep this ${noun} past its expiry.`
        : `Conviction keeps this ${noun} past its expiry. It is at ${Math.floor(
            (totals.conviction / threshold) * 100
          )}% of what it needs and builds while DREAM stays staked.`
      : null;

  const total = totals?.total ?? "0";
  const summary = (
    <>
      <span className="text-zinc-300">
        {formatMicroDream(total)} {dream}
      </span>{" "}
      staked
      {totals?.stakers ? ` by ${totals.stakers} ${totals.stakers === 1 ? "member" : "members"}` : ""}
      {totals?.mine && totals.mine > BigInt(0) ? (
        <>
          {" "}
          (yours: {formatMicroDream(totals.mine.toString())})
        </>
      ) : null}
    </>
  );

  const toggle = canStake && (
    <button
      type="button"
      onClick={() => {
        if (open && onClose) onClose();
        setOpen(!open);
        setError(null);
        setDone(false);
      }}
      className="rounded-lg border border-indigo-700/50 px-2.5 py-1 text-xs font-medium text-indigo-300 transition-colors hover:bg-indigo-900/20"
    >
      {open ? "Cancel" : "Stake"}
    </button>
  );

  return (
    <div
      className={
        compact
          ? `text-xs text-zinc-500 ${className}`
          : `rounded-lg border border-zinc-800 bg-zinc-900/40 p-4 text-xs text-zinc-500 ${className}`
      }
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="inline-flex items-center gap-1.5">
          <svg className="h-3.5 w-3.5 text-indigo-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M12 2l3 7h7l-5.5 4.5L18 21l-6-4-6 4 1.5-7.5L2 9h7z" />
          </svg>
          {summary}
        </span>
        <span className="ml-auto">{toggle}</span>
      </div>

      {!compact && <p className="mt-1.5">{explainer}</p>}
      {repNote && <p className="mt-1">{repNote}</p>}
      {renewalNote && <p className="mt-1 text-emerald-400/80">{renewalNote}</p>}
      {blocked && connected && isMember === true && (!compact || defaultOpen) && <p className="mt-1 text-zinc-500">{blocked}</p>}
      {defaultOpen && connected && isMember === false && <p className="mt-1 text-zinc-500">Only members can stake {dream}.</p>}
      {done && (
        <p className="mt-1 text-emerald-400">
          Staked. Manage it on the{" "}
          <Link href="/contribute?view=staking" className="text-indigo-400 hover:text-indigo-300">
            Staking page
          </Link>
          .
        </p>
      )}

      {open && canStake && (
        <div className="mt-3 space-y-2">
          {compact && <p>{explainer}</p>}
          <div className="flex items-center gap-2">
            <input
              type="text"
              inputMode="decimal"
              placeholder={`Amount (${dream})`}
              value={amount}
              onChange={(e) => {
                const v = e.target.value;
                if (v === "" || /^\d*\.?\d*$/.test(v)) {
                  setAmount(v);
                  setUseMax(false);
                  setError(null);
                }
              }}
              className="w-40 rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-1.5 text-sm text-zinc-200 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleStake}
              disabled={submitting || !amount || amountInvalid || belowMin || (overAvailable && !funded) || overCap}
              className="sd-btn sd-btn-primary"
            >
              {submitting ? "Staking..." : "Stake"}
            </button>
          </div>
          {spendable !== null && (
            <div className="flex items-center gap-3">
              <span>
                Available: {formatMicroDream(spendable.toString())} {dream}
              </span>
              {spendable > BigInt(0) && (
                <button
                  type="button"
                  onClick={() => {
                    setAmount(microToInput(spendable));
                    setUseMax(true);
                    setError(null);
                  }}
                  className="text-indigo-400 transition-colors hover:text-indigo-300"
                >
                  Max
                </button>
              )}
            </div>
          )}
          {amountInvalid && <p className="text-red-400">Enter a valid amount greater than 0.</p>}
          {belowMin && (
            <p className="text-red-400">
              The minimum stake is {formatMicroDream(minStake.toString())} {dream}.
            </p>
          )}
          {funded && stakeable && (
            <FundFromStake
              stakes={fundingStakes}
              shortfall={shortfall}
              minDurationSeconds={minDuration}
              nowSec={nowSec}
              exclude={destination}
              selectedId={fundId}
              onSelect={setFundId}
              free={stakeable.available}
              dream={dream}
            />
          )}
          {overAvailable && !funded && (
            <p className="text-red-400">
              That is more than your available {dream}
              {fundingStakes
                ? ", and none of your member, tag or project stakes is large enough to cover the rest."
                : "."}
            </p>
          )}
          {overCap && capLeft !== null && (
            <p className="text-red-400">
              Content stakes are capped. You can add up to {formatMicroDream(capLeft.toString())} {dream} more.
            </p>
          )}
          {error && <p className="text-red-400">{error}</p>}
        </div>
      )}
    </div>
  );
}
