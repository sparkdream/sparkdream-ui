// How a group (x/commons) proposal's vote reads once voting has closed.
//
// The chain freezes the vote on the proposal as `result` when it leaves
// SUBMITTED: the weights per option, the weight of the members who could
// vote, and the decision policy that applied. Before that existed the tally
// was recounted on every query against the group's current members, which is
// still what a proposal closed before the upgrade gets.

import type { ProposalResult } from "@/types/commons";

export interface ResultSummary {
  /** Share of the body's weight that voted yes, 0-100. null without a body. */
  yesShare: number | null;
  /** Share of the body's weight that voted at all, 0-100. null without a body. */
  turnout: number | null;
  /** What it took to pass, as a phrase: "66%" or "a yes weight of 2". */
  needed: string;
  /** What yes reached, in the same terms as `needed`. */
  reached: string;
  /** Membership changes also needed more than half of the body in favour. */
  strictMajority: boolean;
}

function num(v: string | undefined): number {
  const n = parseFloat(v || "0");
  return Number.isFinite(n) ? n : 0;
}

/** Trim a decimal weight for display: "2.000000000000000000" -> "2". */
function weight(n: number): string {
  return String(Math.round(n * 1000) / 1000);
}

function percent(n: number): string {
  return `${Math.round(n * 10) / 10}%`;
}

export function summarizeResult(result: ProposalResult): ResultSummary {
  const yes = num(result.tally?.yes_weight);
  const cast =
    yes +
    num(result.tally?.no_weight) +
    num(result.tally?.abstain_weight) +
    num(result.tally?.no_with_veto_weight);
  const body = num(result.body_weight);
  const yesShare = body > 0 ? (yes / body) * 100 : null;
  const turnout = body > 0 ? (cast / body) * 100 : null;

  // A percentage policy measures yes against the whole body; any other
  // policy is an absolute yes weight.
  const isPercentage = result.policy_type === "percentage";
  return {
    yesShare,
    turnout,
    needed: isPercentage
      ? percent(num(result.threshold) * 100)
      : `a yes weight of ${weight(num(result.threshold))}`,
    reached:
      isPercentage && yesShare !== null ? percent(yesShare) : weight(yes),
    strictMajority: !!result.strict_majority,
  };
}

/** One or two plain sentences for under the tally bar. */
export function describeResult(result: ProposalResult): string {
  const s = summarizeResult(result);
  const isPercentage = result.policy_type === "percentage";
  const strict = s.strictMajority
    ? ", and more than half of the group because it changes membership"
    : "";
  const parts = [
    isPercentage && s.yesShare !== null
      ? `Yes was ${s.reached} of the group's voting weight and needed ${s.needed}${strict}.`
      : isPercentage
        ? // The body's weight was not recorded, so yes cannot be put as a share.
          `Yes weight was ${s.reached} and needed ${s.needed} of the group's voting weight${strict}.`
        : `Yes weight was ${s.reached} and needed ${s.needed}${strict}.`,
  ];
  if (s.turnout !== null) parts.push(`Turnout was ${percent(s.turnout)}.`);
  return parts.join(" ");
}
