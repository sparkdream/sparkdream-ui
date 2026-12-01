// How an x/rep project's `council` field maps to commons groups.
//
// project.council names a council, never a committee: x/rep resolves the
// reviewing and approving Operations Committee from it (x/commons
// normalizeCouncilName + resolveCommitteeName in the chain repo). The chain
// accepts the short key or the full council name alike.

export const PROJECT_COUNCILS = [
  { key: "technical", group: "Technical Council", committee: "Technical Operations Committee" },
  { key: "ecosystem", group: "Ecosystem Council", committee: "Ecosystem Operations Committee" },
  { key: "commons", group: "Commons Council", committee: "Commons Operations Committee" },
] as const;

export type ProjectCouncil = (typeof PROJECT_COUNCILS)[number];

/** The council a stored project.council names, by short key or full name. */
export function findProjectCouncil(council: string | undefined | null): ProjectCouncil | undefined {
  const c = (council ?? "").trim().toLowerCase();
  if (!c) return undefined;
  return PROJECT_COUNCILS.find((p) => p.key === c || p.group.toLowerCase() === c);
}

/** Human label for a stored project.council. Anything that is not a council
 *  (a committee name an earlier version of the project form allowed) is
 *  shown as stored. */
export function councilLabel(council: string): string {
  return findProjectCouncil(council)?.group ?? council;
}

/** Names of the commons groups whose policy may approve a project's budget
 *  through a proposal: the council and its Operations Committee. A council
 *  field that is not a council still matches a group of exactly that name
 *  (the chain looks the field up as a group name first), so such a record is
 *  approvable by that group alone. Gov can always approve, but not with SPARK. */
export function projectApproverGroups(council: string | undefined | null): string[] {
  const match = findProjectCouncil(council);
  if (match) return [match.group, match.committee];
  const raw = (council ?? "").trim();
  return raw ? [raw] : [];
}

/** The Operations Committee that reviews a project, or undefined when its
 *  council field names no council. */
export function projectReviewCommittee(council: string | undefined | null): string | undefined {
  return findProjectCouncil(council)?.committee;
}

/**
 * Checks an approval against what the project asked for, as x/rep
 * ApproveProject and escrowProjectSpark do. Amounts are micro-denom integer
 * strings. Returns the reason the chain would refuse it, or null.
 */
export function approvalProblem(
  requestedBudget: string | undefined,
  requestedSpark: string | undefined,
  approvedBudget: string,
  approvedSpark: string,
): string | null {
  const toBig = (s: string | undefined) => {
    if (!s || !/^\d+$/.test(s)) return null;
    return BigInt(s);
  };
  const budget = toBig(approvedBudget);
  const spark = toBig(approvedSpark);
  if (budget === null || spark === null) return "Amounts must be whole numbers of at least zero.";
  const reqBudget = toBig(requestedBudget);
  const reqSpark = toBig(requestedSpark);
  if (reqBudget !== null && budget > reqBudget) return "The approved budget cannot exceed what the project requested.";
  if (reqSpark !== null && spark > reqSpark) return "The approved SPARK cannot exceed what the project requested.";
  if (spark > BigInt(0) && budget === BigInt(0)) return "SPARK can only be approved together with a budget above zero.";
  return null;
}
