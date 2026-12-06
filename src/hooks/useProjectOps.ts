"use client";

import { useCallback, useEffect, useState } from "react";
import { getCouncilMembers } from "@/lib/api";
import { PROJECT_COUNCILS, findProjectCouncil } from "@/lib/projectCouncil";
import { useMyAliases } from "@/hooks/useMyAliases";

/**
 * Which Operations Committees the connected member sits on, for x/rep's
 * project-scoped powers (chain v1.1.3 projectOpsStanding): wherever an
 * initiative handler accepts the Operations Committee (offer, unassign,
 * close, reserve SPARK, verification policy, complete, disapprove, resolve an
 * escalation) it is the committee of the project's own council, not of any
 * council. A stored council that names none of the three falls back to any
 * council's committee, as the chain does.
 *
 * Returns `isOpsFor(project.council)`. False while loading or disconnected.
 */
export function useProjectOps(address: string | null | undefined): (council: string | undefined | null) => boolean {
  const { isMine } = useMyAliases();
  // Committee name -> member addresses. Three small reads, once per address.
  const [members, setMembers] = useState<Record<string, string[]>>({});

  useEffect(() => {
    if (!address) return;
    let live = true;
    Promise.all(
      PROJECT_COUNCILS.map((c) =>
        getCouncilMembers(c.committee)
          .then((r) => [c.committee, (r.members || []).map((m) => m.address)] as const)
          .catch(() => [c.committee, [] as string[]] as const)
      )
    ).then((rows) => {
      if (live) setMembers(Object.fromEntries(rows));
    });
    return () => {
      live = false;
    };
  }, [address]);

  return useCallback(
    (council: string | undefined | null) => {
      if (!address) return false;
      const sits = (committee: string) => (members[committee] || []).some((m) => isMine(m));
      const match = findProjectCouncil(council);
      if (match) return sits(match.committee);
      return PROJECT_COUNCILS.some((c) => sits(c.committee));
    },
    [address, members, isMine]
  );
}
