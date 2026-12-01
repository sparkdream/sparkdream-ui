// Helpers operating on commons (council/committee) Group objects.

import type { Group } from "@/types/commons";

/**
 * Only councils and operations committees hold spendable treasuries.
 * Governance committees and the supervisory board have FundingWeight 0 and
 * no max_spend_per_epoch budget, so MsgSpendFromCommons from them would
 * always fail.
 */
export function canSpendTreasury(group: Group): boolean {
  const name = group.index;
  return name.endsWith(" Council") || name.includes("Operations Committee");
}

/**
 * The bodies whose members x/commons counts as "of" a group: the group
 * itself, its parent, and its direct children (IsGroupOrRelatedMember). Used
 * where the chain refuses an action to that circle, such as trading in a
 * Confidence Vote market on one's own council.
 */
export function relatedGroups(groups: Group[], policyAddress: string): Group[] {
  const target = groups.find((g) => g.policy_address === policyAddress);
  if (!target) return [];
  return groups.filter(
    (g) =>
      g === target ||
      (target.parent_policy_address && g.policy_address === target.parent_policy_address) ||
      g.parent_policy_address === target.policy_address,
  );
}
