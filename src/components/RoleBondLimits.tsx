"use client";

import { formatSpark } from "@/lib/utils";
import { useDreamDenom } from "@/hooks/useDreamDenom";
import type { BondedRoleConfig } from "@/types/rep";

/**
 * The idle-bond limits a bonded role carries (chain v1.1.2, BondedRoleConfig
 * max_bond and inactivity_unbond_epochs). A role bond does not decay, so the
 * chain caps how much one holder may keep in it and releases the bond of a
 * holder who stops acting while others in the role keep working.
 *
 * `action` names what counts as acting in this role ("filing a verdict").
 * Renders nothing when the role sets neither limit or the node predates them.
 */
export default function RoleBondLimits({
  config,
  action,
  className = "",
}: {
  config: BondedRoleConfig | null | undefined;
  action: string;
  className?: string;
}) {
  const dream = useDreamDenom();
  if (!config) return null;
  const maxBond = config.max_bond && /^\d+$/.test(config.max_bond) && config.max_bond !== "0" ? config.max_bond : null;
  const idle =
    config.inactivity_unbond_epochs && /^\d+$/.test(config.inactivity_unbond_epochs) && config.inactivity_unbond_epochs !== "0"
      ? Number(config.inactivity_unbond_epochs)
      : null;
  if (!maxBond && idle === null) return null;
  return (
    <div className={`space-y-0.5 text-xs text-zinc-500 ${className}`}>
      {maxBond && (
        <p>
          Maximum bond: {formatSpark(maxBond)} {dream}. Anything above it is queued to unbond.
        </p>
      )}
      {idle !== null && (
        <p>
          Go {idle.toLocaleString()} {idle === 1 ? "epoch" : "epochs"} without {action} while others in
          the role act, and your uncommitted bond is queued to unbond.
        </p>
      )}
    </div>
  );
}
