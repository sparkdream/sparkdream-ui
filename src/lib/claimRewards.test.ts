// The claim button must never add a commission withdrawal the chain would
// refuse, since it shares one transaction with the reward claims.
//
//   npm test

import assert from "node:assert/strict";
import { test } from "node:test";
import { fromBech32, toBech32 } from "@cosmjs/encoding";
import { buildClaimMsgs, claimsCommission, validatorOperatorAddress } from "./claimRewards";
import { DistributionMsgTypeUrls } from "./tx";

const bytes = new Uint8Array(20).fill(7);
const account = toBech32("sprkdrm", bytes);
const operator = toBech32("sprkdrmvaloper", bytes);
const other = toBech32("sprkdrmvaloper", new Uint8Array(20).fill(9));

test("validatorOperatorAddress keeps the key bytes under the valoper prefix", () => {
  const got = validatorOperatorAddress(account, "sprkdrm");
  assert.equal(got, operator);
  assert.deepEqual(fromBech32(got as string).data, bytes);
  assert.equal(validatorOperatorAddress("not-an-address", "sprkdrm"), null);
});

test("a delegator's claim carries reward withdrawals only", () => {
  const msgs = buildClaimMsgs({
    delegator: account,
    rewardValidators: [other, operator],
    operatorAddress: null,
    commission: BigInt(0),
    includeCommission: true,
  });
  assert.equal(msgs.length, 2);
  assert.ok(msgs.every((m) => m.typeUrl === DistributionMsgTypeUrls.WithdrawDelegatorReward));
  assert.deepEqual(msgs[0].value, { delegatorAddress: account, validatorAddress: other });
});

test("an operator's claim adds the commission withdrawal last", () => {
  const msgs = buildClaimMsgs({
    delegator: account,
    rewardValidators: [operator],
    operatorAddress: operator,
    commission: BigInt(1),
    includeCommission: true,
  });
  assert.equal(msgs.length, 2);
  assert.equal(msgs[1].typeUrl, DistributionMsgTypeUrls.WithdrawValidatorCommission);
  assert.deepEqual(msgs[1].value, { validatorAddress: operator });
});

test("commission alone can be claimed", () => {
  const msgs = buildClaimMsgs({
    delegator: account,
    rewardValidators: [],
    operatorAddress: operator,
    commission: BigInt(5),
    includeCommission: true,
  });
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].typeUrl, DistributionMsgTypeUrls.WithdrawValidatorCommission);
});

test("commission is left out when none is waiting or the operator opts out", () => {
  const base = { delegator: account, rewardValidators: [operator], operatorAddress: operator };
  assert.equal(buildClaimMsgs({ ...base, commission: BigInt(0), includeCommission: true }).length, 1);
  assert.equal(buildClaimMsgs({ ...base, commission: BigInt(9), includeCommission: false }).length, 1);
  assert.equal(claimsCommission({ operatorAddress: null, commission: BigInt(9), includeCommission: true }), false);
});
