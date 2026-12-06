// Rep module types matching Cosmos SDK proto JSON responses.
// Field names use snake_case to match the LCD REST API response format.

export interface RepMember {
  address: string;
  dream_balance: string;
  staked_dream: string;
  lifetime_earned: string;
  lifetime_burned: string;
  reputation_scores: Record<string, string>;
  lifetime_reputation: Record<string, string>;
  /** Per-tag forum rep streamed by x/forum Back author (post conviction)
   * stakes. Kept apart from reputation_scores; counts toward the
   * PROVISIONAL and ESTABLISHED trust thresholds only. */
  forum_rep_per_tag?: Record<string, string>;
  /** base64 ZK public key registered for anonymous actions (x/shield); absent until registered. */
  zk_public_key?: string;
  trust_level: string;
  trust_level_updated_at: string;
  joined_season: number;
  joined_at: string;
  invited_by: string;
  invitation_chain: string[];
  invitation_credits: number;
  status: string;
  zeroed_at: string;
  zeroed_count: number;
  last_decay_epoch: string;
  /** DREAM tipped this epoch (an amount, not a count). Stale once
   * last_tip_epoch falls behind the current epoch; absent on older records. */
  tips_sent_this_epoch?: string;
  last_tip_epoch: string;
  completed_interims_count: number;
  completed_initiatives_count: number;
  /** DREAM received through tips and initiative bounty payouts this epoch,
   * bounded by max_transfer_received_per_epoch. Resets lazily: stale once
   * last_transfer_received_epoch falls behind the current epoch. */
  transfer_received_this_epoch?: string;
  last_transfer_received_epoch?: string;
  last_credit_reset_season: string;
  reputation_gained_this_epoch: Record<string, string>;
  last_rep_gain_epoch: string;
  joined_at_height?: string;
  content_staked_dream?: string;
  /** Season-scale counterpart of transfer_received_this_epoch, bounded by
   * max_transfer_received_per_season. */
  transfer_received_this_season?: string;
  last_transfer_received_season?: string;
  /** DREAM this member escrowed into initiative bounties this epoch, bounded
   * by max_initiative_bounty_per_funder_epoch. */
  initiative_bounty_funded_this_epoch?: string;
  last_initiative_bounty_epoch?: string;
  /** Content license the member agreed to publish under ("CC0-1.0"), set at
   * invitation acceptance (or in genesis for founders) and never changed. The
   * agreement was made at joined_at / joined_at_height. */
  content_license?: string;
  /** Unix seconds of each finalized KEY-path migration in the rolling window. */
  key_migration_times?: string[];
  /** Unix seconds of the last finalized migration (any path); "0" = never. */
  last_migrated_at?: string;
  /** base64 ZK public key waiting for zk_key_activates_at_epoch. */
  pending_zk_public_key?: string;
  zk_key_activates_at_epoch?: string;
  /** Season of the last ZK key change: one change per season. */
  last_zk_key_change_season?: string;
  zk_key_changed?: boolean;
  /** Set by a RECOVERY or COUNCIL migration: the next key change skips the season cap. */
  zk_key_cooldown_exempt?: boolean;
  /** The key was cleared (MsgClearZkPublicKey); the next registration still waits the delay. */
  zk_key_cleared?: boolean;
  /** DREAM minted this season by initiatives this member completed, bounded
   * by max_member_initiative_reward_share of the season cap (chain v1.1.2).
   * Valid for last_initiative_reward_season only. */
  initiative_rewards_this_season?: string;
  last_initiative_reward_season?: string;
  /** Completed initiatives that were externally assigned or approved by an
   * independent reviewer. With completed_interims_count it counts toward
   * established_min_reviewed_initiatives. */
  completed_verified_initiatives_count?: number;
}

// ---- Member key migration ----------------------------------------------------

export const MigrationPath = {
  UNSPECIFIED: "MIGRATION_PATH_UNSPECIFIED",
  KEY: "MIGRATION_PATH_KEY",
  RECOVERY: "MIGRATION_PATH_RECOVERY",
  COUNCIL: "MIGRATION_PATH_COUNCIL",
} as const;

export const MigrationStatus = {
  UNSPECIFIED: "MIGRATION_STATUS_UNSPECIFIED",
  REQUESTED: "MIGRATION_STATUS_REQUESTED",
  ACCEPTED: "MIGRATION_STATUS_ACCEPTED",
  OBJECTED: "MIGRATION_STATUS_OBJECTED",
  FINALIZED: "MIGRATION_STATUS_FINALIZED",
  CANCELLED: "MIGRATION_STATUS_CANCELLED",
  EXPIRED: "MIGRATION_STATUS_EXPIRED",
  FAILED: "MIGRATION_STATUS_FAILED",
} as const;

/** Enum numbers, for query parameters: the REST gateway only takes an enum by number. */
export const MIGRATION_STATUS_NUMBER: Record<string, number> = {
  [MigrationStatus.UNSPECIFIED]: 0,
  [MigrationStatus.REQUESTED]: 1,
  [MigrationStatus.ACCEPTED]: 2,
  [MigrationStatus.OBJECTED]: 3,
  [MigrationStatus.FINALIZED]: 4,
  [MigrationStatus.CANCELLED]: 5,
  [MigrationStatus.EXPIRED]: 6,
  [MigrationStatus.FAILED]: 7,
};

export const MIGRATION_PATH_LABELS: Record<string, string> = {
  [MigrationPath.UNSPECIFIED]: "Unknown",
  [MigrationPath.KEY]: "Key change",
  [MigrationPath.RECOVERY]: "Recovery",
  [MigrationPath.COUNCIL]: "Committee decision",
};

export const MIGRATION_STATUS_LABELS: Record<string, string> = {
  [MigrationStatus.UNSPECIFIED]: "Unknown",
  [MigrationStatus.REQUESTED]: "Waiting for the new address",
  [MigrationStatus.ACCEPTED]: "Accepted, waiting out the delay",
  [MigrationStatus.OBJECTED]: "Objected, before a jury",
  [MigrationStatus.FINALIZED]: "Done",
  [MigrationStatus.CANCELLED]: "Cancelled",
  [MigrationStatus.EXPIRED]: "Expired",
  [MigrationStatus.FAILED]: "Failed",
};

export function isPendingMigrationStatus(status?: string): boolean {
  return status === MigrationStatus.REQUESTED || status === MigrationStatus.ACCEPTED || status === MigrationStatus.OBJECTED;
}

export interface MemberMigration {
  id: string;
  from_address: string;
  to_address: string;
  path?: string;
  status?: string;
  /** Unix seconds. */
  requested_at?: string;
  accepted_at?: string;
  /** Unix seconds at which the EndBlocker finalizes an accepted migration. */
  executes_at?: string;
  jury_review_id?: string;
  evidence_uri?: string;
  objector?: string;
  /** uspark. */
  objection_bond?: string;
  failure_reason?: string;
  finalized_at?: string;
  /**
   * Unix seconds. Set on an OBJECTED committee move whose jury reached no
   * verdict: the objection is with x/gov until then. "0" when not escalated.
   */
  escalated_until?: string;
}

export interface RecoveryCommitment {
  /** base64 SHA-256 commitment. */
  commitment: string;
  /** Unix seconds from which it can be revealed. */
  effective_at?: string;
}

export interface PendingCommitmentRemoval {
  commitment: string;
  removal_at?: string;
}

export interface RecoveryCommitmentSet {
  commitments?: RecoveryCommitment[];
  pending_removals?: PendingCommitmentRemoval[];
}

/** A sealed recovery commit (MsgCommitRecovery), waiting for its reveal. */
export interface RecoveryCommit {
  /** base64 seal. */
  sealed: string;
  submitter: string;
  /** Block height it landed at: the reveal waits recovery_reveal_min_blocks from here. */
  height: string;
  /** Unix seconds; the deposit burns if it isn't revealed by then. */
  expires_at: string;
  /** uspark. */
  deposit?: string;
}

export interface CanonicalResponse {
  /** The identity's current address (the address itself when it never migrated). */
  canonical: string;
  tombstoned?: boolean;
  path?: string;
}

export interface AliasesResponse {
  canonical: string;
  /** Canonical first, then every predecessor. */
  addresses?: string[];
  /** Canonical plus predecessors inside the dedup horizon. */
  recent?: string[];
}

export interface MemberMigrationResponse {
  migration: MemberMigration;
}

export interface MemberMigrationsResponse {
  migrations: MemberMigration[];
  pagination?: { next_key?: string | null; total?: string };
}

export interface RecoveryCommitmentsResponse {
  set?: RecoveryCommitmentSet;
}

/**
 * The member key migration slice of the rep params, as the LCD renders it
 * (int64 and Int as strings). Durations are seconds unless noted. Read it
 * out of RepParamsResponse.params with readMigrationParams (src/lib/migration.ts).
 */
export interface RepMigrationParams {
  migration_enabled?: boolean;
  /** Off when gov considers account signatures broken ("Q-day switch"); recovery and council still work. */
  key_path_enabled?: boolean;
  key_migration_delay?: string;
  recovery_migration_delay?: string;
  council_migration_delay?: string;
  migration_accept_window?: string;
  migration_cooldown?: string;
  max_key_migrations_per_window?: number | string;
  key_migration_window?: string;
  recovery_change_delay?: string;
  /** Blocks, not seconds. */
  recovery_reveal_min_blocks?: string;
  recovery_commit_ttl?: string;
  /** uspark. */
  recovery_commit_deposit?: string;
  /** uspark. */
  migration_objection_bond?: string;
  /** Epochs. */
  zk_key_activation_delay?: string;
}

export interface VerificationPolicy {
  default_review: string;
  requires_domain_rep: boolean;
  min_verifier_reputation: string;
  min_verifier_count: number;
  review_period_epochs: string;
  challenge_period_epochs: string;
  requires_creator_approval: boolean;
}

export interface RepProject {
  id: string;
  name: string;
  description: string;
  creator: string;
  tags: string[];
  category_name: string;
  council: string;
  approved_budget: string;
  allocated_budget: string;
  spent_budget: string;
  approved_spark: string;
  spent_spark: string;
  verification_policy: VerificationPolicy;
  status: string;
  approved_by: string;
  approved_at: string;
  completed_at: string;
  /** True for self-publish projects that skipped council approval (zero
   * budget, APPRENTICE/STANDARD tiers only, rewards minted on completion). */
  permissionless?: boolean;
  /** Block height after which the EndBlocker auto-expires this project if
   * still PROPOSED. Set to creation_height + params.proposed_project_expiry_blocks
   * for budget-backed projects; "0" for permissionless ones (no expiry) and
   * cleared once the project transitions out of PROPOSED. */
  expiry_block_height?: string;
  /** PROJECT_APPROVAL or BUDGET_REVIEW interim the Operations Committee was
   * given when this budget-backed project was proposed; "0" when none (chain
   * v1.0.57). Paid on approval, expired unpaid on cancel or expiry. */
  approval_interim_id?: string;
  /** What the proposal asked for (micro-DREAM / uspark). Approval may not
   * exceed these. Empty or "0" on permissionless projects. */
  requested_budget?: string;
  requested_spark?: string;
  /** uspark live initiatives have reserved and not yet been paid (chain
   * v1.1.2). spent_spark + allocated_spark <= approved_spark. */
  allocated_spark?: string;
  /** Policy address the escrowed SPARK came from; the unspent remainder goes
   * back to it when the project ends. Empty when no SPARK was approved. */
  spark_funder?: string;
  /** What the proposal promised and the steps toward it, as written.
   * Informational (chain v1.1.3). */
  deliverables?: string[];
  milestones?: string[];
  /** Times MsgAmendProject re-pointed the project to another council (capped
   * at MAX_PROJECT_COUNCIL_CHANGES). */
  council_changes?: number;
  /** Members who accepted the admin role: they create, offer, close and fund
   * the project's initiatives, edit its text, and are insiders like the
   * creator. At most MAX_PROJECT_ADMINS with invited_admins. */
  admins?: string[];
  /** Named by the creator, not yet accepted. No power. */
  invited_admins?: string[];
  /** Block height of the last MsgUpdateProject; "0"/absent when the text is
   * as proposed. */
  text_updated_at?: string;
}

/** x/rep MaxProjectAdmins: admins plus invited admins. */
export const MAX_PROJECT_ADMINS = 5;
/** x/rep cap on MsgAmendProject council changes per project. */
export const MAX_PROJECT_COUNCIL_CHANGES = 3;

export interface Initiative {
  id: string;
  project_id: string;
  title: string;
  description: string;
  tags: string[];
  tier: string;
  category: string;
  budget: string;
  assignee: string;
  assigned_at: string;
  deliverable_uri: string;
  submitted_at: string;
  required_conviction: string;
  current_conviction: string;
  external_conviction: string;
  conviction_last_updated: string;
  review_period_end: string;
  challenge_period_end: string;
  /**
   * Advisory endorsements from stakers who signed MsgApproveInitiative with
   * approved=true. Nothing consults this list: conviction gates payout and the
   * bonded reviewers' verdicts gate quality. Disapproval is Operations
   * Committee only and closes the initiative outright.
   */
  approvals: string[];
  status: string;
  created_at: string;
  completed_at: string;
  propagated_conviction: string;
  /**
   * DREAM locked by a self-assigning project creator (budget-backed projects
   * only). Returned on completion, on release of the assignment and on close;
   * burned on upheld challenge.
   * Optional: nodes older than v1.0.26 don't return it.
   */
  self_assign_bond?: string;
  /**
   * Address that submitted MsgCreateInitiative, recorded on state so authorship
   * is answerable from a node query rather than only from the initiative_created
   * event. Immutable once set. Optional: absent on initiatives created before
   * the field existed, and on nodes that predate it.
   */
  creator?: string;
  /**
   * The definition of done, fixed at creation and immutable afterwards. Gives a
   * challenger a concrete criterion to cite (Challenge.criteria_id) and a
   * reviewer's per-item verdict a real referent. Replaces the removed
   * template_id, which resolved against a registry no message could write to.
   */
  acceptance_criteria?: VerificationCriteria[];
  /**
   * Which review round the work is on. A reviewer rejection returns the
   * initiative to ASSIGNED and increments this, so the assignee can fix and
   * resubmit; each round collects its own verdicts. Bounded by
   * params.max_review_rounds, after which a rejection is terminal.
   */
  review_round?: number;
  /**
   * Height at which the current round's review window closes. Past this with
   * the gate unmet, the round escalates to the Operations Committee.
   */
  review_deadline?: string;
  /** How the committee resolved an escalation for the current round. */
  review_escalation?: string;
  /**
   * Approving verdicts this round needs, snapshotted from the project's
   * verification policy when the review window opened. Read instead of the live
   * policy so a project cannot relax its own standard out from under work
   * already under review. Zero means no per-project gate, though the chain-wide
   * review_required_above_budget threshold still applies on top.
   */
  required_verifiers?: number;
  /**
   * uspark reserved for the assignee from the project's escrowed SPARK (chain
   * v1.1.2). Paid on completion, released back to the project on close or
   * rejection. Zero on permissionless projects.
   */
  spark_reward?: string;
  /**
   * The member an OPEN initiative is reserved for (chain v1.1.3): until
   * offer_expires_at (unix seconds) only they can take it. Empty when there
   * is no offer; cleared on assignment. A lapsed offer is not cleaned up, so
   * compare offer_expires_at with the clock (see liveOffer).
   */
  offered_to?: string;
  offer_expires_at?: string;
}

/** The member an OPEN initiative is reserved for right now, or "" when it
 * has no offer or the offer has lapsed. */
export function liveOffer(
  initiative: Pick<Initiative, "offered_to" | "offer_expires_at">,
  nowMs: number = Date.now()
): string {
  if (!initiative.offered_to) return "";
  return Number(initiative.offer_expires_at || "0") * 1000 > nowMs ? initiative.offered_to : "";
}

/**
 * Conviction recomputed on demand for one initiative (query_initiative_conviction.go).
 * `threshold` is the required conviction, restated here so a caller polling this
 * endpoint does not have to hold the initiative record alongside it.
 */
export interface InitiativeConvictionResponse {
  total_conviction: string;
  external_conviction: string;
  threshold: string;
  propagated_conviction: string;
}

// Initiative review (chain commits 70dce72, 32f2cee).
//
// Conviction measures whether people wanted the work done, not whether it was
// done, so completion above params.review_required_above_budget now needs a
// bonded reviewer's verdict as well. Reviewers are paid per verdict filed and
// never per approval, and commit bond scaled to the initiative budget that a
// jury slashes if it overturns them.

export const CriteriaType = {
  BINARY: "CRITERIA_TYPE_BINARY",
  SCALE: "CRITERIA_TYPE_SCALE",
  TEXT: "CRITERIA_TYPE_TEXT",
} as const;

export const CRITERIA_TYPE_LABELS: Record<string, string> = {
  [CriteriaType.BINARY]: "Pass / fail",
  [CriteriaType.SCALE]: "Scored 0-100",
  [CriteriaType.TEXT]: "Written answer",
};

// Numeric values match the on-chain CriteriaType enum. Sent as ints in tx
// messages, read back as the string form from the LCD.
export const CriteriaTypeValue = {
  BINARY: 0,
  SCALE: 1,
  TEXT: 2,
} as const;

/** One item in an initiative's definition of done. */
export interface VerificationCriteria {
  id: string;
  question: string;
  type: string;
  required: boolean;
  how_to_verify: string;
  evidence: string;
}

/** A reviewer's (or juror's) verdict on a single acceptance criterion. */
export interface CriteriaVote {
  criteria_id: string;
  passed: boolean;
  /** 0-100 for SCALE criteria; ignored for BINARY and TEXT. */
  score?: number;
  notes?: string;
}

/** One bonded reviewer's verdict on one round of submitted work. */
export interface InitiativeReview {
  initiative_id: string;
  round: number;
  reviewer: string;
  approved: boolean;
  criteria_votes?: CriteriaVote[];
  comments: string;
  created_at: string;
  /**
   * Bond committed against this verdict, released when the challenge window
   * closes unchallenged and slashed when a jury overturns it.
   */
  bond_reserved: string;
  /** Set once the bond has been released or slashed. */
  settled: boolean;
}

export interface InitiativeReviewRound {
  round: number;
  reviews: InitiativeReview[];
  approvals: number;
}

/**
 * Every round's verdicts plus what the current round adds up to against the
 * gate. `satisfied` is reported rather than recomputed client-side, because
 * approvals >= required is not the whole rule: a committee escalation can
 * satisfy or fail the gate on its own.
 */
export interface InitiativeReviewsResponse {
  rounds?: InitiativeReviewRound[];
  current_round: number;
  approvals: number;
  required: number;
  satisfied: boolean;
}

/** How the Operations Committee resolved an escalated review round. */
export const ReviewEscalation = {
  NONE: "REVIEW_ESCALATION_NONE",
  APPROVED: "REVIEW_ESCALATION_APPROVED",
  REJECTED: "REVIEW_ESCALATION_REJECTED",
  PASSED: "REVIEW_ESCALATION_PASSED",
} as const;

export const REVIEW_ESCALATION_LABELS: Record<string, string> = {
  [ReviewEscalation.NONE]: "Not escalated",
  [ReviewEscalation.APPROVED]: "Committee approved",
  [ReviewEscalation.REJECTED]: "Committee rejected",
  [ReviewEscalation.PASSED]: "Committee passed",
};

// Numeric values for MsgResolveReviewEscalation.resolution. NONE is not a
// resolution: the amino converter omits zero, so sending it would file an empty
// field the chain reads as unset.
export const ReviewEscalationValue = {
  APPROVED: 1,
  REJECTED: 2,
  PASSED: 3,
} as const;

/** One review round sitting with the Operations Committee. */
export interface EscalatedReview {
  initiative_id: string;
  round: number;
  /** Height at which committee silence rejects the round. */
  review_deadline: string;
  title: string;
  assignee: string;
}

export interface EscalatedReviewsResponse {
  escalations?: EscalatedReview[];
}

/**
 * DREAM escrowed against one initiative to bid reviewer attention toward it.
 * Paid out per verdict filed and split across the round's reviewers, exactly
 * like the review fee: a bounty released on completion would be a bribe to
 * approve.
 */
export interface ReviewBounty {
  initiative_id: string;
  amount: string;
  contributions?: ReviewBountyContribution[];
  /**
   * True once any verdict has been filed. Reclaim is barred from that point:
   * reviewers commit bond on the strength of the advertised bounty.
   */
  committed: boolean;
}

export interface ReviewBountyContribution {
  funder: string;
  amount: string;
  /** Block height the contribution was made, for the reclaim delay. */
  funded_at: string;
}

export interface ReviewBountyReclaimStatus {
  funder: string;
  amount: string;
  reclaimable_at_height: string;
  reclaimable: boolean;
}

export interface ReviewBountyResponse {
  bounty: ReviewBounty;
  reclaim_status?: ReviewBountyReclaimStatus[];
}

/**
 * DREAM escrowed against one initiative by members who want the work done,
 * paid to the assignee only if the initiative completes (net of the transfer
 * tax, clipped to the assignee's transfer receive limits). Closing, rejection
 * and project cancellation refund every funder in full. Distinct from
 * ReviewBounty, which pays reviewers per verdict filed.
 */
export interface InitiativeBounty {
  initiative_id: string;
  /** Total DREAM currently escrowed and unpaid (micro-DREAM). */
  amount: string;
  contributions?: InitiativeBountyContribution[];
}

export interface InitiativeBountyContribution {
  funder: string;
  amount: string;
  /** Block height, for initiative_bounty_reclaim_delay. */
  funded_at: string;
}

export interface InitiativeBountyReclaimStatus {
  funder: string;
  amount: string;
  /** Height at which the reclaim delay elapses for this contribution. */
  reclaimable_at_height: string;
  /** False whenever the initiative is not OPEN, regardless of height: an
   * assignee is working on the strength of the bounty. */
  reclaimable: boolean;
}

export interface InitiativeBountyResponse {
  bounty: InitiativeBounty;
  reclaim_status?: InitiativeBountyReclaimStatus[];
}

/**
 * SPARK escrowed against one initiative by sponsors (members or group
 * policies), paid to the assignee in full if it completes and refunded
 * otherwise (chain v1.1.2). The SPARK counterpart of InitiativeBounty: no
 * transfer tax and no receive limits, since SPARK is freely transferable.
 */
export interface InitiativeSponsorship {
  initiative_id: string;
  /** Total uspark escrowed and unpaid. */
  amount: string;
  contributions?: SponsorshipContribution[];
  /** The part of amount group policies put in. With the initiative's
   * spark_reward it is what the tier's max_spark caps. */
  treasury_amount: string;
}

export interface SponsorshipContribution {
  sponsor: string;
  amount: string;
  funded_at: string;
  /** True when the sponsor is a group policy. */
  group?: boolean;
  refund_parent?: string;
}

export interface SponsorshipReclaimStatus {
  sponsor: string;
  amount: string;
  reclaimable_at_height: string;
  /** False whenever the initiative is not OPEN, regardless of height. */
  reclaimable: boolean;
}

export interface InitiativeSponsorshipResponse {
  sponsorship: InitiativeSponsorship;
  reclaim_status?: SponsorshipReclaimStatus[];
}

export interface RepStake {
  id: string;
  staker: string;
  target_type: string;
  target_id: string;
  target_identifier: string;
  amount: string;
  created_at: string;
  last_claimed_at: string;
  reward_debt: string;
}

export interface Invitation {
  id: string;
  inviter: string;
  invitee_address: string;
  staked_dream: string;
  vouched_tags: string[];
  status: string;
  created_at: string;
  accepted_at: string;
  /** Last rep epoch of the inviter accountability window. */
  accountability_end_epoch?: string;
  /** The inviter's stake is still locked, waiting for the invitee's outcome
   * (chain v1.1.2). Set at acceptance, cleared when settled. */
  stake_held?: boolean;
  /** How the held stake was settled; UNSPECIFIED while pending or held. */
  stake_settlement?: string;
}

export const InvitationStakeSettlement = {
  UNSPECIFIED: "INVITATION_STAKE_SETTLEMENT_UNSPECIFIED",
  PROVEN: "INVITATION_STAKE_SETTLEMENT_PROVEN",
  FAILED: "INVITATION_STAKE_SETTLEMENT_FAILED",
  LAPSED: "INVITATION_STAKE_SETTLEMENT_LAPSED",
  INVITER_ZEROED: "INVITATION_STAKE_SETTLEMENT_INVITER_ZEROED",
} as const;

export const INVITATION_STAKE_SETTLEMENT_LABELS: Record<string, string> = {
  [InvitationStakeSettlement.PROVEN]: "Stake returned: invitee proven",
  [InvitationStakeSettlement.FAILED]: "Stake burned: invitee zeroed",
  [InvitationStakeSettlement.LAPSED]: "Stake returned, less the burn",
  [InvitationStakeSettlement.INVITER_ZEROED]: "Stake lost with your balance",
};

export interface Challenge {
  id: string;
  initiative_id: string;
  challenger: string;
  reason: string;
  evidence: string[];
  staked_dream: string;
  status: string;
  /** Block height, not a unix timestamp. */
  created_at: string;
  /** Block height the challenge resolved; "0" while it is still open. */
  resolved_at: string;
  /**
   * Block height by which the assignee must answer. Silence past it auto-upholds
   * the challenge, so this is a real deadline rather than a formality. Cleared
   * to "0" once the dispute moves to a jury.
   */
  response_deadline: string;
  /**
   * The acceptance criterion the work is said to fail, when the initiative
   * declared any. Optional: a challenge may still be a free-form claim, but
   * naming one turns "the work is bad" into a question a jury can settle
   * against a standard the author agreed to before starting.
   */
  criteria_id?: string;
  /** Filed anonymously through x/shield (chain v1.1.2): ESTABLISHED+ only,
   * no DREAM stake and no challenger reward. */
  anonymous?: boolean;
  /** Initiative review_round when filed. */
  review_round?: number;
}

export interface Tag {
  name: string;
  usage_count: string;
  created_at: string;
  last_used_at: string;
  expiration_index: string;
}

export interface TagBudget {
  id: string;
  group_account: string;
  tag: string;
  pool_balance: string;
  members_only: boolean;
  created_at: string;
  active: boolean;
}

export interface TagBudgetAward {
  id: string;
  budget_id: string;
  post_id: string;
  recipient: string;
  amount: string;
  reason: string;
  awarded_at: string;
  awarded_by: string;
}

// Enums

export const TrustLevel = {
  NEW: "TRUST_LEVEL_NEW",
  PROVISIONAL: "TRUST_LEVEL_PROVISIONAL",
  ESTABLISHED: "TRUST_LEVEL_ESTABLISHED",
  TRUSTED: "TRUST_LEVEL_TRUSTED",
  CORE: "TRUST_LEVEL_CORE",
} as const;

export const TRUST_LEVEL_LABELS: Record<string, string> = {
  [TrustLevel.NEW]: "New",
  [TrustLevel.PROVISIONAL]: "Provisional",
  [TrustLevel.ESTABLISHED]: "Established",
  [TrustLevel.TRUSTED]: "Trusted",
  [TrustLevel.CORE]: "Core",
};

export const MemberStatus = {
  ACTIVE: "MEMBER_STATUS_ACTIVE",
  INACTIVE: "MEMBER_STATUS_INACTIVE",
  ZEROED: "MEMBER_STATUS_ZEROED",
} as const;

export const MEMBER_STATUS_LABELS: Record<string, string> = {
  [MemberStatus.ACTIVE]: "Active",
  [MemberStatus.INACTIVE]: "Inactive",
  [MemberStatus.ZEROED]: "Zeroed",
};

export const ProjectStatus = {
  PROPOSED: "PROJECT_STATUS_PROPOSED",
  ACTIVE: "PROJECT_STATUS_ACTIVE",
  COMPLETED: "PROJECT_STATUS_COMPLETED",
  CANCELLED: "PROJECT_STATUS_CANCELLED",
  // EXPIRED is terminal — the EndBlocker flips PROPOSED projects to this
  // state once they pass their `expiry_block_height` without approval.
  // Kept (not deleted) so the audit trail of stale proposals survives.
  EXPIRED: "PROJECT_STATUS_EXPIRED",
} as const;

export const PROJECT_STATUS_LABELS: Record<string, string> = {
  [ProjectStatus.PROPOSED]: "Proposed",
  [ProjectStatus.ACTIVE]: "Active",
  [ProjectStatus.COMPLETED]: "Completed",
  [ProjectStatus.CANCELLED]: "Cancelled",
  [ProjectStatus.EXPIRED]: "Expired",
};

// Project categories are names from the governance list
// params.project_categories, not a compiled enum. These are the chain's
// defaults, offered until the params load.
export const DEFAULT_PROJECT_CATEGORIES = [
  "infrastructure",
  "ecosystem",
  "creative",
  "research",
  "operations",
] as const;

// projectCategoryLabel shows a category name with its first letter raised.
export function projectCategoryLabel(name: string | undefined): string {
  if (!name) return "";
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export const InitiativeStatus = {
  OPEN: "INITIATIVE_STATUS_OPEN",
  ASSIGNED: "INITIATIVE_STATUS_ASSIGNED",
  SUBMITTED: "INITIATIVE_STATUS_SUBMITTED",
  IN_REVIEW: "INITIATIVE_STATUS_IN_REVIEW",
  CHALLENGED: "INITIATIVE_STATUS_CHALLENGED",
  COMPLETED: "INITIATIVE_STATUS_COMPLETED",
  REJECTED: "INITIATIVE_STATUS_REJECTED",
  // Retired by the project creator or the Operations Committee, whether or not
  // anyone was assigned. The work is not being done and its budget has gone
  // back to the project, net of what review already cost.
  //
  // Replaces the former ABANDONED (7) and CANCELLED (8) pair (chain commit
  // 50c6fb6): an assignee stepping down no longer retires anything, it returns
  // the initiative to OPEN with its conviction intact, so the only terminal
  // retirement left is the project side's. CLOSED reuses tag 7, so a node that
  // predates the change would render an old ABANDONED record under this label.
  CLOSED: "INITIATIVE_STATUS_CLOSED",
} as const;

export const INITIATIVE_STATUS_LABELS: Record<string, string> = {
  [InitiativeStatus.OPEN]: "Open",
  [InitiativeStatus.ASSIGNED]: "Assigned",
  [InitiativeStatus.SUBMITTED]: "Submitted",
  [InitiativeStatus.IN_REVIEW]: "In Review",
  [InitiativeStatus.CHALLENGED]: "Challenged",
  [InitiativeStatus.COMPLETED]: "Completed",
  [InitiativeStatus.REJECTED]: "Rejected",
  [InitiativeStatus.CLOSED]: "Closed",
};

export const InitiativeTier = {
  APPRENTICE: "INITIATIVE_TIER_APPRENTICE",
  STANDARD: "INITIATIVE_TIER_STANDARD",
  EXPERT: "INITIATIVE_TIER_EXPERT",
  EPIC: "INITIATIVE_TIER_EPIC",
} as const;

export const INITIATIVE_TIER_LABELS: Record<string, string> = {
  [InitiativeTier.APPRENTICE]: "Apprentice",
  [InitiativeTier.STANDARD]: "Standard",
  [InitiativeTier.EXPERT]: "Expert",
  [InitiativeTier.EPIC]: "Epic",
};

export const InitiativeCategory = {
  FEATURE: "INITIATIVE_CATEGORY_FEATURE",
  BUGFIX: "INITIATIVE_CATEGORY_BUGFIX",
  REFACTOR: "INITIATIVE_CATEGORY_REFACTOR",
  TESTING: "INITIATIVE_CATEGORY_TESTING",
  SECURITY: "INITIATIVE_CATEGORY_SECURITY",
  DOCUMENTATION: "INITIATIVE_CATEGORY_DOCUMENTATION",
  DESIGN: "INITIATIVE_CATEGORY_DESIGN",
  RESEARCH: "INITIATIVE_CATEGORY_RESEARCH",
  REVIEW: "INITIATIVE_CATEGORY_REVIEW",
  OTHER: "INITIATIVE_CATEGORY_OTHER",
} as const;

export const INITIATIVE_CATEGORY_LABELS: Record<string, string> = {
  [InitiativeCategory.FEATURE]: "Feature",
  [InitiativeCategory.BUGFIX]: "Bugfix",
  [InitiativeCategory.REFACTOR]: "Refactor",
  [InitiativeCategory.TESTING]: "Testing",
  [InitiativeCategory.SECURITY]: "Security",
  [InitiativeCategory.DOCUMENTATION]: "Documentation",
  [InitiativeCategory.DESIGN]: "Design",
  [InitiativeCategory.RESEARCH]: "Research",
  [InitiativeCategory.REVIEW]: "Review",
  [InitiativeCategory.OTHER]: "Other",
};

export const StakeTargetType = {
  INITIATIVE: "STAKE_TARGET_INITIATIVE",
  PROJECT: "STAKE_TARGET_PROJECT",
  MEMBER: "STAKE_TARGET_MEMBER",
  TAG: "STAKE_TARGET_TAG",
  BLOG_CONTENT: "STAKE_TARGET_BLOG_CONTENT",
  FORUM_CONTENT: "STAKE_TARGET_FORUM_CONTENT",
  COLLECTION_CONTENT: "STAKE_TARGET_COLLECTION_CONTENT",
  BLOG_AUTHOR_BOND: "STAKE_TARGET_BLOG_AUTHOR_BOND",
  FORUM_AUTHOR_BOND: "STAKE_TARGET_FORUM_AUTHOR_BOND",
  COLLECTION_AUTHOR_BOND: "STAKE_TARGET_COLLECTION_AUTHOR_BOND",
  // Blog replies have their own id sequence, so their bonds live in a
  // separate target namespace from blog post bonds.
  BLOG_REPLY_AUTHOR_BOND: "STAKE_TARGET_BLOG_REPLY_AUTHOR_BOND",
  // Community conviction on blog replies (own id sequence, like the bond).
  BLOG_REPLY_CONTENT: "STAKE_TARGET_BLOG_REPLY_CONTENT",
} as const;

export const STAKE_TARGET_LABELS: Record<string, string> = {
  [StakeTargetType.INITIATIVE]: "Initiative",
  [StakeTargetType.PROJECT]: "Project",
  [StakeTargetType.MEMBER]: "Member",
  [StakeTargetType.TAG]: "Tag",
  [StakeTargetType.BLOG_CONTENT]: "Dream",
  [StakeTargetType.FORUM_CONTENT]: "Spark",
  [StakeTargetType.COLLECTION_CONTENT]: "Collection",
  [StakeTargetType.BLOG_AUTHOR_BOND]: "Dream Author Bond",
  [StakeTargetType.FORUM_AUTHOR_BOND]: "Spark Author Bond",
  [StakeTargetType.COLLECTION_AUTHOR_BOND]: "Collection Author Bond",
  [StakeTargetType.BLOG_REPLY_AUTHOR_BOND]: "Dream Reply Author Bond",
  [StakeTargetType.BLOG_REPLY_CONTENT]: "Dream reply",
};

export const TransferPurpose = {
  TIP: "TRANSFER_PURPOSE_TIP",
  GIFT: "TRANSFER_PURPOSE_GIFT",
} as const;

/**
 * x/rep moderation-appeal terms. Compile-time constants on the chain
 * (x/rep/types/accountability_defaults.go), not params, so no query reports
 * them. Every moderation appeal uses them, including x/collect hide appeals
 * since chain commit 0a25eaf (collect's own appeal_fee and
 * appeal_deadline_blocks params were removed).
 */
export const REP_APPEAL_BOND_USPARK = "10000000"; // DefaultAppealBondAmount, 10 SPARK
export const REP_APPEAL_DEADLINE_SECONDS = 1_209_600; // DefaultAppealDeadline, 14 days

export const InvitationStatus = {
  PENDING: "INVITATION_STATUS_PENDING",
  ACCEPTED: "INVITATION_STATUS_ACCEPTED",
  EXPIRED: "INVITATION_STATUS_EXPIRED",
} as const;

export const INVITATION_STATUS_LABELS: Record<string, string> = {
  [InvitationStatus.PENDING]: "Pending",
  [InvitationStatus.ACCEPTED]: "Accepted",
  [InvitationStatus.EXPIRED]: "Expired",
};

export const ReviewProcess = {
  CONVICTION_ONLY: "REVIEW_PROCESS_CONVICTION_ONLY",
  CREATOR_APPROVAL: "REVIEW_PROCESS_CREATOR_APPROVAL",
  PEER_REVIEW: "REVIEW_PROCESS_PEER_REVIEW",
  COMMITTEE_REVIEW: "REVIEW_PROCESS_COMMITTEE_REVIEW",
} as const;

// Descriptive rather than a restatement of the enum name: the process a project
// declares here only matters alongside min_verifier_count, which is what
// actually gates completion.
export const REVIEW_PROCESS_LABELS: Record<string, string> = {
  [ReviewProcess.CONVICTION_ONLY]: "Conviction only",
  [ReviewProcess.CREATOR_APPROVAL]: "Creator approval",
  [ReviewProcess.PEER_REVIEW]: "Peer review",
  [ReviewProcess.COMMITTEE_REVIEW]: "Committee review",
};

export const ChallengeStatus = {
  ACTIVE: "CHALLENGE_STATUS_ACTIVE",
  IN_JURY_REVIEW: "CHALLENGE_STATUS_IN_JURY_REVIEW",
  UPHELD: "CHALLENGE_STATUS_UPHELD",
  REJECTED: "CHALLENGE_STATUS_REJECTED",
  // Terminates a challenge without a verdict when the initiative is discarded
  // out from under it (the parent project was cancelled). The challenger's
  // stake is refunded in full: the dispute was never adjudicated.
  VOIDED: "CHALLENGE_STATUS_VOIDED",
} as const;

export const CHALLENGE_STATUS_LABELS: Record<string, string> = {
  [ChallengeStatus.ACTIVE]: "Awaiting the assignee's answer",
  [ChallengeStatus.IN_JURY_REVIEW]: "With the jury",
  [ChallengeStatus.UPHELD]: "Upheld",
  [ChallengeStatus.REJECTED]: "Rejected",
  [ChallengeStatus.VOIDED]: "Voided",
};

export interface GetChallengeResponse {
  challenge: Challenge;
}

export interface ListChallengeResponse {
  challenge: Challenge[];
  pagination: Pagination;
}

/**
 * Singular by design of the chain's proto, not by accident of the data: the
 * query walks the whole challenge store and returns the FIRST match for the
 * initiative, so it finds the oldest challenge and cannot report the rest.
 * Both fields are absent when the initiative has never been challenged.
 */
export interface ChallengesByInitiativeResponse {
  challenge_id?: string;
  /** The numeric ChallengeStatus enum value, not its string form. */
  status?: string;
}

// API response types

export interface Pagination {
  next_key: string | null;
  total: string;
}

export interface GetMemberResponse {
  member: RepMember;
}

export interface ListMemberResponse {
  member: RepMember[];
  pagination: Pagination;
}

export interface MembersByTrustLevelResponse {
  members: RepMember[];
  pagination: Pagination;
}

export interface GetProjectResponse {
  project: RepProject;
}

export interface ListProjectResponse {
  project: RepProject[];
  pagination: Pagination;
}

export interface GetInitiativeResponse {
  initiative: Initiative;
}

export interface ListInitiativeResponse {
  initiative: Initiative[];
  pagination: Pagination;
}

export interface InitiativesByProjectResponse {
  initiatives: Initiative[];
  pagination: Pagination;
}

// Both endpoints below returned singular scalar fields (initiative_id/title/…)
// before the repeated-response fix; on older nodes `initiatives` is absent.
export interface AvailableInitiativesResponse {
  initiatives?: Initiative[];
  pagination?: Pagination;
}

export interface InitiativesByAssigneeResponse {
  initiatives?: Initiative[];
  pagination?: Pagination;
}

export interface ProjectsByCouncilResponse {
  projects?: RepProject[];
  pagination?: Pagination;
}

// Authorship lookups added in sparkdreamjs 0.0.35. Nodes that predate them 404,
// so both fields are optional and callers fall back to the unfiltered list.
export interface InitiativesByCreatorResponse {
  initiatives?: Initiative[];
  pagination?: Pagination;
}

export interface ProjectsByCreatorResponse {
  projects?: RepProject[];
  pagination?: Pagination;
}

/** projects_by_admin: projects a member is an admin of, or with
 * invited=true is invited to (chain v1.1.3). */
export interface ProjectsByAdminResponse {
  projects?: RepProject[];
  pagination?: Pagination;
}

/** initiatives_offered_to: OPEN initiatives with a live offer to a member. */
export interface InitiativesOfferedToResponse {
  initiatives?: Initiative[];
  pagination?: Pagination;
}

/** Reputation the conviction stakes on one content item earned its author,
 * per tag, this season (chain v1.1.3 x/rep content_rep). */
export interface ContentRepRecord {
  target_type?: string;
  target_id?: string;
  author?: string;
  season?: string;
  amounts?: { tag: string; amount: string }[];
  /** A content challenge was upheld: the item earns nothing from then on. */
  barred?: boolean;
}

export interface ContentRepResponse {
  record: ContentRepRecord;
  /** LegacyDec string: the sum of record.amounts. */
  total: string;
}

export interface GetStakeResponse {
  stake: RepStake;
}

export interface ListStakeResponse {
  stake: RepStake[];
  pagination: Pagination;
}

export interface StakesByStakerResponse {
  stakes: RepStake[];
  pagination: Pagination;
}

export interface StakesByTargetResponse {
  stakes: RepStake[];
  pagination: Pagination;
}

export interface PendingStakeRewardsResponse {
  pending_rewards: string;
}

// Author bond on a content item (zero bond_amount means no bond exists —
// the chain returns a zero response instead of a 404).
export interface AuthorBondResponse {
  bond_amount: string;
  author: string;
  stake_id: string;
}

export interface AuthorBondsByTypeResponse {
  bonds: RepStake[];
  pagination: Pagination;
}

export const ContentChallengeStatus = {
  ACTIVE: "CONTENT_CHALLENGE_STATUS_ACTIVE",
  IN_JURY_REVIEW: "CONTENT_CHALLENGE_STATUS_IN_JURY_REVIEW",
  UPHELD: "CONTENT_CHALLENGE_STATUS_UPHELD",
  REJECTED: "CONTENT_CHALLENGE_STATUS_REJECTED",
} as const;

export const CONTENT_CHALLENGE_STATUS_LABELS: Record<string, string> = {
  [ContentChallengeStatus.ACTIVE]: "Awaiting author response",
  [ContentChallengeStatus.IN_JURY_REVIEW]: "In jury review",
  [ContentChallengeStatus.UPHELD]: "Upheld",
  [ContentChallengeStatus.REJECTED]: "Rejected",
};

export interface ContentChallenge {
  id: string;
  target_type: string;
  target_id: string;
  challenger: string;
  reason: string;
  evidence: string[];
  staked_dream: string;
  author: string;
  status: string;
  created_at: string; // block height
  resolved_at: string; // block height, "0" if unresolved
  response_deadline: string; // block height
  jury_review_id: string;
  author_response: string;
  author_evidence: string[];
  bond_amount: string;
}

export interface ContentChallengesByTargetResponse {
  content_challenge: ContentChallenge;
}

export interface GetInvitationResponse {
  invitation: Invitation;
}

export interface ListInvitationResponse {
  invitation: Invitation[];
  pagination: Pagination;
}

// Same shape as ListInvitationResponse: the chain query returns a
// `repeated Invitation invitation` field, singular name included.
export interface InvitationsByInviterResponse {
  invitation: Invitation[];
  pagination: Pagination;
}

export interface ContentConvictionResponse {
  total_conviction: string; // LegacyDec
  staker_count: string;
  total_staked: string; // micro-DREAM
}

export interface StakePoolResponse {
  pool: { total_staked: string };
}

export interface RepParamsResponse {
  params: Record<string, unknown>;
}

// Effective minimum stake an inviter must lock for their next invitation.
// All "stake" amounts are micro-DREAM strings; cost_multiplier is a LegacyDec
// serialized as a string (e.g. "1.100000000000000000").
export interface RequiredInvitationStakeResponse {
  required_stake: string;
  base_stake: string;
  cost_multiplier: string;
  credits_used: number;
  credits_remaining: number;
  trust_level: string;
}

export interface GetTagResponse {
  tag: Tag;
}

export interface ListTagResponse {
  tag: Tag[];
  pagination: Pagination;
}

export interface TagExistsResponse {
  exists: boolean;
  expiration_time: string;
}

export interface GetTagBudgetResponse {
  tag_budget: TagBudget;
}

export interface ListTagBudgetResponse {
  tag_budget: TagBudget[];
  pagination: Pagination;
}

export interface TagBudgetAwardsResponse {
  post_id: string;
  recipient: string;
  amount: string;
  pagination: Pagination;
}

// Bonded roles — generic accountability primitive in x/rep that the forum
// (sentinel), collect (curator), and federation (verifier) modules build on.

// Numeric values match the on-chain RoleType enum and are accepted by the
// REST URL templates (e.g. /sparkdream/rep/v1/bonded_role/{role_type}/{address}).
export const RoleType = {
  UNSPECIFIED: 0,
  // Renamed from ROLE_TYPE_FORUM_SENTINEL (chain commit 4ad8e38): one
  // moderation corps — one bond, one accountability record — spans forum
  // posts/threads AND collect collections/items. x/forum remains the role's
  // config steward; the shared accountability record (RoleActivity) lives in
  // x/rep. Same enum value, so URLs and stored records are unchanged.
  CONTENT_SENTINEL: 1,
  COLLECT_CURATOR: 2,
  FEDERATION_VERIFIER: 3,
  // Reviews submitted initiative work against its acceptance criteria (chain
  // commit 70dce72). Owned by x/rep rather than folded into CONTENT_SENTINEL
  // because the competence, the liability (a wrong approval mints DREAM), the
  // bond sizing and the accuracy denominators all differ.
  INITIATIVE_REVIEWER: 4,
} as const;

export type RoleTypeValue = typeof RoleType[keyof typeof RoleType];

export const ROLE_TYPE_LABELS: Record<number, string> = {
  [RoleType.CONTENT_SENTINEL]: "Sentinel",
  [RoleType.COLLECT_CURATOR]: "Curator",
  [RoleType.FEDERATION_VERIFIER]: "Verifier",
  [RoleType.INITIATIVE_REVIEWER]: "Reviewer",
};

export const BondedRoleStatus = {
  NORMAL: "BONDED_ROLE_STATUS_NORMAL",
  RECOVERY: "BONDED_ROLE_STATUS_RECOVERY",
  DEMOTED: "BONDED_ROLE_STATUS_DEMOTED",
  // Added in commit 6d7e7ce: MsgUnbondRole now queues a withdrawal that stays
  // slashable through unbond_cooldown; bond_status flips to UNBONDING and the
  // owning module refuses authority until the EndBlocker matures it.
  UNBONDING: "BONDED_ROLE_STATUS_UNBONDING",
} as const;

export const BONDED_ROLE_STATUS_LABELS: Record<string, string> = {
  [BondedRoleStatus.NORMAL]: "Normal",
  [BondedRoleStatus.RECOVERY]: "Recovery",
  [BondedRoleStatus.DEMOTED]: "Demoted",
  [BondedRoleStatus.UNBONDING]: "Unbonding",
};

export interface BondedRole {
  address: string;
  role_type: string;
  bond_status: string;
  current_bond: string;
  total_committed_bond: string;
  registered_at: string;
  last_active_epoch: string;
  consecutive_inactive_epochs: string;
  demotion_cooldown_until: string;
  cumulative_rewards: string;
  last_reward_epoch: string;
  // DREAM queued for withdrawal via MsgUnbondRole and not yet matured; counts
  // toward current_bond, so slashes consume both (commit 6d7e7ce).
  pending_unbond_amount: string;
  // Unix timestamp at which the in-flight unbond matures and pending DREAM is
  // released; 0 when no unbond is in flight.
  unbond_completion_time: string;
}

export interface BondedRoleConfig {
  role_type: string;
  min_bond: string;
  min_rep_tier: string;
  min_trust_level: string;
  min_age_blocks: string;
  demotion_cooldown: string;
  demotion_threshold: string;
  // Seconds the bond stays locked + slashable after MsgUnbondRole; 0 =
  // immediate (legacy). Sourced from the owning module's operational params.
  unbond_cooldown: string;
  /**
   * Verdict-streak policy, applied by x/rep in RecordRoleOutcome and made
   * per-role config in chain commit 9033c4e. The federation verifier's
   * accountability moved onto this shared record and its streak rules differ
   * from the moderation roles': a sentinel's overturn is one contested
   * judgement call, a verifier's means they attested to a wrong hash.
   *
   * Consecutive upheld verdicts needed to clear an overturn streak. 0 or 1 is
   * the moderation-role behaviour, reset on the first upheld verdict.
   */
  upheld_to_reset_overturns?: string;
  /** Lockout in seconds on an overturned verdict; 0 falls back to 24h. */
  overturn_base_cooldown?: string;
  /** Doubles the lockout per consecutive overturn, capped at 7 days. */
  overturn_cooldown_escalates?: boolean;
  /** Most micro-DREAM one holder may keep bonded in this role (chain v1.1.2).
   * Empty or "0" = no cap. */
  max_bond?: string;
  /** Consecutive epochs without a role action (while others act) before the
   * uncommitted bond is queued for unbonding. "0" = never. */
  inactivity_unbond_epochs?: string;
}

export interface BondedRoleResponse {
  bonded_role: BondedRole;
}

export interface BondedRolesByTypeResponse {
  bonded_roles: BondedRole[];
  pagination: Pagination;
}

export interface BondedRoleConfigResponse {
  bonded_role_config: BondedRoleConfig;
}

// RoleActivity is the shared accountability record behind every bonded role,
// keyed by (role_type, address) and owned by x/rep. Sentinels had it projected
// through x/forum; reviewers and curators had no read surface at all, which
// matters because the record gates pay and drives demotion (chain commit
// 32f2cee).

/** One reward-epoch slot in the rolling accuracy ring. */
export interface RoleAccuracyBucket {
  epoch: string;
  upheld: string;
  overturned: string;
}

export interface RoleActivity {
  role_type: string;
  address: string;
  consecutive_upheld: string;
  consecutive_overturns: string;
  /**
   * Unix timestamp until which the holder may not take new moderation actions
   * on any surface, after a lost appeal.
   */
  overturn_cooldown_until: string;
  consecutive_inactive_epochs?: string;
  /** Jury verdicts (either way) resolved this reward epoch. */
  epoch_appeals_resolved: string;
  accuracy_window?: RoleAccuracyBucket[];
  /** Per-action-kind counters, keyed by the rep-owned kind constants. */
  epoch_actions?: Record<string, string>;
  total_actions?: Record<string, string>;
  upheld_actions?: Record<string, string>;
  overturned_actions?: Record<string, string>;
  /**
   * Reward epoch this role was most recently slashed in, stamped by SlashBond
   * for every role type. Reward distributions may use it as a "no pay in an
   * epoch you were slashed in" gate; only the federation verifier does today.
   * 0 means never slashed under the current accounting.
   */
  last_slash_epoch?: string;
}

export interface RoleActivityResponse {
  role_activity: RoleActivity;
}

/**
 * One bonded-role SPARK reward pool. The pools are derived sub-addresses with
 * no other read surface, so without this query the automatic community-pool
 * funding is invisible.
 */
export interface RoleRewardPoolStatus {
  /** e.g. "content_sentinel", "initiative_reviewer", "collect_curator". */
  role: string;
  address: string;
  balance: string;
  /** Configured ceiling; excess is burned each epoch. */
  cap: string;
  /** max(0, cap - balance): this pool's share of the daily draw. */
  headroom: string;
}

export interface RoleRewardPoolsResponse {
  pools?: RoleRewardPoolStatus[];
  /** SPARK already drawn from the community pool on the current UTC day. */
  funded_today: string;
  /**
   * Today's computed allowance in uspark, from
   * annual_provisions * community_tax * inflation_share / 365. Zero means
   * automatic funding is off or nothing is being minted yet.
   */
  daily_funding_cap: string;
  /** The role_reward_inflation_share param the allowance derives from. */
  inflation_share: string;
}

// Jury summons. Jurors are drawn by lot and must accept to convert the seat
// into a commitment; declining is free and immediate, while ignoring the
// summons costs the seat and counts against the participation rate.

export const Verdict = {
  PENDING: "VERDICT_PENDING",
  UPHOLD_CHALLENGE: "VERDICT_UPHOLD_CHALLENGE",
  REJECT_CHALLENGE: "VERDICT_REJECT_CHALLENGE",
  INCONCLUSIVE: "VERDICT_INCONCLUSIVE",
} as const;

export const VERDICT_LABELS: Record<string, string> = {
  [Verdict.PENDING]: "Pending",
  [Verdict.UPHOLD_CHALLENGE]: "Challenge upheld",
  [Verdict.REJECT_CHALLENGE]: "Challenge rejected",
  [Verdict.INCONCLUSIVE]: "Inconclusive",
};

export interface JurorVote {
  juror: string;
  criteria_votes?: CriteriaVote[];
  verdict: string;
  confidence: string;
  reasoning: string;
  submitted_at: string;
}

export interface ExpertTestimony {
  expert: string;
  opinion: string;
  reasoning: string;
  submitted_at: string;
}

/** Compiled chain constant (x/rep MaxExpertWitnessesPerReview), not a param. */
export const MAX_EXPERT_WITNESSES_PER_REVIEW = 2;

/** Compiled x/rep bounds on expert testimony (bytes, whitespace-trimmed), chain v1.0.57. */
export const MIN_EXPERT_OPINION_LENGTH = 64;
export const MAX_EXPERT_OPINION_LENGTH = 4096;
export const MAX_EXPERT_REASONING_LENGTH = 4096;

export interface JuryReview {
  id: string;
  challenge_id: string;
  initiative_id: string;
  jurors: string[];
  required_votes: number;
  /** Experts a seated juror called with MsgInviteExpertWitness. */
  expert_witnesses?: string[];
  testimonies?: ExpertTestimony[];
  /**
   * Parallel to expert_witnesses (chain v1.0.57): the juror seat that issued
   * each invitation, and the second juror that endorsed it ("" while
   * pending). Only an endorsed expert may testify or be paid.
   */
  expert_inviters?: string[];
  expert_endorsers?: string[];
  /** The EXPERT_TESTIMONY interim each invitation opened, parallel to expert_witnesses. */
  expert_interim_ids?: string[];
  /** Parties and released jurors no draw may seat. */
  excluded_jurors?: string[];
  /** Seats waiting for the next block's beacon-seeded draw. */
  pending_seats?: number;
  review_deliverable: string;
  challenger_claim: string;
  assignee_response: string;
  votes?: JurorVote[];
  deadline: string;
  verdict: string;
  reasoning: string;
  /** Non-zero when this review settles a content challenge, not an initiative. */
  content_challenge_id: string;
  /**
   * Height by which a seated juror must accept, after which unanswered seats
   * are vacated and redrawn. Scaled to the review period via
   * jury_acceptance_window_ratio rather than a fixed two hours.
   */
  acceptance_deadline: string;
  /** Jurors who have accepted the summons. */
  accepted?: string[];
  redraw_count: number;
}

export interface JuryReviewsByJurorResponse {
  jury_review?: JuryReview[];
  pagination?: Pagination;
}
