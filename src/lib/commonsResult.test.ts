import { test } from "node:test";
import assert from "node:assert/strict";
import { describeResult, summarizeResult } from "./commonsResult";

const tally = (yes: string, no = "0", abstain = "0", veto = "0") => ({
  yes_weight: yes,
  no_weight: no,
  abstain_weight: abstain,
  no_with_veto_weight: veto,
});

test("percentage policy reads as a share of the body", () => {
  const r = {
    tally: tally("2.000000000000000000", "1.000000000000000000"),
    body_weight: "3.000000000000000000",
    policy_type: "percentage",
    threshold: "0.66",
    decided_at: "1",
  };
  const s = summarizeResult(r);
  assert.equal(s.turnout, 100);
  assert.equal(s.needed, "66%");
  assert.equal(s.reached, "66.7%");
  assert.equal(
    describeResult(r),
    "Yes was 66.7% of the group's voting weight and needed 66%. Turnout was 100%."
  );
});

test("absolute threshold reads as a yes weight", () => {
  const r = {
    tally: tally("1.000000000000000000", "0", "1.000000000000000000"),
    body_weight: "4.000000000000000000",
    policy_type: "threshold",
    threshold: "2",
    decided_at: "1",
  };
  assert.equal(
    describeResult(r),
    "Yes weight was 1 and needed a yes weight of 2. Turnout was 50%."
  );
});

test("membership changes mention the strict majority, and a missing body drops turnout", () => {
  const r = {
    tally: tally("1.000000000000000000"),
    body_weight: "",
    policy_type: "percentage",
    threshold: "0.5",
    strict_majority: true,
    decided_at: "1",
  };
  const s = summarizeResult(r);
  assert.equal(s.turnout, null);
  assert.equal(
    describeResult(r),
    "Yes weight was 1 and needed 50% of the group's voting weight, and more than half of the group because it changes membership."
  );
});
