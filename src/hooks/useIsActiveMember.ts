"use client";

import { useEffect, useState } from "react";
import { loadRepMember } from "@/lib/repMember";
import { MemberStatus } from "@/types/rep";

/**
 * Whether `address` is an ACTIVE x/rep member. `null` while unknown or with
 * no address. Several chain powers need more than a member record: a zeroed
 * or inactive member keeps their name on what they created and none of the
 * power (running a project, naming its admins).
 */
export function useIsActiveMember(address: string | null | undefined): boolean | null {
  const [state, setState] = useState<{ address: string; active: boolean } | null>(null);
  useEffect(() => {
    if (!address) return;
    let cancelled = false;
    loadRepMember(address).then((m) => {
      if (!cancelled) setState({ address, active: m?.status === MemberStatus.ACTIVE });
    });
    return () => {
      cancelled = true;
    };
  }, [address]);
  return address && state?.address === address ? state.active : null;
}
