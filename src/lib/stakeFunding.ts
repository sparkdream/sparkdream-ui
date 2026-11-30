// Covering a stake's shortfall from one of the member's existing stakes: a
// partial MsgUnstake and the MsgStake go out in one tx, so the freed DREAM
// never sits unstaked (and decaying) and a failed stake undoes the unstake.

import { RepMsgTypeUrls } from "@/lib/tx";
import { truncateAddress } from "@/lib/utils";
import { StakeTargetType } from "@/types/rep";
import type { RepStake } from "@/types/rep";
import { formatMicroDream } from "@/lib/stakeAmount";

// Stakes a member parks DREAM in. Initiative and content stakes are left out:
// drawing on them would quietly lower conviction on something they chose to back.
export const FUNDING_TARGET_TYPES = new Set<string>([
  StakeTargetType.MEMBER,
  StakeTargetType.TAG,
  StakeTargetType.PROJECT,
]);

export interface StakeTargetRef {
  targetType: string;
  targetId?: string;
  targetIdentifier?: string;
}

export function isSameTarget(stake: RepStake, target: StakeTargetRef): boolean {
  if (stake.target_type !== target.targetType) return false;
  if (target.targetIdentifier) return stake.target_identifier === target.targetIdentifier;
  return stake.target_id === (target.targetId || "0");
}

/** Whether the stake is old enough that settling it pays its rewards
 * (x/rep stakeMeetsMinDuration: block time - created_at >= min duration). */
export function isMature(stake: RepStake, minDurationSeconds: number, nowSec: number): boolean {
  if (minDurationSeconds <= 0) return true;
  return nowSec - parseInt(stake.created_at || "0", 10) >= minDurationSeconds;
}

/**
 * Stakes that can cover `shortfall` micro-DREAM, best first: ones old enough
 * not to forfeit rewards, then the largest. The destination target itself is
 * skipped (moving DREAM from it onto itself would only churn rewards).
 */
export function fundingCandidates(
  stakes: RepStake[],
  shortfall: bigint,
  minDurationSeconds: number,
  nowSec: number,
  exclude?: StakeTargetRef
): RepStake[] {
  return stakes
    .filter(
      (s) =>
        FUNDING_TARGET_TYPES.has(s.target_type) &&
        BigInt(s.amount || "0") >= shortfall &&
        !(exclude && isSameTarget(s, exclude))
    )
    .sort((a, b) => {
      const ma = isMature(a, minDurationSeconds, nowSec) ? 1 : 0;
      const mb = isMature(b, minDurationSeconds, nowSec) ? 1 : 0;
      if (ma !== mb) return mb - ma;
      const da = BigInt(a.amount || "0");
      const db = BigInt(b.amount || "0");
      return da === db ? 0 : db > da ? 1 : -1;
    });
}

export function fundingLabel(stake: RepStake, dream: string): string {
  const what =
    stake.target_type === StakeTargetType.MEMBER
      ? `Member ${truncateAddress(stake.target_identifier)}`
      : stake.target_type === StakeTargetType.TAG
        ? `Tag #${stake.target_identifier}`
        : `Project #${stake.target_id}`;
  return `${what} (${formatMicroDream(stake.amount)} ${dream})`;
}

/** The partial unstake that frees `amount` micro-DREAM from `stake`. Goes
 * before the MsgStake in the same tx. */
export function partialUnstakeMsg(staker: string, stake: RepStake, amount: bigint) {
  return {
    typeUrl: RepMsgTypeUrls.Unstake,
    value: { staker, stakeId: BigInt(stake.id), amount: amount.toString() },
  };
}

/** Wall-clock unix seconds, for age checks made at submit time. */
export function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

// "1 day", "12 hours": the min stake duration, spelled out for a sentence.
export function spellDuration(seconds: number): string {
  const unit = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  if (seconds >= 86400 && seconds % 86400 === 0) return unit(seconds / 86400, "day");
  if (seconds >= 3600) return unit(Math.round(seconds / 3600), "hour");
  return unit(Math.max(1, Math.round(seconds / 60)), "minute");
}
