// The messages behind the Delegate screen's claim button.
//
// A validator operator earns two balances: rewards on their own delegations
// (like every delegator) and commission on everyone's. They are withdrawn by
// different messages, and commission only by the operator account.

import { fromBech32, toBech32 } from "@cosmjs/encoding";
import { DistributionMsgTypeUrls } from "@/lib/tx";

/**
 * The validator operator address of an account: same key bytes under the
 * `valoper` prefix. Whether a validator exists there is for the caller to
 * check against the validator list.
 */
export function validatorOperatorAddress(account: string, accPrefix: string): string | null {
  try {
    return toBech32(`${accPrefix}valoper`, fromBech32(account).data);
  } catch {
    return null;
  }
}

export interface ClaimInput {
  /** The connected account. */
  delegator: string;
  /** Validators with at least one base-denom unit of rewards waiting. */
  rewardValidators: string[];
  /** The connected account's own validator, when it operates one. */
  operatorAddress: string | null;
  /** Commission waiting, floored to whole base-denom units. */
  commission: bigint;
  /** The operator's choice to claim commission with the rewards. */
  includeCommission: boolean;
}

/**
 * One transaction's worth of withdrawals. Commission is added only when a
 * whole base-denom unit is waiting: the chain refuses a smaller withdrawal,
 * and that would fail the reward claims sharing the transaction.
 */
export function buildClaimMsgs(input: ClaimInput): { typeUrl: string; value: Record<string, string> }[] {
  const msgs: { typeUrl: string; value: Record<string, string> }[] = input.rewardValidators.map(
    (validatorAddress) => ({
      typeUrl: DistributionMsgTypeUrls.WithdrawDelegatorReward,
      value: { delegatorAddress: input.delegator, validatorAddress },
    }),
  );
  if (claimsCommission(input)) {
    msgs.push({
      typeUrl: DistributionMsgTypeUrls.WithdrawValidatorCommission,
      value: { validatorAddress: input.operatorAddress as string },
    });
  }
  return msgs;
}

/** Whether the claim built from `input` withdraws commission. */
export function claimsCommission(
  input: Pick<ClaimInput, "operatorAddress" | "commission" | "includeCommission">,
): boolean {
  return input.includeCommission && !!input.operatorAddress && input.commission > BigInt(0);
}
