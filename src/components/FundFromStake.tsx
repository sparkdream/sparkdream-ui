"use client";

import { useEffect, useState } from "react";
import { pendingStakeRewards } from "@/lib/api";
import { formatMicroDream } from "@/lib/stakeAmount";
import { fundingCandidates, fundingLabel, isMature, spellDuration } from "@/lib/stakeFunding";
import type { StakeTargetRef } from "@/lib/stakeFunding";
import { StakeTargetType } from "@/types/rep";
import type { RepStake } from "@/types/rep";

export interface FundingInputs {
  stakes: RepStake[] | null;
  shortfall: bigint;
  minDurationSeconds: number;
  nowSec: number;
  exclude?: StakeTargetRef;
  selectedId: string | null;
}

/** The stake a shortfall would come from: the picked one while it can still
 * cover it, else the best candidate. null when none can. Forms call this at
 * submit with the fresh shortfall so the tx matches what was on screen. */
export function resolveFunding({
  stakes,
  shortfall,
  minDurationSeconds,
  nowSec,
  exclude,
  selectedId,
}: FundingInputs): { source: RepStake | null; candidates: RepStake[] } {
  if (!stakes || shortfall <= BigInt(0)) return { source: null, candidates: [] };
  const candidates = fundingCandidates(stakes, shortfall, minDurationSeconds, nowSec, exclude);
  const source = candidates.find((s) => s.id === selectedId) ?? candidates[0] ?? null;
  return { source, candidates };
}

/**
 * Offer, under a stake form whose amount is more than the free DREAM, to take
 * the difference from one of the member's stakes in the same tx. Renders
 * nothing when no stake can cover it.
 */
export default function FundFromStake({
  free,
  dream,
  onSelect,
  ...inputs
}: FundingInputs & { free: bigint; dream: string; onSelect: (id: string) => void }) {
  const { source, candidates } = resolveFunding(inputs);
  const [pending, setPending] = useState<{ id: string; amount: bigint } | null>(null);
  const sourceId = source?.id ?? null;

  useEffect(() => {
    if (!sourceId) return;
    let active = true;
    pendingStakeRewards(sourceId)
      .then((r) => {
        if (active) setPending({ id: sourceId, amount: BigInt(r.pending_rewards || "0") });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [sourceId]);

  if (!source) return null;
  const mature = isMature(source, inputs.minDurationSeconds, inputs.nowSec);
  const left = BigInt(source.amount) - inputs.shortfall;
  const rewards = pending?.id === source.id ? pending.amount : null;
  const matureAlt = !mature && candidates.find((c) => isMature(c, inputs.minDurationSeconds, inputs.nowSec));

  return (
    <div className="rounded-lg border border-indigo-900/50 bg-indigo-950/20 px-3 py-2 text-xs text-zinc-400">
      <p>
        You have {formatMicroDream(free.toString())} {dream} free. The other{" "}
        <span className="text-zinc-200">
          {formatMicroDream(inputs.shortfall.toString())} {dream}
        </span>{" "}
        comes from this stake, in the same transaction:
      </p>
      <select
        value={source.id}
        onChange={(e) => onSelect(e.target.value)}
        className="mt-1.5 w-full rounded-md border border-zinc-700 bg-zinc-800/60 px-2 py-1 text-xs text-zinc-200 focus:border-indigo-500 focus:outline-none"
      >
        {candidates.map((c) => (
          <option key={c.id} value={c.id}>
            {fundingLabel(c, dream)}
          </option>
        ))}
      </select>
      <p className="mt-1.5">
        {formatMicroDream(left.toString())} {dream} stays staked there.
        {source.target_type === StakeTargetType.MEMBER && " Your share of this member's earnings shrinks with it."}
      </p>
      {rewards !== null && rewards > BigInt(0) && mature && (
        <p className="mt-1 text-emerald-400/80">
          Its {formatMicroDream(rewards.toString())} {dream} of pending rewards is paid out with it.
        </p>
      )}
      {!mature && (
        <p className="mt-1 text-amber-400">
          This stake is under{" "}
          {spellDuration(inputs.minDurationSeconds)} old, so drawing on it forfeits
          {rewards !== null && rewards > BigInt(0)
            ? ` its ${formatMicroDream(rewards.toString())} ${dream} of pending rewards.`
            : " any rewards it has earned so far."}
          {matureAlt ? " An older stake in the list doesn't." : ""}
        </p>
      )}
    </div>
  );
}
