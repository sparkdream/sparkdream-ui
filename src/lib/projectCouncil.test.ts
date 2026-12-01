import { test } from "node:test";
import assert from "node:assert/strict";
import {
  approvalProblem,
  councilLabel,
  findProjectCouncil,
  projectApproverGroups,
  projectReviewCommittee,
} from "./projectCouncil";

test("a stored council is found by short key or full name, in any case", () => {
  assert.equal(findProjectCouncil("technical")?.group, "Technical Council");
  assert.equal(findProjectCouncil("Technical Council")?.key, "technical");
  assert.equal(findProjectCouncil(" COMMONS ")?.committee, "Commons Operations Committee");
  assert.equal(findProjectCouncil("Technical Operations Committee"), undefined);
  assert.equal(findProjectCouncil(""), undefined);
  assert.equal(findProjectCouncil(undefined), undefined);
});

test("labels show the council name and leave anything else as stored", () => {
  assert.equal(councilLabel("ecosystem"), "Ecosystem Council");
  assert.equal(councilLabel("Technical Operations Committee"), "Technical Operations Committee");
});

test("a council project is approvable by the council and its Operations Committee", () => {
  assert.deepEqual(projectApproverGroups("technical"), ["Technical Council", "Technical Operations Committee"]);
  assert.deepEqual(projectApproverGroups("Commons Council"), ["Commons Council", "Commons Operations Committee"]);
});

test("a committee stored as the council is approvable by that group alone", () => {
  assert.deepEqual(projectApproverGroups("Technical Operations Committee"), ["Technical Operations Committee"]);
  assert.equal(projectReviewCommittee("Technical Operations Committee"), undefined);
  assert.deepEqual(projectApproverGroups(""), []);
});

test("approval bounds match the chain", () => {
  assert.equal(approvalProblem("100", "50", "100", "50"), null);
  assert.equal(approvalProblem("100", "50", "10", "0"), null);
  assert.match(approvalProblem("100", "50", "101", "0") ?? "", /budget cannot exceed/);
  assert.match(approvalProblem("100", "50", "100", "51") ?? "", /SPARK cannot exceed/);
  assert.match(approvalProblem("100", "50", "0", "1") ?? "", /together with a budget/);
  assert.match(approvalProblem("100", "50", "-1", "0") ?? "", /whole numbers/);
  // A record without a stored request is bounded only by the SPARK rule.
  assert.equal(approvalProblem(undefined, undefined, "5", "5"), null);
});
