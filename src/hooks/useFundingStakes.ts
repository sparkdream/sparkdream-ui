"use client";

import { useCallback, useEffect, useState } from "react";
import { stakesByStaker } from "@/lib/api";
import { FUNDING_TARGET_TYPES } from "@/lib/stakeFunding";
import type { RepStake } from "@/types/rep";

async function readFundingStakes(address: string | null | undefined): Promise<RepStake[] | null> {
  if (!address) return null;
  try {
    const res = await stakesByStaker(address, { limit: "200" });
    return (res.stakes || []).filter((s) => FUNDING_TARGET_TYPES.has(s.target_type));
  } catch {
    return null;
  }
}

/**
 * The member's stakes that a stake form may draw a shortfall from (member,
 * tag and project stakes). Pass null to skip loading, e.g. while the form is
 * closed. `reload` re-reads after a tx changed them.
 */
export function useFundingStakes(address: string | null | undefined) {
  const [stakes, setStakes] = useState<RepStake[] | null>(null);

  useEffect(() => {
    let active = true;
    readFundingStakes(address).then((next) => {
      if (active) setStakes(next);
    });
    return () => {
      active = false;
    };
  }, [address]);

  const reload = useCallback(async () => {
    const next = await readFundingStakes(address);
    setStakes(next);
    return next;
  }, [address]);

  return { fundingStakes: stakes, reloadFundingStakes: reload };
}
