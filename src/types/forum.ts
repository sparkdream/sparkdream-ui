// Forum module types matching Cosmos SDK proto JSON responses.
// Field names use snake_case to match the LCD REST API response format.

export interface ForumPost {
  post_id: string;
  category_id: string;
  root_id: string;
  parent_id: string;
  author: string;
  content: string;
  created_at: string;
  expiration_time: string;
  status: string;
  hidden_by: string;
  hidden_at: string;
  pinned: boolean;
  pinned_by: string;
  pinned_at: string;
  pin_priority: string;
  locked: boolean;
  locked_by: string;
  locked_at: string;
  lock_reason: string;
  upvote_count: string;
  downvote_count: string;
  depth: string;
  edited: boolean;
  edited_at: string;
  tags: string[];
  content_type: string;
  initiative_id: string;
  conviction_sustained: boolean;
  // Member who called MsgMakePostPermanent on this post; empty if still
  // ephemeral or made permanent via author admission (chain v1.0.12).
  promoted_by: string;
  promoted_at: string;
  // Media labels (docs/content-scanning.md §3.3), chain-computed. When
  // media_flags != 0, content is "" here and comes from post_content.
  /** OR of MediaFlag bits (uint32, a JSON number). */
  media_flags?: number;
  media_rules_version?: number;
  /** sha256 of content as stored; bytes, base64 in LCD JSON. */
  body_hash?: string;
  /** What a thread is about, as content references such as
   * "rep/initiative/5" (thread roots only, at most 3; chain v1.1.3). */
  subjects?: string[];
  /** Block time of the last MsgSetThreadSubjects; "0" or absent when the
   * subjects are those the thread was created with. */
  subjects_updated_at?: string;
}

export interface ThreadMetadata {
  thread_id: string;
  accepted_reply_id: string;
  accepted_by: string;
  accepted_at: string;
  // Pending sentinel accepted-reply proposal (chain commit c8be748,
  // sparkdreamjs 0.0.25). A sentinel calling MsgMarkAcceptedReply on someone
  // else's thread records a proposal here instead of accepting directly; the
  // thread author confirms (MsgConfirmProposedReply), rejects
  // (MsgRejectProposedReply), or it auto-confirms after accept_proposal_timeout.
  // 0 / empty when no proposal is pending.
  proposed_reply_id: string;
  proposed_by: string;
  proposed_at: string;
  // Set once the EndBlocker has granted the one-time inactivity extension to a
  // pending proposal; the next timeout auto-confirms regardless. Cleared when
  // the proposal resolves.
  proposal_extended: boolean;
  // Exact ProposalAutoConfirmQueue key (unix seconds) the pending proposal is
  // enqueued under. 0 = no pending proposal.
  proposal_fire_at: string;
  pinned_reply_ids: string[];
  pinned_records: PinnedReplyRecord[];
  // When true, the thread author has closed the thread to sentinel
  // accepted-reply proposals (chain commit b991fc9, sparkdreamjs 0.0.26): a
  // sentinel's MsgMarkAcceptedReply on this thread is rejected with
  // ErrThreadProposalsLocked. Toggled by the author via MsgSetThreadProposalsLock.
  proposals_locked: boolean;
}

export interface PinnedReplyRecord {
  post_id: string;
  pinned_by: string;
  pinned_at: string;
  is_sentinel_pin: boolean;
  disputed: boolean;
  initiative_id: string;
  // Sentinel slash bond reserved at pin time; released on an upheld dispute,
  // slashed on an overturned one. Empty for governance pins (no bond).
  committed_amount: string;
}

export interface ThreadFollow {
  follower: string;
  thread_id: string;
  followed_at: string;
}

export interface ThreadFollowCount {
  thread_id: string;
  follower_count: string;
}

export interface Bounty {
  id: string;
  creator: string;
  thread_id: string;
  amount: string;
  created_at: string;
  expires_at: string;
  status: string;
  moderation_suspended_at: string;
  time_remaining_at_suspension: string;
  awards: BountyAward[];
}

export interface BountyAward {
  post_id: string;
  recipient: string;
  amount: string;
  reason: string;
  awarded_at: string;
  rank: number;
}

export interface PostFlag {
  post_id: string;
  total_weight: string;
  first_flag_at: string;
  last_flag_at: string;
  in_review_queue: boolean;
  flaggers: string[];
  reason_counts: Record<string, string>;
}

export interface HideRecord {
  post_id: string;
  sentinel: string;
  hidden_at: string;
  sentinel_bond_snapshot: string;
  sentinel_backing_snapshot: string;
  committed_amount: string;
  reason_code: string;
  reason_text: string;
  author_bond_amount: string;
  // Set true when an appeal is filed against this hide, so an unappealed hide
  // that expires can be counted once into unchallenged_hides.
  appealed: boolean;
}

export interface ListHideRecordsResponse {
  hide_record: HideRecord[];
  pagination?: {
    next_key: string | null;
    total: string;
  };
}

export interface ThreadLockRecord {
  root_id: string;
  sentinel: string;
  locked_at: string;
  sentinel_bond_snapshot: string;
  sentinel_backing_snapshot: string;
  lock_reason: string;
  appeal_pending: boolean;
  initiative_id: string;
  // Sentinel slash bond reserved at lock time; released/slashed on appeal.
  committed_amount: string;
}

export interface ThreadMoveRecord {
  root_id: string;
  sentinel: string;
  original_category_id: string;
  new_category_id: string;
  moved_at: string;
  sentinel_bond_snapshot: string;
  sentinel_backing_snapshot: string;
  move_reason: string;
  appeal_pending: boolean;
  initiative_id: string;
  // Sentinel slash bond reserved at move time; released/slashed on appeal.
  committed_amount: string;
}

// Forum-specific sentinel counters. Bond, bond status, registration, and
// reward stamps now live on the generic BondedRole record in x/rep — see
// types/rep.ts.
export interface SentinelActivity {
  address: string;
  total_hides: string;
  upheld_hides: string;
  overturned_hides: string;
  unchallenged_hides: string;
  epoch_hides: string;
  epoch_appeals_resolved: string;
  overturn_cooldown_until: string;
  consecutive_overturns: string;
  pending_hide_count: string;
  consecutive_upheld: string;
  epoch_appeals_filed: string;
  total_locks: string;
  upheld_locks: string;
  overturned_locks: string;
  epoch_locks: string;
  total_moves: string;
  upheld_moves: string;
  overturned_moves: string;
  epoch_moves: string;
  total_pins: string;
  upheld_pins: string;
  overturned_pins: string;
  epoch_pins: string;
  // Curation-proposal tracking (chain commit c8be748, sparkdreamjs 0.0.25). A
  // sentinel may propose a reply as a thread's accepted answer; the author
  // confirms/rejects or it auto-confirms. epoch_curations counts confirmed
  // proposals in the current reward epoch (incremented on confirm, not propose,
  // so it can't be farmed by spamming unconfirmed proposals).
  total_proposals: string;
  confirmed_proposals: string;
  rejected_proposals: string;
  epoch_curations: string;
  // Rolling-window accuracy ring (chain commit 00552f4). Slot e % ringSize
  // holds reward-epoch e's resolved-appeal tally; x/rep computes reward accuracy
  // over the last sentinel_accuracy_window_epochs slots. The lifetime
  // upheld_*/overturned_* counters above are retained for display/audit only and
  // are no longer used for reward accuracy. Empty on pre-0.0.25 records.
  accuracy_window?: AccuracyEpochBucket[];
  // Cross-module x/collect hide counters (chain commit 4ad8e38, sparkdreamjs
  // 0.0.27). Collect moderation is performed by the same shared content
  // sentinel corps; collect outcomes also land in accuracy_window, streaks,
  // and the overturn cooldown. Kept separate from total/epoch_hides so
  // forum's max_hides_per_epoch budget isn't consumed by collect actions.
  // Projected from x/rep's shared RoleActivity record at query time.
  total_collect_hides?: string;
  upheld_collect_hides?: string;
  overturned_collect_hides?: string;
  epoch_collect_hides?: string;
}

// One reward-epoch's resolved-appeal tally for a sentinel, stored in the
// fixed-size accuracy_window ring on SentinelActivity. upheld/overturned sum
// the resolved hide/lock/move appeals for that epoch.
export interface AccuracyEpochBucket {
  epoch: string;
  upheld: string;
  overturned: string;
}

export interface MemberReport {
  member: string;
  reason: string;
  recommended_action: string;
  total_bond: string;
  created_at: string;
  status: string;
  defense: string;
  defense_submitted_at: string;
  reporters: string[];
  evidence_post_ids: string[];
  defense_post_ids: string[];
}

export interface MemberWarning {
  id: string;
  member: string;
  reason: string;
  issued_at: string;
  issued_by: string;
  warning_number: string;
  evidence_post_ids: string[];
}

export interface GovActionAppeal {
  id: string;
  appellant: string;
  action_type: string;
  action_target: string;
  original_reason: string;
  appeal_reason: string;
  appeal_bond: string;
  created_at: string;
  deadline: string;
  initiative_id: string;
  status: string;
  original_category_id: string;
}

export interface ForumStatus {
  forum_paused: boolean;
  moderation_paused: boolean;
  current_epoch: string;
}

export interface MemberStanding {
  warning_count: string;
  active_report: boolean;
  trust_tier: string;
}

// Enums

export const PostStatus = {
  ACTIVE: "POST_STATUS_ACTIVE",
  HIDDEN: "POST_STATUS_HIDDEN",
  DELETED: "POST_STATUS_DELETED",
  ARCHIVED: "POST_STATUS_ARCHIVED",
} as const;

// Numeric values matching the on-chain PostStatus enum — used in URL path params
// where the backend parses status as uint64.
export const PostStatusValue: Record<string, string> = {
  [PostStatus.ACTIVE]: "1",
  [PostStatus.HIDDEN]: "2",
  [PostStatus.DELETED]: "3",
  [PostStatus.ARCHIVED]: "4",
};

export const POST_STATUS_LABELS: Record<string, string> = {
  [PostStatus.ACTIVE]: "Active",
  [PostStatus.HIDDEN]: "Hidden",
  [PostStatus.DELETED]: "Deleted",
  [PostStatus.ARCHIVED]: "Archived",
};

export const BountyStatus = {
  ACTIVE: "BOUNTY_STATUS_ACTIVE",
  AWARDED: "BOUNTY_STATUS_AWARDED",
  EXPIRED: "BOUNTY_STATUS_EXPIRED",
  CANCELLED: "BOUNTY_STATUS_CANCELLED",
  MODERATION_PENDING: "BOUNTY_STATUS_MODERATION_PENDING",
} as const;

export const BOUNTY_STATUS_LABELS: Record<string, string> = {
  [BountyStatus.ACTIVE]: "Active",
  [BountyStatus.AWARDED]: "Awarded",
  [BountyStatus.EXPIRED]: "Expired",
  [BountyStatus.CANCELLED]: "Cancelled",
  [BountyStatus.MODERATION_PENDING]: "Moderation Pending",
};

export const GovActionType = {
  WARNING: "GOV_ACTION_TYPE_WARNING",
  DEMOTION: "GOV_ACTION_TYPE_DEMOTION",
  ZEROING: "GOV_ACTION_TYPE_ZEROING",
  TAG_REMOVAL: "GOV_ACTION_TYPE_TAG_REMOVAL",
  FORUM_PAUSE: "GOV_ACTION_TYPE_FORUM_PAUSE",
  THREAD_LOCK: "GOV_ACTION_TYPE_THREAD_LOCK",
  THREAD_MOVE: "GOV_ACTION_TYPE_THREAD_MOVE",
  REPLY_PIN: "GOV_ACTION_TYPE_REPLY_PIN",
  POST_HIDE: "GOV_ACTION_TYPE_POST_HIDE",
  REVIEW_REJECTION: "GOV_ACTION_TYPE_REVIEW_REJECTION",
  // Module-owned appeal types (chain commit 0a25eaf): filed only through the
  // owning module's MsgAppealHide; x/rep's MsgAppealGovAction rejects them.
  // action_target is that module's HideRecord id.
  COLLECT_HIDE: "GOV_ACTION_TYPE_COLLECT_HIDE",
  ARTIFACT_HIDE: "GOV_ACTION_TYPE_ARTIFACT_HIDE",
} as const;

export const GOV_ACTION_TYPE_LABELS: Record<string, string> = {
  [GovActionType.WARNING]: "Warning",
  [GovActionType.DEMOTION]: "Demotion",
  [GovActionType.ZEROING]: "Zeroing",
  [GovActionType.TAG_REMOVAL]: "Tag Removal",
  [GovActionType.FORUM_PAUSE]: "Swarm Pause",
  [GovActionType.THREAD_LOCK]: "Thread Lock",
  [GovActionType.THREAD_MOVE]: "Thread Move",
  [GovActionType.REPLY_PIN]: "Reply Pin",
  [GovActionType.POST_HIDE]: "Spark Hide",
  [GovActionType.REVIEW_REJECTION]: "Review rejection",
  [GovActionType.COLLECT_HIDE]: "Collection hide",
  [GovActionType.ARTIFACT_HIDE]: "Artifact hide",
};

export const GovAppealStatus = {
  PENDING: "GOV_APPEAL_STATUS_PENDING",
  UPHELD: "GOV_APPEAL_STATUS_UPHELD",
  OVERTURNED: "GOV_APPEAL_STATUS_OVERTURNED",
  TIMEOUT: "GOV_APPEAL_STATUS_TIMEOUT",
} as const;

export const GOV_APPEAL_STATUS_LABELS: Record<string, string> = {
  [GovAppealStatus.PENDING]: "Pending",
  [GovAppealStatus.UPHELD]: "Upheld",
  [GovAppealStatus.OVERTURNED]: "Overturned",
  [GovAppealStatus.TIMEOUT]: "Timeout",
};

export const MemberReportStatus = {
  PENDING: "MEMBER_REPORT_STATUS_PENDING",
  ESCALATED: "MEMBER_REPORT_STATUS_ESCALATED",
  RESOLVED: "MEMBER_REPORT_STATUS_RESOLVED",
  META_APPEALED: "MEMBER_REPORT_STATUS_META_APPEALED",
} as const;

export const MEMBER_REPORT_STATUS_LABELS: Record<string, string> = {
  [MemberReportStatus.PENDING]: "Pending",
  [MemberReportStatus.ESCALATED]: "Escalated",
  [MemberReportStatus.RESOLVED]: "Resolved",
  [MemberReportStatus.META_APPEALED]: "Meta Appeal",
};

export const ContentType = {
  STANDARD: "CONTENT_TYPE_STANDARD",
  EPHEMERAL: "CONTENT_TYPE_EPHEMERAL",
} as const;

// API response types

export interface Pagination {
  next_key: string | null;
  total: string;
}

export interface GetPostResponse {
  post: ForumPost;
}

export interface ListPostResponse {
  post: ForumPost[];
  pagination: Pagination;
}

export interface PostsResponse {
  posts: ForumPost[];
  pagination: Pagination;
}

export interface ThreadResponse {
  posts: ForumPost[];
  pagination: Pagination;
}

export interface UserPostsResponse {
  posts: ForumPost[];
  pagination: Pagination;
}

export interface GetBountyResponse {
  bounty: Bounty;
}

export interface ListBountyResponse {
  bounty: Bounty[];
  pagination: Pagination;
}

// Flat summary, not a Bounty: the chain's QueryBountyByThreadResponse only
// carries {bounty_id, amount, status (numeric enum), expires_at}. With no
// bounty on the thread it returns zero values (amount ""). Fetch the full
// Bounty via getForumBounty(bounty_id) when one exists.
export interface BountyByThreadResponse {
  bounty_id: string;
  amount: string;
  status: string;
  expires_at: string;
}

export interface GetThreadMetadataResponse {
  thread_metadata: ThreadMetadata;
}

export interface ListThreadMetadataResponse {
  thread_metadata: ThreadMetadata[];
  pagination: Pagination;
}

export interface ThreadFollowersResponse {
  followers: string[];
  pagination: Pagination;
}

export interface UserFollowedThreadsResponse {
  thread_ids: string[];
  pagination: Pagination;
}

export interface IsFollowingThreadResponse {
  is_following: boolean;
}

export interface ThreadFollowCountResponse {
  thread_follow_count: ThreadFollowCount;
}

export interface GetPostFlagResponse {
  post_flag: PostFlag;
}

// ListPostFlag (/sparkdream/forum/v1/post_flag): every PostFlag record, paged.
// This is the source for the "Flagged" feed — the flag_review_queue endpoint
// below only reports a single post (chain stub), so we list all flags here and
// resolve each to its post client-side.
export interface AllPostFlagResponse {
  post_flag: PostFlag[];
  pagination: Pagination;
}

// NOTE: the chain's FlagReviewQueue query is currently a stub that returns just
// the first post in the review queue (post_id + total_weight), not a list of
// posts. Shape mirrors QueryFlagReviewQueueResponse; unused by the UI today.
export interface FlagReviewQueueResponse {
  post_id: string;
  total_weight: string;
  pagination: Pagination;
}

export interface ForumStatusResponse {
  forum_paused: boolean;
  moderation_paused: boolean;
  current_epoch: string;
}

// Forum module params. As of chain v1.0.11 fee/tax/deposit fields are bare
// math.Int strings in bond-denom micro-units; denom is resolved at runtime
// from x/identity (see commit efcf392).
export interface ForumParams {
  forum_paused: boolean;
  moderation_paused: boolean;
  bounties_enabled: boolean;
  reactions_enabled: boolean;
  appeals_paused: boolean;
  editing_enabled: boolean;
  spam_tax_amount: string;
  reaction_spam_tax_amount: string;
  flag_spam_tax_amount: string;
  downvote_deposit_amount: string;
  edit_fee_amount: string;
  bounty_cancellation_fee_percent: string;
  max_content_size: string;
  daily_post_limit: string;
  max_reply_depth: number;
  edit_grace_period: string;
  edit_max_window: string;
  max_follows_per_day: string;
  archive_threshold: string;
  unarchive_cooldown: string;
  archive_cooldown: string;
  hide_appeal_cooldown: string;
  lock_appeal_cooldown: string;
  move_appeal_cooldown: string;
  cost_per_byte_amount: string;
  cost_per_byte_exempt: boolean;
  ephemeral_ttl: string;
  conviction_renewal_threshold: string;
  conviction_renewal_period: string;
  // Sentinel bonded-role config (flattened from forum's source of truth into
  // x/rep BondedRoleConfig for ROLE_TYPE_CONTENT_SENTINEL).
  min_sentinel_bond: string;
  min_sentinel_rep_tier: string;
  // Trust-level enum name, e.g. "TRUST_LEVEL_ESTABLISHED". As of commit
  // d01f7b8 the sentinel gate prefers trust level over rep tier.
  min_sentinel_trust_level: string;
  min_sentinel_age_blocks: string;
  sentinel_demotion_cooldown: string;
  sentinel_demotion_threshold: string;
  sentinel_unhide_window: string;
  // Bond stays locked & slashable for this many seconds after MsgUnbondRole;
  // BondedRole status flips to UNBONDING during the cooldown (commit 6d7e7ce).
  sentinel_unbond_cooldown: string;
  // Min trust level to call MsgMakePostPermanent (default PROVISIONAL=1) and
  // its per-address daily cap (chain v1.0.12). Separate gate from pinning.
  make_permanent_min_trust_level: number;
  max_make_permanent_per_day: string;
  // Sentinel moderation rate caps + per-action slash (chain commit ca0508c).
  // Operations-Committee tunable. A stored "0" means unset → the chain falls
  // back to its compile-time default (shown in parens), so existing chains keep
  // today's behavior with no migration.
  max_hides_per_epoch: string; // 0 → default 50
  max_sentinel_locks_per_epoch: string; // 0 → default 5
  max_sentinel_moves_per_epoch: string; // 0 → default 10
  sentinel_slash_amount: string; // uDREAM math.Int; 0 → default 100 DREAM
  // Thread-lock eligibility floors (governance-only; derived from the base
  // sentinel bond so lock can never be weaker than the base bond). 0 → default.
  lock_bond_multiplier: string; // multiple of min_sentinel_bond; 0 → default 4
  lock_backing_amount: string; // uDREAM math.Int; 0 → default 20000 DREAM
  lock_min_rep_tier: string; // 0 → default 4
  // Sentinel accepted-reply curation config (chain commit c8be748,
  // sparkdreamjs 0.0.25). Operations-Committee tunable. Unlike the rate caps
  // above these are read directly (no "0 → compile-time default" fallback):
  // curation_dream_reward is a bare uDREAM math.Int string minted to the
  // proposing sentinel when their proposal is confirmed (<= 0 disables the
  // reward); accept_proposal_timeout is the seconds after which a pending
  // proposal auto-confirms if the author hasn't acted (must be positive).
  curation_dream_reward: string;
  accept_proposal_timeout: string;
  // Caps how many accepted-reply proposals a single sentinel may make on a
  // given thread, counting confirmed and rejected alike (chain commit b991fc9,
  // sparkdreamjs 0.0.26). Once a sentinel hits the cap on a thread it can never
  // propose there again, disarming the re-propose harassment loop. Per-sentinel,
  // not thread-global. 0 disables the cap. Defaults to 2.
  max_accept_proposals_per_sentinel_per_thread: number;
  // Media rules (chain commit 246bf2b, docs/content-scanning.md §9), same
  // semantics as the blog params of the same names. Optional: absent on
  // chains before content scanning, and proto3 JSON omits a zero trust level.
  media_min_trust_level?: number;
  /** Trust level (0-4) an active member needs to open a member poll (chain
   * v1.1.3). proto3 JSON omits 0. */
  poll_min_trust_level?: number;
  /** micro-DREAM math.Int; "0" disables the bond path. */
  media_author_bond_min?: string;
  /** bond-denom (uspark) math.Int, burned on every media write. */
  media_scan_fee?: string;
}

export interface ForumParamsResponse {
  params: ForumParams;
}

export interface PinnedPostsResponse {
  posts: ForumPost[];
  pagination: Pagination;
}

export interface LockedThreadsResponse {
  posts: ForumPost[];
  pagination: Pagination;
}

export interface TopPostsResponse {
  posts: ForumPost[];
  pagination: Pagination;
}

export interface ThreadLockStatusResponse {
  locked: boolean;
  lock_record: ThreadLockRecord | null;
}

export interface GetSentinelActivityResponse {
  sentinel_activity: SentinelActivity;
}

export interface MemberStandingResponse {
  warning_count: string;
  active_report: boolean;
  trust_tier: string;
}

// ── Member polls (chain v1.1.3, docs/x-forum-spec.md §18) ─────────────
// A non-binding, single-choice poll attached to a thread root and keyed by
// the root's post_id. The root's content is the question.

export const ForumPollStatus = {
  OPEN: "POLL_STATUS_OPEN",
  CLOSED: "POLL_STATUS_CLOSED",
  CANCELLED: "POLL_STATUS_CANCELLED",
} as const;

// PollStatus numbers, for the `status` query parameter of the polls list.
export const ForumPollStatusValue = {
  OPEN: "1",
  CLOSED: "2",
  CANCELLED: "3",
} as const;

export interface ForumPoll {
  post_id: string;
  creator: string;
  /** Returned as "" each while the root is hidden. */
  options: string[];
  /** Audience: active members at this trust level (0-4) or above. proto3
   * JSON omits 0 (every member). */
  min_trust_level?: number;
  secret_ballot?: boolean;
  opened_at: string;
  /** Unix seconds; fixed at opening. */
  deadline: string;
  status: string;
  tallies?: string[];
  total_votes?: string;
  closed_at?: string;
}

export interface ForumPollVote {
  post_id: string;
  voter: string;
  /** Index into the poll's options (omitted by the LCD when 0). */
  option?: string;
}

export interface ForumPollResponse {
  poll: ForumPoll;
}

export interface ForumPollsResponse {
  polls: ForumPoll[];
  pagination?: Pagination;
}

export interface ForumPollVotesResponse {
  votes: ForumPollVote[];
  pagination?: Pagination;
}

export interface ForumPollVoteResponse {
  vote: ForumPollVote;
}

// Compiled poll bounds on live networks (x/forum/types/polls.go).
export const FORUM_POLL_MIN_OPTIONS = 2;
export const FORUM_POLL_MAX_OPTIONS = 10;
export const FORUM_POLL_OPTION_MAX_BYTES = 100;
export const FORUM_POLL_MIN_DURATION_SECONDS = 3600;
export const FORUM_POLL_MAX_DURATION_SECONDS = 30 * 86400;

// ── Discussion subjects (chain v1.1.3, docs/x-forum-spec.md §19) ──────

export const MAX_THREAD_SUBJECTS = 3;
export const MAX_DISCUSSION_PINS = 5;

/** One thread in a subject's discussion list. */
export interface DiscussionThread {
  post_id: string;
  category_id?: string;
  author: string;
  created_at: string;
  /** When the author last re-pointed the thread ("0"/absent: never). */
  subjects_updated_at?: string;
  pinned?: boolean;
  /** The thread's author manages the subject. */
  by_manager?: boolean;
  has_poll?: boolean;
}

export interface DiscussionsResponse {
  /** Pins that count, oldest first; always complete. */
  pinned?: DiscussionThread[];
  /** One page of every live thread about the subject, pinned included. */
  threads?: DiscussionThread[];
  pagination?: Pagination;
}
