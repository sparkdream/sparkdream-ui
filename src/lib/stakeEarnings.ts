import { StakeTargetType } from "@/types/rep";
import { formatDecPercent } from "@/lib/utils";

// Stakes that earn DREAM (x/rep IsRewardBearingType). Content conviction
// stakes and author bonds earn none, and have nothing to claim or compound.
export const REWARD_BEARING_TYPES = new Set<string>([
  StakeTargetType.INITIATIVE,
  StakeTargetType.PROJECT,
  StakeTargetType.MEMBER,
  StakeTargetType.TAG,
]);

const AUTHOR_BOND_TYPES = new Set<string>([
  StakeTargetType.BLOG_AUTHOR_BOND,
  StakeTargetType.FORUM_AUTHOR_BOND,
  StakeTargetType.COLLECTION_AUTHOR_BOND,
  StakeTargetType.BLOG_REPLY_AUTHOR_BOND,
]);

// A LegacyDec x/rep param as a percent, or null when the params have not
// loaded or the rate is zero (the copy then names no figure).
function rate(params: Record<string, unknown> | null | undefined, key: string): string | null {
  const raw = params?.[key];
  if (typeof raw !== "string" || !(parseFloat(raw) > 0)) return null;
  return formatDecPercent(raw);
}

/**
 * What a stake on `targetType` earns, in a sentence or two. The rates are
 * governance params, so they are read from `params` (x/rep) and left out when
 * unavailable. `brief` is the one-line form shown on an existing stake.
 *
 * Mirrors the chain: member and tag pools take a share of the completer
 * reward when an initiative completes; initiative and project stakes draw a
 * capped per-epoch yield from the seasonal pool, plus a completion bonus paid
 * to stakers at arm's length from the work; everything else earns nothing.
 */
export function stakeEarnings(
  targetType: string,
  params: Record<string, unknown> | null | undefined,
  dream: string,
  brief = false
): string {
  const of = (r: string | null) => (r ? `${r} of` : "part of");
  const upTo = (r: string | null) => (r ? `up to ${r} per epoch` : "a yield each epoch");

  switch (targetType) {
    case StakeTargetType.MEMBER: {
      const share = of(rate(params, "member_stake_revenue_share"));
      return brief
        ? `Earns a share of ${share} the ${dream} this member earns for completing initiatives.`
        : `Stakers on a member share ${share} the ${dream} that member earns for completing initiatives, in proportion to their stake.`;
    }
    case StakeTargetType.TAG: {
      const share = of(rate(params, "tag_stake_revenue_share"));
      return brief
        ? `Earns a share of ${share} the ${dream} earned for completing initiatives with this tag.`
        : `Stakers on a tag share ${share} the ${dream} earned for completing initiatives with that tag, in proportion to their stake. An initiative with several tags divides it evenly between them.`;
    }
    case StakeTargetType.INITIATIVE:
    case StakeTargetType.PROJECT: {
      const project = targetType === StakeTargetType.PROJECT;
      const noun = project ? "project" : "initiative";
      const yieldRate = upTo(rate(params, "staking_reward_yield_per_epoch"));
      const bonus = rate(params, project ? "project_completion_bonus_rate" : "initiative_completion_bonus_rate");
      const multiple = parseFloat(String(params?.max_completion_bonus_stake_multiple ?? ""));
      // A zero multiple switches the bonus off on the chain.
      const hasBonus = !params || (bonus !== null && multiple > 0);
      if (brief) {
        return hasBonus
          ? `Earns ${yieldRate} from the season's staking pool, plus a share of the completion bonus if you are independent of the ${noun}.`
          : `Earns ${yieldRate} from the season's staking pool.`;
      }
      const base = `Earns ${yieldRate} from the season's staking pool while the ${noun} is ${project ? "active" : "open"}.`;
      if (!hasBonus) return base;
      const pool = bonus ? `a bonus of up to ${bonus} of ${project ? "the budget it spent" : "its budget"}` : "a bonus";
      const cap = multiple > 0 ? `, capped at ${multiple} times what they staked` : "";
      return `${base} If it completes, stakers independent of the ${noun} also share ${pool}${cap}.`;
    }
    default:
      if (AUTHOR_BOND_TYPES.has(targetType)) return `Earns no ${dream}. Held as your author bond.`;
      return brief
        ? `Earns no ${dream}. Adds to this item's conviction.`
        : `This stake earns no ${dream}. It adds to the item's conviction.`;
  }
}
