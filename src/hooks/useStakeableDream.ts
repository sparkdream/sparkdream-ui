"use client";

import { useCallback, useEffect, useState } from "react";
import { getLatestBlockHeight, getRepMember, getRepParams } from "@/lib/api";
import { primeRepMember } from "@/lib/repMember";
import { decToInt18, spendableAfterDecay } from "@/lib/stakeAmount";

export interface StakeableDream {
  /** Micro-DREAM that can be staked now: balance minus everything already
   * locked, less any decay due before the tx can land. */
  available: bigint;
  /** Micro-DREAM the member holds across all content stakes. */
  contentStaked: bigint;
  /** x/rep params, for the stake minimum and caps. */
  params: Record<string, unknown>;
}

async function readStakeable(address: string | null | undefined): Promise<StakeableDream | null> {
  if (!address) return null;
  try {
    // Height first: if a boundary passes between the two reads, the member
    // record is the later one and already carries that epoch's decay.
    const [height, params] = await Promise.all([getLatestBlockHeight(), getRepParams()]);
    const res = await getRepMember(address);
    if (!res.member?.address) return null;
    primeRepMember(address, res.member);
    const unlocked = BigInt(res.member.dream_balance || "0") - BigInt(res.member.staked_dream || "0");
    return {
      available: spendableAfterDecay(
        unlocked > BigInt(0) ? unlocked : BigInt(0),
        BigInt(height),
        BigInt(String(params.params.epoch_blocks ?? "0")),
        decToInt18(String(params.params.unstaked_decay_rate ?? "0"))
      ),
      contentStaked: BigInt(res.member.content_staked_dream || "0"),
      params: params.params,
    };
  } catch {
    return null;
  }
}

/**
 * What `address` can stake right now. `refresh` re-reads it (call it just
 * before broadcasting: the figure on screen may predate an epoch boundary or
 * a lock taken elsewhere) and returns the fresh value, or null when it could
 * not be read. The chain enforces the real limit either way.
 */
export function useStakeableDream(address: string | null | undefined) {
  const [state, setState] = useState<StakeableDream | null>(null);

  const refresh = useCallback(async (): Promise<StakeableDream | null> => {
    const next = await readStakeable(address);
    // A failed re-read keeps the last figure; the chain still enforces it.
    if (next) setState(next);
    return next;
  }, [address]);

  useEffect(() => {
    let active = true;
    readStakeable(address).then((next) => {
      if (active) setState(next);
    });
    return () => {
      active = false;
    };
  }, [address]);

  return { stakeable: state, refresh };
}
