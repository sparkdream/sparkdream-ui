"use client";

import { useEffect, useState } from "react";
import { getCouncilMembers, listGroups } from "@/lib/api";
import { relatedGroups } from "@/lib/commons";
import { useMyAliases } from "@/hooks/useMyAliases";
import type { Market } from "@/types/futarchy";

/**
 * Whether the connected member is barred from trading in a Confidence Vote
 * market because they sit on the council it judges, or on that council's
 * parent or child body (chain v1.1.2, x/futarchy isTargetGroupMember via
 * x/commons IsGroupOrRelatedMember). Returns the body's name when blocked,
 * null otherwise, including while loading and on any read failure: the chain
 * still refuses the trade, this only saves a signature.
 */
export function useCouncilTradeBlock(market: Market | null | undefined): string | null {
  const { isMine } = useMyAliases();
  const policy = market?.target_group_policy ?? "";
  // Keyed by the policy it was read for, so a stale list never applies to
  // another market.
  const [read, setRead] = useState<{ policy: string; members: { body: string; addresses: string[] }[] }>({
    policy: "",
    members: [],
  });

  useEffect(() => {
    if (!policy) return;
    let live = true;
    (async () => {
      try {
        const groups = (await listGroups()).group ?? [];
        const bodies = relatedGroups(groups, policy);
        const lists = await Promise.all(
          bodies.map((g) =>
            getCouncilMembers(g.index)
              .then((r) => ({ body: g.index, addresses: (r.members ?? []).map((m) => m.address) }))
              .catch(() => ({ body: g.index, addresses: [] as string[] })),
          ),
        );
        if (live) setRead({ policy, members: lists });
      } catch {
        if (live) setRead({ policy, members: [] });
      }
    })();
    return () => {
      live = false;
    };
  }, [policy]);

  if (!policy || read.policy !== policy) return null;
  for (const { body, addresses } of read.members) {
    if (addresses.some((a) => isMine(a))) return body;
  }
  return null;
}
