/**
 * Module parameter metadata shared by the governance parameter-change form
 * (which writes params) and the proposal diff view (which reads them back off
 * a submitted `MsgUpdateParams`). Keeping the field table in one place means a
 * newly-described param is labelled and formatted identically in both.
 */

// ── Module definitions ──────────────────────────────────────────────

export type FieldKind =
  | "string"
  | "number"
  | "bigint"
  | "boolean"
  | "duration"
  | "coins"
  | "coin"
  | "dec-bytes"
  // sdk.math.Int and math.LegacyDec are wire-strings; we keep them as the
  // "string" kind on the input side but tag the field so the encoder leaves
  // them untouched (no micro-denom conversion etc.). All three render the
  // same plain text input.
  | "int"
  | "dec"
  // Post-chain-v1.0.11 (commit efcf392) most fee/tax/deposit fields are bare
  // math.Int strings in bond-denom micro-units; the denom is resolved at
  // runtime from x/identity. "amount" renders as the chain's displayDenom
  // (SPARK), converts the user-entered decimal to micro-units, and emits a
  // bare string on the wire (no `{denom, amount}` wrapper).
  | "amount"
  // x/rep DREAM is a non-bank token tracked in micro-DREAM (1 DREAM =
  // 1,000,000 micro-DREAM). "dream" renders/accepts whole DREAM, converts the
  // user-entered decimal to micro-DREAM, and emits a bare math.Int string on
  // the wire — same shape as "int", just with the 1e6 display conversion and a
  // "(DREAM)" unit label. Use it for params consumed via LockDREAM / MintDREAM
  // / bonded-role DREAM amounts (NOT bond-denom uspark fields — those stay
  // "int"/"amount").
  | "dream"
  // `repeated string` params (allowlists, blocklists). Edited as one entry
  // per line; an emptied box sends an empty list, it does not carry the
  // current one forward.
  | "string-list"
  // `repeated uint64` params where order matters (level thresholds). Same
  // one-per-line box; entries stay in the order typed and are not deduped.
  | "int-list"
  // A proto enum. The LCD reports the value's name, the codec wants its
  // number: `options` maps one to the other and fills the dropdown.
  | "enum";

export interface FieldDef {
  /** Unique editedValues key. For nested fields use the dot path, e.g.
   * "apprenticeTier.maxBudget" — uniqueness, not codec round-trip, is the
   * only invariant (`apiKey` is what actually reads/writes the LCD JSON). */
  key: string;
  /** LCD snake_case path into the params object. Dots descend into nested
   * messages (e.g. `apprentice_tier.max_budget` reaches into the rep
   * module's TierConfig). Single-level keys like `proposal_fee` are flat. */
  apiKey: string;
  label: string;
  kind: FieldKind;
  /** For duration: display unit name */
  unit?: string;
  /** For duration: divisor to get display unit from seconds */
  unitDivisor?: number;
  hint?: string;
  /** Optional section heading; consecutive fields sharing a group render
   * under one heading, in source order. Used by rep (90+ fields) to keep
   * the form scannable. */
  group?: string;
  /** For enum: every selectable value. */
  options?: { value: number; name: string; label: string }[];
}

/**
 * Loader returns the protobuf `MsgUpdateParams` and `Params` codecs for a
 * sparkdream module. Used by the generic encoder to round-trip
 * `MsgUpdateParams { authority, params: Params.fromAmino(editedAminoJson) }`.
 */
export type GenericLoader = () => Promise<{
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  MsgUpdateParams: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Params: { fromAmino: (obj: any) => any };
}>;

export interface ModuleDef {
  label: string;
  paramPath: string;
  /** Response JSON key that contains the params object (usually "params") */
  responseKey: string;
  typeUrl: string;
  fields: FieldDef[];
  /**
   * Generic-encoder loader. When set, the form encodes via
   * `Params.fromAmino(currentAminoJson + edits)`; otherwise it falls back to
   * the explicit per-module switch in `encodeParamUpdate` below (used for
   * Cosmos-SDK modules whose cosmjs-types Params don't have fromAmino).
   */
  generic?: GenericLoader;
}

export const MODULES: Record<string, ModuleDef> = {
  // ── Cosmos SDK ────────────────────────────────────────────────────
  gov: {
    label: "Governance",
    paramPath: "/cosmos/gov/v1/params/voting",
    responseKey: "params",
    typeUrl: "/cosmos.gov.v1.MsgUpdateParams",
    fields: [
      { key: "quorum", apiKey: "quorum", label: "Quorum", kind: "string", hint: "Fraction of total staked that must vote (e.g. 0.334)" },
      { key: "threshold", apiKey: "threshold", label: "Threshold", kind: "string", hint: "Fraction of Yes votes to pass (e.g. 0.5)" },
      { key: "vetoThreshold", apiKey: "veto_threshold", label: "Veto Threshold", kind: "string", hint: "Fraction of NoWithVeto votes to veto (e.g. 0.334)" },
      { key: "votingPeriod", apiKey: "voting_period", label: "Voting Period", kind: "duration", unit: "hours", unitDivisor: 3600 },
      { key: "maxDepositPeriod", apiKey: "max_deposit_period", label: "Max Deposit Period", kind: "duration", unit: "hours", unitDivisor: 3600 },
      { key: "minDeposit", apiKey: "min_deposit", label: "Min Deposit", kind: "coins" },
      { key: "minInitialDepositRatio", apiKey: "min_initial_deposit_ratio", label: "Min Initial Deposit Ratio", kind: "string" },
      { key: "expeditedThreshold", apiKey: "expedited_threshold", label: "Expedited Threshold", kind: "string" },
      { key: "expeditedVotingPeriod", apiKey: "expedited_voting_period", label: "Expedited Voting Period", kind: "duration", unit: "hours", unitDivisor: 3600 },
      { key: "burnVoteQuorum", apiKey: "burn_vote_quorum", label: "Burn on Quorum Failure", kind: "boolean" },
      { key: "burnVoteVeto", apiKey: "burn_vote_veto", label: "Burn on Veto", kind: "boolean" },
      { key: "burnProposalDepositPrevote", apiKey: "burn_proposal_deposit_prevote", label: "Burn Deposit If Voting Never Starts", kind: "boolean" },
      { key: "expeditedMinDeposit", apiKey: "expedited_min_deposit", label: "Expedited Min Deposit", kind: "coins" },
      { key: "minDepositRatio", apiKey: "min_deposit_ratio", label: "Min Deposit Ratio", kind: "string", hint: "Smallest single deposit, as a fraction of the min deposit (e.g. 0.01)" },
      { key: "proposalCancelRatio", apiKey: "proposal_cancel_ratio", label: "Proposal Cancel Ratio", kind: "string", hint: "Fraction of the deposit taken when a proposal is cancelled (e.g. 0.5)" },
      { key: "proposalCancelDest", apiKey: "proposal_cancel_dest", label: "Proposal Cancel Destination", kind: "string", hint: "Address that receives the cancelled share. Empty burns it." },
    ],
  },
  staking: {
    label: "Staking",
    paramPath: "/cosmos/staking/v1beta1/params",
    responseKey: "params",
    typeUrl: "/cosmos.staking.v1beta1.MsgUpdateParams",
    fields: [
      { key: "unbondingTime", apiKey: "unbonding_time", label: "Unbonding Time", kind: "duration", unit: "days", unitDivisor: 86400 },
      { key: "maxValidators", apiKey: "max_validators", label: "Max Validators", kind: "number" },
      { key: "maxEntries", apiKey: "max_entries", label: "Max Entries", kind: "number" },
      { key: "historicalEntries", apiKey: "historical_entries", label: "Historical Entries", kind: "number" },
      { key: "bondDenom", apiKey: "bond_denom", label: "Bond Denom", kind: "string" },
      { key: "minCommissionRate", apiKey: "min_commission_rate", label: "Min Commission Rate", kind: "string", hint: "e.g. 0.05 = 5%" },
    ],
  },
  distribution: {
    label: "Distribution",
    paramPath: "/cosmos/distribution/v1beta1/params",
    responseKey: "params",
    typeUrl: "/cosmos.distribution.v1beta1.MsgUpdateParams",
    fields: [
      { key: "communityTax", apiKey: "community_tax", label: "Community Tax", kind: "string", hint: "e.g. 0.02 = 2%" },
      { key: "withdrawAddrEnabled", apiKey: "withdraw_addr_enabled", label: "Withdraw Address Enabled", kind: "boolean" },
    ],
  },
  slashing: {
    label: "Slashing",
    paramPath: "/cosmos/slashing/v1beta1/params",
    responseKey: "params",
    typeUrl: "/cosmos.slashing.v1beta1.MsgUpdateParams",
    fields: [
      { key: "signedBlocksWindow", apiKey: "signed_blocks_window", label: "Signed Blocks Window", kind: "bigint" },
      { key: "minSignedPerWindow", apiKey: "min_signed_per_window", label: "Min Signed Per Window", kind: "dec-bytes", hint: "e.g. 0.5 = 50%" },
      { key: "downtimeJailDuration", apiKey: "downtime_jail_duration", label: "Downtime Jail Duration", kind: "duration", unit: "minutes", unitDivisor: 60 },
      { key: "slashFractionDoubleSign", apiKey: "slash_fraction_double_sign", label: "Slash Fraction (Double Sign)", kind: "dec-bytes", hint: "e.g. 0.05 = 5%" },
      { key: "slashFractionDowntime", apiKey: "slash_fraction_downtime", label: "Slash Fraction (Downtime)", kind: "dec-bytes", hint: "e.g. 0.0001 = 0.01%" },
    ],
  },
  mint: {
    label: "Mint",
    paramPath: "/cosmos/mint/v1beta1/params",
    responseKey: "params",
    typeUrl: "/cosmos.mint.v1beta1.MsgUpdateParams",
    fields: [
      { key: "mintDenom", apiKey: "mint_denom", label: "Mint Denom", kind: "string" },
      { key: "inflationRateChange", apiKey: "inflation_rate_change", label: "Inflation Rate Change", kind: "string", hint: "Max yearly change in inflation (e.g. 0.13)" },
      { key: "inflationMax", apiKey: "inflation_max", label: "Inflation Max", kind: "string", hint: "Upper bound on yearly inflation (e.g. 0.20)" },
      { key: "inflationMin", apiKey: "inflation_min", label: "Inflation Min", kind: "string", hint: "Lower bound on yearly inflation (e.g. 0.07)" },
      { key: "goalBonded", apiKey: "goal_bonded", label: "Goal Bonded", kind: "string", hint: "Target bonded ratio (e.g. 0.67)" },
      { key: "blocksPerYear", apiKey: "blocks_per_year", label: "Blocks Per Year", kind: "bigint" },
    ],
  },

  // ── Sparkdream (generic encoder via Params.fromAmino) ─────────────
  commons: {
    label: "Commons",
    paramPath: "/sparkdream/commons/v1/params",
    responseKey: "params",
    typeUrl: "/sparkdream.commons.v1.MsgUpdateParams",
    generic: async () => {
      const { MsgUpdateParams } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/commons/v1/tx");
      const { Params } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/commons/v1/params");
      return { MsgUpdateParams, Params };
    },
    fields: [
      { key: "proposalFee", apiKey: "proposal_fee", label: "Proposal Fee", kind: "string", hint: "sdk.Coins string e.g. 5000000uspark" },
    ],
  },
  blog: {
    label: "Blog",
    paramPath: "/sparkdream/blog/v1/params",
    responseKey: "params",
    typeUrl: "/sparkdream.blog.v1.MsgUpdateParams",
    generic: async () => {
      const { MsgUpdateParams } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/blog/v1/tx");
      const { Params } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/blog/v1/params");
      return { MsgUpdateParams, Params };
    },
    fields: [
      { key: "maxTitleLength", apiKey: "max_title_length", label: "Max Title Length", kind: "bigint" },
      { key: "maxBodyLength", apiKey: "max_body_length", label: "Max Body Length", kind: "bigint" },
      { key: "maxReplyLength", apiKey: "max_reply_length", label: "Max Reply Length", kind: "bigint" },
      { key: "maxReplyDepth", apiKey: "max_reply_depth", label: "Max Reply Depth", kind: "number" },
      { key: "maxPostsPerDay", apiKey: "max_posts_per_day", label: "Max Posts Per Day", kind: "number" },
      { key: "maxRepliesPerDay", apiKey: "max_replies_per_day", label: "Max Replies Per Day", kind: "number" },
      { key: "maxReactionsPerDay", apiKey: "max_reactions_per_day", label: "Max Reactions Per Day", kind: "number" },
      { key: "costPerByte", apiKey: "cost_per_byte_amount", label: "Cost Per Byte", kind: "amount" },
      { key: "reactionFee", apiKey: "reaction_fee_amount", label: "Reaction Fee", kind: "amount" },
      { key: "costPerByteExempt", apiKey: "cost_per_byte_exempt", label: "Cost Per Byte Exempt", kind: "boolean" },
      { key: "reactionFeeExempt", apiKey: "reaction_fee_exempt", label: "Reaction Fee Exempt", kind: "boolean" },
      { key: "maxCostPerByte", apiKey: "max_cost_per_byte_amount", label: "Max Cost Per Byte", kind: "amount" },
      { key: "maxReactionFee", apiKey: "max_reaction_fee_amount", label: "Max Reaction Fee", kind: "amount" },
      { key: "ephemeralContentTtl", apiKey: "ephemeral_content_ttl", label: "Ephemeral Content TTL (blocks)", kind: "bigint" },
      { key: "minEphemeralContentTtl", apiKey: "min_ephemeral_content_ttl", label: "Min Ephemeral Content TTL (blocks)", kind: "bigint" },
      { key: "pinMinTrustLevel", apiKey: "pin_min_trust_level", label: "Pin Min Trust Level", kind: "number" },
      { key: "maxPinsPerDay", apiKey: "max_pins_per_day", label: "Max Pins Per Day", kind: "number" },
      { key: "convictionRenewalThreshold", apiKey: "conviction_renewal_threshold", label: "Conviction Renewal Threshold", kind: "dec" },
      { key: "convictionRenewalPeriod", apiKey: "conviction_renewal_period", label: "Conviction Renewal Period (blocks)", kind: "bigint" },
      { key: "maxTagsPerPost", apiKey: "max_tags_per_post", label: "Max Tags Per Post", kind: "number" },
      { key: "maxTagLength", apiKey: "max_tag_length", label: "Max Tag Length", kind: "number" },
      { key: "maxPromotionsPerBlock", apiKey: "max_promotions_per_block", label: "Max Promotions Per Block", kind: "number" },
      { key: "makePermanentMinTrustLevel", apiKey: "make_permanent_min_trust_level", label: "Make Permanent Min Trust Level", kind: "number" },
      { key: "maxMakePermanentPerDay", apiKey: "max_make_permanent_per_day", label: "Max Make Permanent Per Day", kind: "number" },
      // Media rules (chain docs/content-scanning.md §9): apply only to writes
      // the chain labels as media.
      { group: "Media", key: "mediaMinTrustLevel", apiKey: "media_min_trust_level", label: "Media Min Trust Level", kind: "number", hint: "Trust level (0-4) needed to post media without a bond" },
      { group: "Media", key: "mediaAuthorBondMin", apiKey: "media_author_bond_min", label: "Media Author Bond Min", kind: "dream", hint: "Author bond that lets a member below the trust level post media; 0 disables the bond path" },
      { group: "Media", key: "mediaScanFee", apiKey: "media_scan_fee", label: "Media Scan Fee", kind: "amount", hint: "Flat fee, burned, on every write labelled as media; 0 disables it" },
    ],
  },
  session: {
    label: "Session",
    paramPath: "/sparkdream/session/v1/params",
    responseKey: "params",
    typeUrl: "/sparkdream.session.v1.MsgUpdateParams",
    generic: async () => {
      const { MsgUpdateParams } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/session/v1/tx");
      const { Params } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/session/v1/params");
      return { MsgUpdateParams, Params };
    },
    fields: [
      { group: "Sessions", key: "maxSessionsPerGranter", apiKey: "max_sessions_per_granter", label: "Max Sessions Per Granter", kind: "bigint" },
      { group: "Sessions", key: "maxMsgTypesPerSession", apiKey: "max_msg_types_per_session", label: "Max Msg Types Per Session", kind: "bigint" },
      { group: "Sessions", key: "maxExpiration", apiKey: "max_expiration", label: "Max Expiration", kind: "duration", unit: "days", unitDivisor: 86400 },
      { group: "Sessions", key: "narrowSessionMaxExpiration", apiKey: "narrow_session_max_expiration", label: "Narrow Session Max Expiration", kind: "duration", unit: "days", unitDivisor: 86400, hint: "Cap for keys naming 1 or 2 service actions (checkpoint, federated content submit, outbound attest, content verify) and no self-revoke; must be at least Max Expiration" },
      { group: "Sessions", key: "maxSpendLimit", apiKey: "max_spend_limit_amount", label: "Max Spend Limit", kind: "amount" },
      { group: "Sessions", key: "maxExecCount", apiKey: "max_exec_count", label: "Max Exec Count", kind: "bigint" },
      { group: "Sessions", key: "maxGrantLifetimeSeconds", apiKey: "max_grant_lifetime_seconds", label: "Max Grant Lifetime (seconds)", kind: "bigint" },

      // Recurring pulls
      { group: "Recurring Pulls", key: "minRecurringPeriodSeconds", apiKey: "min_recurring_period_seconds", label: "Min Recurring Period (seconds)", kind: "bigint" },
      { group: "Recurring Pulls", key: "maxRecurringDurationSeconds", apiKey: "max_recurring_duration_seconds", label: "Max Recurring Duration (seconds)", kind: "bigint" },
      { group: "Recurring Pulls", key: "maxRecurringPullsPerGranter", apiKey: "max_recurring_pulls_per_granter", label: "Max Recurring Pulls Per Granter", kind: "number" },

      // Allowances
      { group: "Allowances", key: "minAllowancePeriodSeconds", apiKey: "min_allowance_period_seconds", label: "Min Allowance Period (seconds)", kind: "bigint" },
      { group: "Allowances", key: "maxAllowancesPerGranter", apiKey: "max_allowances_per_granter", label: "Max Allowances Per Granter", kind: "number" },
      { group: "Allowances", key: "maxAllowanceRecipientList", apiKey: "max_allowance_recipient_list", label: "Max Allowance Recipient List", kind: "number" },
      { group: "Allowances", key: "minPullAmount", apiKey: "min_pull_amount", label: "Min Pull Amount", kind: "string" },

      // Scheduled / one-shots
      { group: "Scheduled / One-shots", key: "minScheduleDelaySeconds", apiKey: "min_schedule_delay_seconds", label: "Min Schedule Delay (seconds)", kind: "bigint" },
      { group: "Scheduled / One-shots", key: "maxScheduleHorizonSeconds", apiKey: "max_schedule_horizon_seconds", label: "Max Schedule Horizon (seconds)", kind: "bigint" },
      { group: "Scheduled / One-shots", key: "fireToExpiryBufferSeconds", apiKey: "fire_to_expiry_buffer_seconds", label: "Fire-to-Expiry Buffer (seconds)", kind: "bigint" },
      { group: "Scheduled / One-shots", key: "maxPendingOneshotsPerGranter", apiKey: "max_pending_oneshots_per_granter", label: "Max Pending One-shots Per Granter", kind: "number" },
      { group: "Scheduled / One-shots", key: "maxPausedOneshotsPerGranter", apiKey: "max_paused_oneshots_per_granter", label: "Max Paused One-shots Per Granter", kind: "number" },
      { group: "Scheduled / One-shots", key: "pausedOneshotTtlSeconds", apiKey: "paused_oneshot_ttl_seconds", label: "Paused One-shot TTL (seconds)", kind: "bigint" },
      { group: "Scheduled / One-shots", key: "minOneshotExecGas", apiKey: "min_oneshot_exec_gas", label: "Min One-shot Exec Gas", kind: "bigint" },
      { group: "Scheduled / One-shots", key: "maxOneshotExecGas", apiKey: "max_oneshot_exec_gas", label: "Max One-shot Exec Gas", kind: "bigint" },
      { group: "Scheduled / One-shots", key: "oneshotGasPrice", apiKey: "oneshot_gas_price", label: "One-shot Gas Price", kind: "dec" },
      { group: "Scheduled / One-shots", key: "oneshotCreationFee", apiKey: "oneshot_creation_fee", label: "One-shot Creation Fee", kind: "bigint" },
      { group: "Scheduled / One-shots", key: "minOneshotDeposit", apiKey: "min_oneshot_deposit", label: "Min One-shot Deposit", kind: "bigint" },
      { group: "Scheduled / One-shots", key: "maxEndblockerDispatchesPerPass", apiKey: "max_endblocker_dispatches_per_pass", label: "Max EndBlocker Dispatches Per Pass", kind: "number" },

      // Grantee consent (chain v1.0.57)
      { group: "Message Types", key: "allowedMsgTypes", apiKey: "allowed_msg_types", label: "Allowed Msg Types", kind: "string-list", hint: "One type URL per line. Message types a session may be granted now. Each must also be in the ceiling below; the list cannot be empty." },
      { group: "Message Types", key: "maxAllowedMsgTypes", apiKey: "max_allowed_msg_types", label: "Max Allowed Msg Types (Ceiling)", kind: "string-list", hint: "One type URL per line. Governance can only remove types here. A removed type comes back only with a chain upgrade." },
      { group: "Allowances", key: "allowedDenoms", apiKey: "allowed_denoms", label: "Allowed Denoms", kind: "string-list", hint: "One denom per line. Extra denoms allowed in pull, allowance and one-shot grants; the bond denom is always allowed. Removing a denom strands the grants that use it." },
      { group: "Trusted Modules", key: "authorizedGrantCreators", apiKey: "authorized_grant_creators", label: "Authorized Grant Creators", kind: "string-list", hint: "One address per line. Each can create grants for a module account with no signature check. Add only after a security review." },

      { group: "Grantee Consent", key: "pendingGrantDeposit", apiKey: "pending_grant_deposit", label: "Pending Grant Deposit", kind: "amount", hint: "SPARK a granter escrows on a session key or sign-in grant to a grantee that has not allowed them yet. Refunded on accept, decline or revoke; forfeited if it expires unaccepted. 0 disables the deposit, not the consent step" },
    ],
  },
  forum: {
    label: "Forum",
    paramPath: "/sparkdream/forum/v1/params",
    responseKey: "params",
    typeUrl: "/sparkdream.forum.v1.MsgUpdateParams",
    generic: async () => {
      const { MsgUpdateParams } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/forum/v1/tx");
      const { Params } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/forum/v1/params");
      return { MsgUpdateParams, Params };
    },
    fields: [
      { key: "forumPaused", apiKey: "forum_paused", label: "Forum Paused", kind: "boolean" },
      { key: "moderationPaused", apiKey: "moderation_paused", label: "Moderation Paused", kind: "boolean" },
      { key: "appealsPaused", apiKey: "appeals_paused", label: "Appeals Paused", kind: "boolean" },
      { key: "bountiesEnabled", apiKey: "bounties_enabled", label: "Bounties Enabled", kind: "boolean" },
      { key: "reactionsEnabled", apiKey: "reactions_enabled", label: "Reactions Enabled", kind: "boolean" },
      { key: "editingEnabled", apiKey: "editing_enabled", label: "Editing Enabled", kind: "boolean" },
      { key: "spamTax", apiKey: "spam_tax_amount", label: "Spam Tax", kind: "amount" },
      { key: "reactionSpamTax", apiKey: "reaction_spam_tax_amount", label: "Reaction Spam Tax", kind: "amount" },
      { key: "flagSpamTax", apiKey: "flag_spam_tax_amount", label: "Flag Spam Tax", kind: "amount" },
      { key: "downvoteDeposit", apiKey: "downvote_deposit_amount", label: "Downvote Deposit", kind: "amount" },
      { key: "editFee", apiKey: "edit_fee_amount", label: "Edit Fee", kind: "amount" },
      { key: "costPerByte", apiKey: "cost_per_byte_amount", label: "Cost Per Byte", kind: "amount" },
      { key: "costPerByteExempt", apiKey: "cost_per_byte_exempt", label: "Cost Per Byte Exempt", kind: "boolean" },
      { key: "bountyCancellationFeePercent", apiKey: "bounty_cancellation_fee_percent", label: "Bounty Cancellation Fee (%)", kind: "bigint" },
      { key: "maxContentSize", apiKey: "max_content_size", label: "Max Content Size (bytes)", kind: "bigint" },
      { key: "dailyPostLimit", apiKey: "daily_post_limit", label: "Daily Post Limit", kind: "bigint" },
      { key: "maxReplyDepth", apiKey: "max_reply_depth", label: "Max Reply Depth", kind: "number" },
      { key: "maxFollowsPerDay", apiKey: "max_follows_per_day", label: "Max Follows Per Day", kind: "bigint" },
      { key: "editGracePeriod", apiKey: "edit_grace_period", label: "Edit Grace Period (blocks)", kind: "bigint" },
      { key: "editMaxWindow", apiKey: "edit_max_window", label: "Edit Max Window (seconds)", kind: "bigint" },
      { key: "ephemeralTtl", apiKey: "ephemeral_ttl", label: "Ephemeral TTL (blocks)", kind: "bigint" },
      { key: "archiveThreshold", apiKey: "archive_threshold", label: "Archive Threshold (blocks)", kind: "bigint" },
      { key: "archiveCooldown", apiKey: "archive_cooldown", label: "Archive Cooldown (blocks)", kind: "bigint" },
      { key: "unarchiveCooldown", apiKey: "unarchive_cooldown", label: "Unarchive Cooldown (blocks)", kind: "bigint" },
      { key: "hideAppealCooldown", apiKey: "hide_appeal_cooldown", label: "Hide Appeal Cooldown (blocks)", kind: "bigint" },
      { key: "lockAppealCooldown", apiKey: "lock_appeal_cooldown", label: "Lock Appeal Cooldown (blocks)", kind: "bigint" },
      { key: "moveAppealCooldown", apiKey: "move_appeal_cooldown", label: "Move Appeal Cooldown (blocks)", kind: "bigint" },
      { key: "minSentinelBond", apiKey: "min_sentinel_bond", label: "Min Sentinel Bond", kind: "dream" },
      { key: "minSentinelRepTier", apiKey: "min_sentinel_rep_tier", label: "Min Sentinel Rep Tier", kind: "bigint" },
      { key: "minSentinelTrustLevel", apiKey: "min_sentinel_trust_level", label: "Min Sentinel Trust Level", kind: "string" },
      { key: "minSentinelAgeBlocks", apiKey: "min_sentinel_age_blocks", label: "Min Sentinel Age (blocks)", kind: "bigint" },
      { key: "sentinelDemotionCooldown", apiKey: "sentinel_demotion_cooldown", label: "Sentinel Demotion Cooldown (blocks)", kind: "bigint" },
      // udream math.Int, not a Dec: the sibling of Min Sentinel Bond, not a
      // fraction of it. Rendering it raw put a council edit six orders of
      // magnitude out — the same units slip the chain fixed in genesis
      // (commit 7553c87), where a 250 udream threshold against a 500 DREAM
      // floor left every underfunded sentinel parked in RECOVERY.
      { key: "sentinelDemotionThreshold", apiKey: "sentinel_demotion_threshold", label: "Sentinel Demotion Threshold", kind: "dream", hint: "Bond floor below which a sentinel drops from RECOVERY to DEMOTED. Conventionally half the bond floor" },
      { key: "sentinelUnhideWindow", apiKey: "sentinel_unhide_window", label: "Sentinel Unhide Window (blocks)", kind: "bigint" },
      { key: "sentinelUnbondCooldown", apiKey: "sentinel_unbond_cooldown", label: "Sentinel Unbond Cooldown (seconds)", kind: "bigint", hint: "0 = immediate withdrawal; otherwise bond stays locked + slashable for this many seconds after MsgUnbondRole" },
      { key: "maxSentinelBond", apiKey: "max_sentinel_bond", label: "Max Sentinel Bond", kind: "dream", hint: "Most DREAM one sentinel may keep bonded; 0 = no cap, otherwise at least the floor" },
      { key: "sentinelInactivityUnbondEpochs", apiKey: "sentinel_inactivity_unbond_epochs", label: "Sentinel Inactivity Unbond (epochs)", kind: "bigint", hint: "Epochs without a moderation action, while others act, before the uncommitted bond is queued for unbonding; 0 = never" },
      { key: "convictionRenewalThreshold", apiKey: "conviction_renewal_threshold", label: "Conviction Renewal Threshold", kind: "dec" },
      { key: "convictionRenewalPeriod", apiKey: "conviction_renewal_period", label: "Conviction Renewal Period (blocks)", kind: "bigint" },
      { key: "makePermanentMinTrustLevel", apiKey: "make_permanent_min_trust_level", label: "Make Permanent Min Trust Level", kind: "number" },
      { key: "maxPromotionsPerBlock", apiKey: "max_promotions_per_block", label: "Max Promotions Per Block", kind: "number" },
      { key: "maxMakePermanentPerDay", apiKey: "max_make_permanent_per_day", label: "Max Make Permanent Per Day", kind: "bigint" },
      { key: "authorRepSlash", apiKey: "author_rep_slash", label: "Author Rep Slash", kind: "dec", hint: "Reputation slashed from the author when their content is moderated" },
      // Post conviction staking
      { group: "Post Conviction", key: "minPostConvictionStake", apiKey: "min_post_conviction_stake", label: "Min Post Conviction Stake", kind: "dream", hint: "Floors out sybil dust stakes that farm the per-tag epoch cap" },
      { group: "Post Conviction", key: "postConvictionLockSeconds", apiKey: "post_conviction_lock_seconds", label: "Post Conviction Lock (seconds)", kind: "bigint" },
      { group: "Post Conviction", key: "postConvictionStreamRatePerBlock", apiKey: "post_conviction_stream_rate_per_block", label: "Post Conviction Stream Rate / Block", kind: "dec" },
      { group: "Post Conviction", key: "maxForumRepPerTagPerEpoch", apiKey: "max_forum_rep_per_tag_per_epoch", label: "Max Forum Rep / Tag / Epoch", kind: "dec" },
      { group: "Post Conviction", key: "postConvictionStakerSlashBps", apiKey: "post_conviction_staker_slash_bps", label: "Post Conviction Staker Slash (bps)", kind: "bigint", hint: "100 = 1%" },
      // Sentinel moderation rate caps + per-action slash (chain commit ca0508c).
      // 0 means "unset" → the chain uses the compile-time default shown in the hint.
      { group: "Sentinel Moderation", key: "maxHidesPerEpoch", apiKey: "max_hides_per_epoch", label: "Max Hides / Epoch", kind: "bigint", hint: "Sentinel hides per address per UTC day. 0 = default (50)" },
      { group: "Sentinel Moderation", key: "maxSentinelLocksPerEpoch", apiKey: "max_sentinel_locks_per_epoch", label: "Max Sentinel Locks / Epoch", kind: "bigint", hint: "0 = default (5)" },
      { group: "Sentinel Moderation", key: "maxSentinelMovesPerEpoch", apiKey: "max_sentinel_moves_per_epoch", label: "Max Sentinel Moves / Epoch", kind: "bigint", hint: "0 = default (10)" },
      { group: "Sentinel Moderation", key: "sentinelSlashAmount", apiKey: "sentinel_slash_amount", label: "Sentinel Slash Amount", kind: "dream", hint: "DREAM reserved-then-slashed per overturned action. 0 = default (100 DREAM)" },
      // Thread-lock eligibility floors (governance-only; derived from base bond).
      { group: "Sentinel Moderation", key: "lockBondMultiplier", apiKey: "lock_bond_multiplier", label: "Lock Bond Multiplier", kind: "bigint", hint: "Lock needs this many × Min Sentinel Bond. >= 1. 0 = default (4)" },
      { group: "Sentinel Moderation", key: "lockBackingAmount", apiKey: "lock_backing_amount", label: "Lock Backing Amount", kind: "dream", hint: "Min DREAM balance to lock a thread. 0 = default (20000 DREAM)" },
      { group: "Sentinel Moderation", key: "lockMinRepTier", apiKey: "lock_min_rep_tier", label: "Lock Min Rep Tier", kind: "bigint", hint: "Min rep tier to lock. [Min Sentinel Rep Tier, 5]. 0 = default (4)" },
      // Accepted-reply curation config (chain commits c8be748, b991fc9). Read
      // directly (no "0 → compile-time default"): reward/timeout must be set,
      // the per-thread cap of 0 means "no cap".
      { group: "Accepted-Reply Curation", key: "curationDreamReward", apiKey: "curation_dream_reward", label: "Curation Reward", kind: "dream", hint: "DREAM minted to a sentinel when their accepted-reply proposal is confirmed. <= 0 disables the reward" },
      { group: "Accepted-Reply Curation", key: "acceptProposalTimeout", apiKey: "accept_proposal_timeout", label: "Accept Proposal Timeout (seconds)", kind: "bigint", hint: "Seconds before a pending sentinel proposal auto-confirms if the author doesn't act. Must be positive (default 48h)" },
      { group: "Accepted-Reply Curation", key: "maxAcceptProposalsPerSentinelPerThread", apiKey: "max_accept_proposals_per_sentinel_per_thread", label: "Max Proposals / Sentinel / Thread", kind: "number", hint: "Caps accepted-reply proposals one sentinel may make on a thread (confirmed + rejected). 0 = no cap (default 2)" },
      { group: "Accepted-Reply Curation", key: "curationReciprocalCooldownEpochs", apiKey: "curation_reciprocal_cooldown_epochs", label: "Curation Reciprocal Cooldown (epochs)", kind: "bigint", hint: "Epochs between rewarded curations by one sentinel on the same author's threads; 0 disables" },
      { group: "Accepted-Reply Curation", key: "maxRewardedCurationsPerEpoch", apiKey: "max_rewarded_curations_per_epoch", label: "Max Rewarded Curations / Epoch", kind: "number", hint: "Confirmed curations that earn DREAM per sentinel per epoch (default 5)" },
      { group: "Accepted-Reply Curation", key: "maxRewardedCurationsPerSeason", apiKey: "max_rewarded_curations_per_season", label: "Max Rewarded Curations / Season", kind: "number", hint: "Per sentinel per season (default 100); 0 = no season cap" },
      // Media rules (chain docs/content-scanning.md §9): apply only to writes
      // the chain labels as media.
      { group: "Media", key: "mediaMinTrustLevel", apiKey: "media_min_trust_level", label: "Media Min Trust Level", kind: "number", hint: "Trust level (0-4) needed to post media without a bond" },
      { group: "Media", key: "mediaAuthorBondMin", apiKey: "media_author_bond_min", label: "Media Author Bond Min", kind: "dream", hint: "Author bond that lets a member below the trust level post media; 0 disables the bond path" },
      { group: "Media", key: "mediaScanFee", apiKey: "media_scan_fee", label: "Media Scan Fee", kind: "amount", hint: "Flat fee, burned, on every write labelled as media; 0 disables it" },
    ],
  },
  futarchy: {
    label: "Futarchy",
    paramPath: "/sparkdream/futarchy/v1/params",
    responseKey: "params",
    typeUrl: "/sparkdream.futarchy.v1.MsgUpdateParams",
    generic: async () => {
      const { MsgUpdateParams } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/futarchy/v1/tx");
      const { Params } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/futarchy/v1/params");
      return { MsgUpdateParams, Params };
    },
    fields: [
      { key: "minLiquidity", apiKey: "min_liquidity", label: "Min Liquidity", kind: "amount", hint: "Min base-denom liquidity to create a market" },
      { key: "maxDuration", apiKey: "max_duration", label: "Max Duration (blocks)", kind: "bigint" },
      { key: "defaultMinTick", apiKey: "default_min_tick", label: "Default Min Tick", kind: "int" },
      { key: "maxRedemptionDelay", apiKey: "max_redemption_delay", label: "Max Redemption Delay (blocks)", kind: "bigint" },
      { key: "tradingFeeBps", apiKey: "trading_fee_bps", label: "Trading Fee (bps)", kind: "bigint", hint: "30 = 0.3%" },
      { key: "maxLmsrExponent", apiKey: "max_lmsr_exponent", label: "Max LMSR Exponent", kind: "string" },
      { key: "minResolutionVolume", apiKey: "min_resolution_volume", label: "Min Resolution Volume", kind: "amount", hint: "Traded volume a market needs to resolve YES or NO; below it the market resolves invalid. 0 disables" },
      { key: "twapWarmupBps", apiKey: "twap_warmup_bps", label: "TWAP Warmup (bps)", kind: "bigint", hint: "Share of a market's duration excluded from the start of the TWAP, 0 to 5000" },
    ],
  },
  name: {
    label: "Name",
    paramPath: "/sparkdream/name/v1/params",
    responseKey: "params",
    typeUrl: "/sparkdream.name.v1.MsgUpdateParams",
    generic: async () => {
      const { MsgUpdateParams } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/name/v1/tx");
      const { Params } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/name/v1/params");
      return { MsgUpdateParams, Params };
    },
    fields: [
      { key: "minNameLength", apiKey: "min_name_length", label: "Min Name Length", kind: "bigint" },
      { key: "maxNameLength", apiKey: "max_name_length", label: "Max Name Length", kind: "bigint" },
      { key: "maxNamesPerAddress", apiKey: "max_names_per_address", label: "Max Names Per Address", kind: "bigint" },
      { key: "expirationDuration", apiKey: "expiration_duration", label: "Expiration Duration", kind: "duration", unit: "days", unitDivisor: 86400 },
      { key: "registrationFee", apiKey: "registration_fee_amount", label: "Registration Fee", kind: "amount" },
      { key: "disputeStakeDream", apiKey: "dispute_stake_dream", label: "Dispute Stake", kind: "dream" },
      { key: "contestStakeDream", apiKey: "contest_stake_dream", label: "Contest Stake", kind: "dream" },
      { key: "disputeTimeoutBlocks", apiKey: "dispute_timeout_blocks", label: "Dispute Timeout (blocks)", kind: "bigint" },
      { key: "blockedNames", apiKey: "blocked_names", label: "Blocked Names", kind: "string-list", hint: "One name per line. A name on this list cannot be registered. Names already registered are not affected." },
    ],
  },
  reveal: {
    label: "Reveal",
    paramPath: "/sparkdream/reveal/v1/params",
    responseKey: "params",
    typeUrl: "/sparkdream.reveal.v1.MsgUpdateParams",
    generic: async () => {
      const { MsgUpdateParams } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/reveal/v1/tx");
      const { Params } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/reveal/v1/params");
      return { MsgUpdateParams, Params };
    },
    fields: [
      { key: "stakeDeadlineEpochs", apiKey: "stake_deadline_epochs", label: "Stake Deadline (epochs)", kind: "bigint" },
      { key: "revealDeadlineEpochs", apiKey: "reveal_deadline_epochs", label: "Reveal Deadline (epochs)", kind: "bigint" },
      { key: "verificationPeriodEpochs", apiKey: "verification_period_epochs", label: "Verification Period (epochs)", kind: "bigint" },
      { key: "disputeResolutionEpochs", apiKey: "dispute_resolution_epochs", label: "Dispute Resolution (epochs)", kind: "bigint" },
      { key: "verificationThreshold", apiKey: "verification_threshold", label: "Verification Threshold", kind: "dec", hint: "e.g. 0.66" },
      { key: "minVerificationVotes", apiKey: "min_verification_votes", label: "Min Verification Votes", kind: "number" },
      { key: "maxTranches", apiKey: "max_tranches", label: "Max Tranches", kind: "number" },
      { key: "maxTrancheValuation", apiKey: "max_tranche_valuation", label: "Max Tranche Valuation", kind: "dream" },
      { key: "bondRate", apiKey: "bond_rate", label: "Bond Rate", kind: "dec", hint: "Fraction of total_valuation slashed on failure" },
      { key: "minProposerTrustLevel", apiKey: "min_proposer_trust_level", label: "Min Proposer Trust Level", kind: "number", hint: "2 = ESTABLISHED" },
      { key: "maxTotalValuation", apiKey: "max_total_valuation", label: "Max Total Valuation", kind: "dream" },
      { key: "minStakeAmount", apiKey: "min_stake_amount", label: "Min Stake Amount", kind: "dream" },
      { key: "payoutHoldbackRate", apiKey: "payout_holdback_rate", label: "Payout Holdback Rate", kind: "dec" },
      { key: "proposalCooldownEpochs", apiKey: "proposal_cooldown_epochs", label: "Proposal Cooldown (epochs)", kind: "bigint" },
    ],
  },
  federation: {
    label: "Federation",
    paramPath: "/sparkdream/federation/v1/params",
    responseKey: "params",
    typeUrl: "/sparkdream.federation.v1.MsgUpdateParams",
    generic: async () => {
      const { MsgUpdateParams } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/federation/v1/tx");
      const { Params } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/federation/v1/params");
      return { MsgUpdateParams, Params };
    },
    // Bridge min_bond / unbonding period / slash caps live on the x/service
    // ServiceTypeConfig entries ("federation-bridge-activitypub" /
    // "federation-bridge-atproto" / -nostr / -lens). Edit those via the
    // service module, not federation params. The generic encoder round-trips
    // the repeated `known_content_types` list (not editable here) untouched.
    fields: [
      // Bridges
      { group: "Bridges", key: "maxBridgesPerPeer", apiKey: "max_bridges_per_peer", label: "Max Bridges Per Peer", kind: "bigint", hint: "Effective kill-switch; the real defenses are min_bond + content-hash dedup + rate limits" },
      { group: "Bridges", key: "bridgeInactivityThreshold", apiKey: "bridge_inactivity_threshold", label: "Bridge Inactivity Threshold (blocks)", kind: "bigint" },

      // Content
      { group: "Content", key: "maxContentBodySize", apiKey: "max_content_body_size", label: "Max Content Body Size", kind: "bigint" },
      { group: "Content", key: "maxContentUriSize", apiKey: "max_content_uri_size", label: "Max Content URI Size", kind: "bigint" },
      { group: "Content", key: "maxProtocolMetadataSize", apiKey: "max_protocol_metadata_size", label: "Max Protocol Metadata Size", kind: "bigint" },
      { group: "Content", key: "contentTtl", apiKey: "content_ttl", label: "Content TTL", kind: "duration", unit: "days", unitDivisor: 86400 },
      { group: "Content", key: "attestationTtl", apiKey: "attestation_ttl", label: "Attestation TTL", kind: "duration", unit: "days", unitDivisor: 86400 },

      // Identity links
      { group: "Identity Links", key: "maxIdentityLinksPerUser", apiKey: "max_identity_links_per_user", label: "Max Identity Links Per User", kind: "number" },
      { group: "Identity Links", key: "unverifiedLinkTtl", apiKey: "unverified_link_ttl", label: "Unverified Link TTL", kind: "duration", unit: "days", unitDivisor: 86400 },
      { group: "Identity Links", key: "challengeTtl", apiKey: "challenge_ttl", label: "Challenge TTL", kind: "duration", unit: "days", unitDivisor: 86400 },

      // Trust
      { group: "Trust", key: "globalMaxTrustCredit", apiKey: "global_max_trust_credit", label: "Global Max Trust Credit", kind: "number" },

      // Rate limits
      { group: "Rate Limits", key: "maxInboundPerBlock", apiKey: "max_inbound_per_block", label: "Max Inbound Per Block", kind: "bigint" },
      { group: "Rate Limits", key: "maxOutboundPerBlock", apiKey: "max_outbound_per_block", label: "Max Outbound Per Block", kind: "bigint" },
      { group: "Rate Limits", key: "maxPrunePerBlock", apiKey: "max_prune_per_block", label: "Max Prune Per Block", kind: "bigint" },
      { group: "Rate Limits", key: "rateLimitWindow", apiKey: "rate_limit_window", label: "Rate Limit Window", kind: "duration", unit: "hours", unitDivisor: 3600 },

      // Verifiers
      { group: "Verifiers", key: "minVerifierTrustLevel", apiKey: "min_verifier_trust_level", label: "Min Verifier Trust Level", kind: "number" },
      { group: "Verifiers", key: "minVerifierBond", apiKey: "min_verifier_bond", label: "Min Verifier Bond", kind: "dream" },
      { group: "Verifiers", key: "verifierRecoveryThreshold", apiKey: "verifier_recovery_threshold", label: "Verifier Recovery Threshold", kind: "dream" },
      { group: "Verifiers", key: "verifierSlashAmount", apiKey: "verifier_slash_amount", label: "Verifier Slash Amount", kind: "dream" },
      { group: "Verifiers", key: "verificationWindow", apiKey: "verification_window", label: "Verification Window", kind: "duration", unit: "hours", unitDivisor: 3600 },
      { group: "Verifiers", key: "verifierDemotionCooldown", apiKey: "verifier_demotion_cooldown", label: "Verifier Demotion Cooldown", kind: "duration", unit: "hours", unitDivisor: 3600 },
      { group: "Verifiers", key: "verifierOverturnBaseCooldown", apiKey: "verifier_overturn_base_cooldown", label: "Verifier Overturn Base Cooldown", kind: "duration", unit: "hours", unitDivisor: 3600 },
      { group: "Verifiers", key: "upheldToResetOverturns", apiKey: "upheld_to_reset_overturns", label: "Upheld To Reset Overturns", kind: "number" },
      { group: "Verifiers", key: "verifierUnbondCooldown", apiKey: "verifier_unbond_cooldown", label: "Verifier Unbond Cooldown", kind: "duration", unit: "hours", unitDivisor: 3600 },
      { group: "Verifiers", key: "maxVerifierBond", apiKey: "max_verifier_bond", label: "Max Verifier Bond", kind: "dream", hint: "Most DREAM one verifier may keep bonded; 0 = no cap, otherwise at least the floor" },
      { group: "Verifiers", key: "verifierInactivityUnbondEpochs", apiKey: "verifier_inactivity_unbond_epochs", label: "Verifier Inactivity Unbond (epochs)", kind: "bigint", hint: "Epochs without a verification, while others verify, before the uncommitted bond is queued for unbonding; 0 = never" },
      { group: "Verifiers", key: "maxVerificationsPerSourcePerEpoch", apiKey: "max_verifications_per_source_per_epoch", label: "Max Verifications / Source / Epoch", kind: "number", hint: "Verifications of one remote source that count toward reward eligibility per epoch; 0 = uncapped" },
      // What a verifier is PAID moved to x/rep in chain commit 9033c4e
      // (min_epoch_verifications, min_verifier_accuracy, verifier_dream_reward,
      // max_verifier_dream_mint_per_epoch), leaving eligibility and slashing
      // here. Edit those under Rep > Verifier Rewards. operator_reward_share
      // went with them, replaced by the bridge-operator pool below.

      // Bridge operators. Relaying is real infrastructure cost that the old
      // operator_reward_share never actually paid, so operators now draw from
      // their own SPARK pool on the same inflation-share skim the rep bonded
      // roles use, gated on submissions that verifiers went on to verify.
      { group: "Bridge Operators", key: "operatorRewardInflationShare", apiKey: "operator_reward_inflation_share", label: "Operator Reward Inflation Share", kind: "dec", hint: "Share of the community pool's inflation income drawn per day; 0 disables the skim" },
      { group: "Bridge Operators", key: "maxOperatorRewardPool", apiKey: "max_operator_reward_pool", label: "Max Operator Reward Pool", kind: "amount" },
      { group: "Bridge Operators", key: "operatorRewardPoolOverflowBurnRatio", apiKey: "operator_reward_pool_overflow_burn_ratio", label: "Operator Pool Overflow Burn Ratio", kind: "dec" },
      { group: "Bridge Operators", key: "operatorRewardEpochBlocks", apiKey: "operator_reward_epoch_blocks", label: "Operator Reward Epoch (blocks)", kind: "bigint" },
      { group: "Bridge Operators", key: "minEpochVerifiedSubmissions", apiKey: "min_epoch_verified_submissions", label: "Min Epoch Verified Submissions", kind: "number", hint: "Submissions a verifier went on to verify, below which an operator draws nothing" },
      { group: "Bridge Operators", key: "maxUnverifiedRate", apiKey: "max_unverified_rate", label: "Max Unverified Rate", kind: "dec", hint: "Share of an operator's submissions that may go unverified before pay is withheld" },
      { group: "Bridge Operators", key: "maxOperatorRewardPerEpoch", apiKey: "max_operator_reward_per_epoch", label: "Max Operator Reward / Epoch", kind: "amount", hint: "Most SPARK one operator receives per distribution across all bindings; 0 = no cap" },

      // Challenges & arbitration
      { group: "Challenges & Arbitration", key: "challengeWindow", apiKey: "challenge_window", label: "Challenge Window", kind: "duration", unit: "hours", unitDivisor: 3600 },
      { group: "Challenges & Arbitration", key: "challengeFee", apiKey: "challenge_fee_amount", label: "Challenge Fee", kind: "amount" },
      { group: "Challenges & Arbitration", key: "challengeJuryDeadline", apiKey: "challenge_jury_deadline", label: "Challenge Jury Deadline", kind: "duration", unit: "hours", unitDivisor: 3600 },
      { group: "Challenges & Arbitration", key: "challengeCooldown", apiKey: "challenge_cooldown", label: "Challenge Cooldown", kind: "duration", unit: "hours", unitDivisor: 3600 },
      { group: "Challenges & Arbitration", key: "escalationFee", apiKey: "escalation_fee_amount", label: "Escalation Fee", kind: "amount", hint: "Escrowed by the party escalating a challenge to a system report" },
      { group: "Challenges & Arbitration", key: "arbiterQuorum", apiKey: "arbiter_quorum", label: "Arbiter Quorum", kind: "number" },
      { group: "Challenges & Arbitration", key: "arbiterResolutionWindow", apiKey: "arbiter_resolution_window", label: "Arbiter Resolution Window", kind: "duration", unit: "hours", unitDivisor: 3600 },
      { group: "Challenges & Arbitration", key: "arbiterEscalationWindow", apiKey: "arbiter_escalation_window", label: "Arbiter Escalation Window", kind: "duration", unit: "hours", unitDivisor: 3600 },

      // IBC
      { group: "IBC", key: "ibcPort", apiKey: "ibc_port", label: "IBC Port", kind: "string" },
      { group: "IBC", key: "ibcChannelVersion", apiKey: "ibc_channel_version", label: "IBC Channel Version", kind: "string" },
      { group: "IBC", key: "ibcPacketTimeout", apiKey: "ibc_packet_timeout", label: "IBC Packet Timeout", kind: "duration", unit: "minutes", unitDivisor: 60 },
      { group: "Content", key: "knownContentTypes", apiKey: "known_content_types", label: "Known Content Types", kind: "string-list", hint: "One content type per line." },
    ],
  },
  collect: {
    label: "Collect",
    paramPath: "/sparkdream/collect/v1/params",
    responseKey: "params",
    typeUrl: "/sparkdream.collect.v1.MsgUpdateParams",
    generic: async () => {
      const { MsgUpdateParams } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/collect/v1/tx");
      const { Params } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/collect/v1/params");
      return { MsgUpdateParams, Params };
    },
    fields: [
      // Limits & sizes
      { group: "Limits", key: "maxCollectionsBase", apiKey: "max_collections_base", label: "Max Collections (base)", kind: "number" },
      { group: "Limits", key: "maxCollectionsPerTrustLevel", apiKey: "max_collections_per_trust_level", label: "Max Collections / Trust Level", kind: "number" },
      { group: "Limits", key: "maxItemsPerCollection", apiKey: "max_items_per_collection", label: "Max Items / Collection", kind: "number" },
      { group: "Limits", key: "maxTitleLength", apiKey: "max_title_length", label: "Max Title Length", kind: "number" },
      { group: "Limits", key: "maxNameLength", apiKey: "max_name_length", label: "Max Name Length", kind: "number" },
      { group: "Limits", key: "maxDescriptionLength", apiKey: "max_description_length", label: "Max Description Length", kind: "number" },
      { group: "Limits", key: "maxTagLength", apiKey: "max_tag_length", label: "Max Tag Length", kind: "number" },
      { group: "Limits", key: "maxTagsPerCollection", apiKey: "max_tags_per_collection", label: "Max Tags / Collection", kind: "number" },
      { group: "Limits", key: "maxAttributesPerItem", apiKey: "max_attributes_per_item", label: "Max Attributes / Item", kind: "number" },
      { group: "Limits", key: "maxAttributeKeyLength", apiKey: "max_attribute_key_length", label: "Max Attribute Key Length", kind: "number" },
      { group: "Limits", key: "maxAttributeValueLength", apiKey: "max_attribute_value_length", label: "Max Attribute Value Length", kind: "number" },
      { group: "Limits", key: "maxReferenceFieldLength", apiKey: "max_reference_field_length", label: "Max Reference Field Length", kind: "number" },
      { group: "Limits", key: "maxEncryptedDataSize", apiKey: "max_encrypted_data_size", label: "Max Encrypted Data Size", kind: "number" },
      { group: "Limits", key: "maxCollaboratorsPerCollection", apiKey: "max_collaborators_per_collection", label: "Max Collaborators / Collection", kind: "number" },
      { group: "Limits", key: "maxBatchSize", apiKey: "max_batch_size", label: "Max Batch Size", kind: "number" },
      { group: "Limits", key: "maxTtlBlocks", apiKey: "max_ttl_blocks", label: "Max TTL (blocks)", kind: "bigint" },
      { group: "Limits", key: "maxNonMemberTtlBlocks", apiKey: "max_non_member_ttl_blocks", label: "Max Non-Member TTL (blocks)", kind: "bigint" },

      // Deposits & fees
      { group: "Deposits & Fees", key: "baseCollectionDeposit", apiKey: "base_collection_deposit", label: "Base Collection Deposit", kind: "amount" },
      { group: "Deposits & Fees", key: "perItemDeposit", apiKey: "per_item_deposit", label: "Per-Item Deposit", kind: "amount" },
      { group: "Deposits & Fees", key: "perItemSpamTax", apiKey: "per_item_spam_tax", label: "Per-Item Spam Tax", kind: "amount" },

      // Sponsorship
      { group: "Sponsorship", key: "sponsorFee", apiKey: "sponsor_fee", label: "Sponsor Fee", kind: "amount" },
      { group: "Sponsorship", key: "minSponsorTrustLevel", apiKey: "min_sponsor_trust_level", label: "Min Sponsor Trust Level", kind: "string" },
      { group: "Sponsorship", key: "sponsorshipRequestTtlBlocks", apiKey: "sponsorship_request_ttl_blocks", label: "Sponsorship Request TTL (blocks)", kind: "bigint" },

      // Curators
      { group: "Curators", key: "minCuratorBond", apiKey: "min_curator_bond", label: "Min Curator Bond", kind: "dream" },
      { group: "Curators", key: "minCuratorTrustLevel", apiKey: "min_curator_trust_level", label: "Min Curator Trust Level", kind: "string" },
      { group: "Curators", key: "minCuratorAgeBlocks", apiKey: "min_curator_age_blocks", label: "Min Curator Age (blocks)", kind: "bigint" },
      { group: "Curators", key: "curatorSlashFraction", apiKey: "curator_slash_fraction", label: "Curator Slash Fraction", kind: "dec" },
      { group: "Curators", key: "curatorDemotionCooldown", apiKey: "curator_demotion_cooldown", label: "Curator Demotion Cooldown (blocks)", kind: "bigint" },
      { group: "Curators", key: "curatorDemotionThreshold", apiKey: "curator_demotion_threshold", label: "Curator Demotion Threshold", kind: "dream" },
      { group: "Curators", key: "curatorOverturnDemotionStreak", apiKey: "curator_overturn_demotion_streak", label: "Curator Overturn Demotion Streak", kind: "bigint" },
      { group: "Curators", key: "curatorUnbondCooldown", apiKey: "curator_unbond_cooldown", label: "Curator Unbond Cooldown (blocks)", kind: "bigint" },
      { group: "Curators", key: "maxCuratorBond", apiKey: "max_curator_bond", label: "Max Curator Bond", kind: "dream", hint: "Most DREAM one curator may keep bonded; 0 = no cap, otherwise at least the floor" },
      { group: "Curators", key: "curatorInactivityUnbondEpochs", apiKey: "curator_inactivity_unbond_epochs", label: "Curator Inactivity Unbond (epochs)", kind: "bigint", hint: "Epochs without a rating, while others rate, before the uncommitted bond is queued for unbonding; 0 = never" },

      // Reviews
      { group: "Reviews", key: "maxTagsPerReview", apiKey: "max_tags_per_review", label: "Max Tags / Review", kind: "number" },
      { group: "Reviews", key: "maxReviewCommentLength", apiKey: "max_review_comment_length", label: "Max Review Comment Length", kind: "number" },
      { group: "Reviews", key: "maxReviewsPerCollection", apiKey: "max_reviews_per_collection", label: "Max Reviews / Collection", kind: "number" },

      // Challenges
      { group: "Challenges", key: "challengeWindowBlocks", apiKey: "challenge_window_blocks", label: "Challenge Window (blocks)", kind: "bigint" },
      { group: "Challenges", key: "challengeDeposit", apiKey: "challenge_deposit", label: "Challenge Deposit", kind: "dream" },
      { group: "Challenges", key: "maxChallengeReasonLength", apiKey: "max_challenge_reason_length", label: "Max Challenge Reason Length", kind: "number" },
      { group: "Challenges", key: "maxPrunePerBlock", apiKey: "max_prune_per_block", label: "Max Prune Per Block", kind: "number" },
      { group: "Challenges", key: "challengeRewardFraction", apiKey: "challenge_reward_fraction", label: "Challenge Reward Fraction", kind: "dec" },

      // Voting & flags
      { group: "Voting & Flags", key: "downvoteCost", apiKey: "downvote_cost", label: "Downvote Cost", kind: "amount" },
      { group: "Voting & Flags", key: "maxUpvotesPerDay", apiKey: "max_upvotes_per_day", label: "Max Upvotes / Day", kind: "number" },
      { group: "Voting & Flags", key: "maxDownvotesPerDay", apiKey: "max_downvotes_per_day", label: "Max Downvotes / Day", kind: "number" },
      { group: "Voting & Flags", key: "flagReviewThreshold", apiKey: "flag_review_threshold", label: "Flag Review Threshold", kind: "number" },
      { group: "Voting & Flags", key: "maxFlagsPerDay", apiKey: "max_flags_per_day", label: "Max Flags / Day", kind: "number" },
      { group: "Voting & Flags", key: "maxFlaggersPerTarget", apiKey: "max_flaggers_per_target", label: "Max Flaggers / Target", kind: "number" },
      { group: "Voting & Flags", key: "flagExpirationBlocks", apiKey: "flag_expiration_blocks", label: "Flag Expiration (blocks)", kind: "bigint" },
      { group: "Voting & Flags", key: "maxFlagReasonLength", apiKey: "max_flag_reason_length", label: "Max Flag Reason Length", kind: "number" },

      // Sentinel & hiding
      { group: "Sentinel & Hiding", key: "sentinelCommitAmount", apiKey: "sentinel_commit_amount", label: "Sentinel Commit Amount", kind: "dream", hint: "Bonded DREAM reserved to commit a hide" },
      { group: "Sentinel & Hiding", key: "hideExpiryBlocks", apiKey: "hide_expiry_blocks", label: "Hide Expiry (blocks)", kind: "bigint" },
      // Chain commit 4ad8e38 (sparkdreamjs 0.0.27): self-correct window +
      // per-day hide cap for the shared content sentinel corps.
      { group: "Sentinel & Hiding", key: "sentinelUnhideWindowBlocks", apiKey: "sentinel_unhide_window_blocks", label: "Sentinel Unhide Window (blocks)", kind: "bigint", hint: "Must be below Hide Expiry" },
      { group: "Sentinel & Hiding", key: "maxHidesPerSentinelPerDay", apiKey: "max_hides_per_sentinel_per_day", label: "Max Hides / Sentinel / Day", kind: "number" },

      // Appeals. appeal_fee and appeal_deadline_blocks were removed in chain
      // commit 0a25eaf: hide appeals are x/rep moderation appeals, with rep's
      // fixed bond and deadline.
      { group: "Appeals", key: "appealCooldownBlocks", apiKey: "appeal_cooldown_blocks", label: "Appeal Cooldown (blocks)", kind: "bigint" },

      // Endorsements
      { group: "Endorsements", key: "endorsementCreationFee", apiKey: "endorsement_creation_fee", label: "Endorsement Creation Fee", kind: "amount" },
      { group: "Endorsements", key: "endorsementDreamStake", apiKey: "endorsement_dream_stake", label: "Endorsement Stake", kind: "dream" },
      { group: "Endorsements", key: "endorsementStakeDuration", apiKey: "endorsement_stake_duration", label: "Endorsement Stake Duration (blocks)", kind: "bigint" },
      { group: "Endorsements", key: "endorsementExpiryBlocks", apiKey: "endorsement_expiry_blocks", label: "Endorsement Expiry (blocks)", kind: "bigint" },
      { group: "Endorsements", key: "endorsementFeeEndorserShare", apiKey: "endorsement_fee_endorser_share", label: "Endorsement Fee Endorser Share", kind: "dec" },
      { group: "Endorsements", key: "endorsementDeletionBurnFraction", apiKey: "endorsement_deletion_burn_fraction", label: "Endorsement Deletion Burn Fraction", kind: "dec" },

      // Conviction & pinning
      { group: "Conviction & Pinning", key: "convictionRenewalThreshold", apiKey: "conviction_renewal_threshold", label: "Conviction Renewal Threshold", kind: "dec" },
      { group: "Conviction & Pinning", key: "convictionRenewalPeriod", apiKey: "conviction_renewal_period", label: "Conviction Renewal Period (blocks)", kind: "bigint" },
      { group: "Conviction & Pinning", key: "pinMinTrustLevel", apiKey: "pin_min_trust_level", label: "Pin Min Trust Level", kind: "number" },
      { group: "Conviction & Pinning", key: "maxPinsPerDay", apiKey: "max_pins_per_day", label: "Max Pins / Day", kind: "number" },
      { group: "Conviction & Pinning", key: "makePermanentMinTrustLevel", apiKey: "make_permanent_min_trust_level", label: "Make Permanent Min Trust Level", kind: "number" },
      { group: "Conviction & Pinning", key: "maxMakePermanentPerDay", apiKey: "max_make_permanent_per_day", label: "Max Make Permanent / Day", kind: "number" },
      { group: "Conviction & Pinning", key: "maxPromotionsPerBlock", apiKey: "max_promotions_per_block", label: "Max Promotions Per Block", kind: "number" },

      // Non-member collaboration
      { group: "Non-Member Collaboration", key: "nonMemberCollabDreamStake", apiKey: "non_member_collab_dream_stake", label: "Non-Member Collab Stake", kind: "dream" },
      { group: "Non-Member Collaboration", key: "nonMemberCollabBurnFraction", apiKey: "non_member_collab_burn_fraction", label: "Non-Member Collab Burn Fraction", kind: "dec" },
      { group: "Non-Member Collaboration", key: "maxNonMemberCollaboratorsPerCollection", apiKey: "max_non_member_collaborators_per_collection", label: "Max Non-Member Collaborators / Collection", kind: "number" },

      // Reputation penalties
      { group: "Reputation Penalties", key: "endorserRepPenalty", apiKey: "endorser_rep_penalty", label: "Endorser Rep Penalty", kind: "dec" },
      { group: "Reputation Penalties", key: "collabInviterRepPenalty", apiKey: "collab_inviter_rep_penalty", label: "Collab Inviter Rep Penalty", kind: "dec" },
      { group: "Reputation Penalties", key: "authorRepPenalty", apiKey: "author_rep_penalty", label: "Author Rep Penalty", kind: "dec" },
    ],
  },
  season: {
    label: "Season",
    paramPath: "/sparkdream/season/v1/params",
    responseKey: "params",
    typeUrl: "/sparkdream.season.v1.MsgUpdateParams",
    generic: async () => {
      const { MsgUpdateParams } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/season/v1/tx");
      const { Params } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/season/v1/params");
      return { MsgUpdateParams, Params };
    },
    fields: [
      // Time
      { group: "Time", key: "epochBlocks", apiKey: "epoch_blocks", label: "Epoch (blocks)", kind: "bigint" },
      { group: "Time", key: "seasonDurationEpochs", apiKey: "season_duration_epochs", label: "Season Duration (epochs)", kind: "bigint" },
      { group: "Time", key: "seasonTransitionEpochs", apiKey: "season_transition_epochs", label: "Season Transition (epochs)", kind: "bigint" },
      { group: "Time", key: "maxTransitionEpochs", apiKey: "max_transition_epochs", label: "Max Transition (epochs)", kind: "bigint" },
      { group: "Time", key: "transitionBatchSize", apiKey: "transition_batch_size", label: "Transition Batch Size", kind: "number" },
      { group: "Time", key: "transitionGracePeriod", apiKey: "transition_grace_period", label: "Transition Grace Period", kind: "number" },
      { group: "Time", key: "transitionMaxRetries", apiKey: "transition_max_retries", label: "Transition Max Retries", kind: "number" },
      { group: "Time", key: "maxSeasonExtensions", apiKey: "max_season_extensions", label: "Max Season Extensions", kind: "number" },
      { group: "Time", key: "maxExtensionEpochs", apiKey: "max_extension_epochs", label: "Max Extension (epochs)", kind: "bigint" },

      // XP
      { group: "XP", key: "xpVoteCast", apiKey: "xp_vote_cast", label: "XP: Vote Cast", kind: "bigint" },
      { group: "XP", key: "xpProposalCreated", apiKey: "xp_proposal_created", label: "XP: Proposal Created", kind: "bigint" },
      { group: "XP", key: "xpForumReplyReceived", apiKey: "xp_forum_reply_received", label: "XP: Forum Reply Received", kind: "bigint" },
      { group: "XP", key: "xpForumMarkedHelpful", apiKey: "xp_forum_marked_helpful", label: "XP: Forum Marked Helpful", kind: "bigint" },
      { group: "XP", key: "xpInviteeFirstInitiative", apiKey: "xp_invitee_first_initiative", label: "XP: Invitee First Initiative", kind: "bigint" },
      { group: "XP", key: "xpInviteeEstablished", apiKey: "xp_invitee_established", label: "XP: Invitee ESTABLISHED", kind: "bigint" },
      { group: "XP", key: "maxVoteXpPerEpoch", apiKey: "max_vote_xp_per_epoch", label: "Max Vote XP / Epoch", kind: "number" },
      { group: "XP", key: "maxForumXpPerEpoch", apiKey: "max_forum_xp_per_epoch", label: "Max Forum XP / Epoch", kind: "bigint" },
      { group: "XP", key: "maxXpPerEpoch", apiKey: "max_xp_per_epoch", label: "Max Total XP / Epoch", kind: "bigint" },
      { group: "XP", key: "baselineReputation", apiKey: "baseline_reputation", label: "Baseline Reputation", kind: "dec" },

      // Forum XP anti-gaming
      { group: "Forum XP Anti-Gaming", key: "forumXpMinAccountAgeEpochs", apiKey: "forum_xp_min_account_age_epochs", label: "Forum XP Min Account Age (epochs)", kind: "bigint" },
      { group: "Forum XP Anti-Gaming", key: "forumXpReciprocalCooldownEpochs", apiKey: "forum_xp_reciprocal_cooldown_epochs", label: "Forum XP Reciprocal Cooldown (epochs)", kind: "bigint" },
      { group: "Forum XP Anti-Gaming", key: "forumXpSelfReplyCooldownEpochs", apiKey: "forum_xp_self_reply_cooldown_epochs", label: "Forum XP Self-Reply Cooldown (epochs)", kind: "bigint" },
      { group: "Forum XP Anti-Gaming", key: "forumCooldownRetentionEpochs", apiKey: "forum_cooldown_retention_epochs", label: "Forum Cooldown Retention (epochs)", kind: "number" },

      // Guilds
      { group: "Guilds", key: "minGuildMembers", apiKey: "min_guild_members", label: "Min Guild Members", kind: "number" },
      { group: "Guilds", key: "maxGuildMembers", apiKey: "max_guild_members", label: "Max Guild Members", kind: "number" },
      { group: "Guilds", key: "maxGuildOfficers", apiKey: "max_guild_officers", label: "Max Guild Officers", kind: "number" },
      { group: "Guilds", key: "guildCreationCost", apiKey: "guild_creation_cost", label: "Guild Creation Cost", kind: "dream" },
      { group: "Guilds", key: "guildHopCooldownEpochs", apiKey: "guild_hop_cooldown_epochs", label: "Guild Hop Cooldown (epochs)", kind: "bigint" },
      { group: "Guilds", key: "maxGuildsPerSeason", apiKey: "max_guilds_per_season", label: "Max Guilds / Season", kind: "number" },
      { group: "Guilds", key: "minGuildAgeEpochs", apiKey: "min_guild_age_epochs", label: "Min Guild Age (epochs)", kind: "bigint" },
      { group: "Guilds", key: "maxPendingInvites", apiKey: "max_pending_invites", label: "Max Pending Invites", kind: "number" },
      { group: "Guilds", key: "guildDescriptionMaxLength", apiKey: "guild_description_max_length", label: "Guild Description Max Length", kind: "number" },
      { group: "Guilds", key: "guildInviteTtlEpochs", apiKey: "guild_invite_ttl_epochs", label: "Guild Invite TTL (epochs)", kind: "bigint" },

      // Display names & usernames
      { group: "Names", key: "displayNameMinLength", apiKey: "display_name_min_length", label: "Display Name Min Length", kind: "number" },
      { group: "Names", key: "displayNameMaxLength", apiKey: "display_name_max_length", label: "Display Name Max Length", kind: "number" },
      { group: "Names", key: "displayNameChangeCooldownEpochs", apiKey: "display_name_change_cooldown_epochs", label: "Display Name Change Cooldown (epochs)", kind: "bigint" },
      { group: "Names", key: "usernameMinLength", apiKey: "username_min_length", label: "Username Min Length", kind: "number" },
      { group: "Names", key: "usernameMaxLength", apiKey: "username_max_length", label: "Username Max Length", kind: "number" },
      { group: "Names", key: "usernameChangeCooldownEpochs", apiKey: "username_change_cooldown_epochs", label: "Username Change Cooldown (epochs)", kind: "bigint" },
      { group: "Names", key: "usernameCostDream", apiKey: "username_cost_dream", label: "Username Cost", kind: "dream" },
      { group: "Names", key: "displayNameReportStakeDream", apiKey: "display_name_report_stake_dream", label: "Display Name Report Stake", kind: "dream" },
      { group: "Names", key: "displayNameAppealStakeDream", apiKey: "display_name_appeal_stake_dream", label: "Display Name Appeal Stake", kind: "dream" },
      { group: "Names", key: "displayNameAppealPeriodBlocks", apiKey: "display_name_appeal_period_blocks", label: "Display Name Appeal Period (blocks)", kind: "bigint" },

      // Quests
      { group: "Quests", key: "maxActiveQuestsPerMember", apiKey: "max_active_quests_per_member", label: "Max Active Quests / Member", kind: "number" },
      { group: "Quests", key: "maxQuestObjectives", apiKey: "max_quest_objectives", label: "Max Quest Objectives", kind: "number" },
      { group: "Quests", key: "maxQuestXpReward", apiKey: "max_quest_xp_reward", label: "Max Quest XP Reward", kind: "bigint" },
      { group: "Quests", key: "maxObjectiveDescriptionLength", apiKey: "max_objective_description_length", label: "Max Objective Description Length", kind: "number" },

      // Titles
      { group: "Titles", key: "maxDisplayableTitles", apiKey: "max_displayable_titles", label: "Max Displayable Titles", kind: "number" },
      { group: "Titles", key: "maxArchivedTitles", apiKey: "max_archived_titles", label: "Max Archived Titles", kind: "number" },

      // Nominations & retro rewards
      { group: "Nominations & Retro Rewards", key: "nominationWindowEpochs", apiKey: "nomination_window_epochs", label: "Nomination Window (epochs)", kind: "bigint" },
      { group: "Nominations & Retro Rewards", key: "maxNominationsPerMember", apiKey: "max_nominations_per_member", label: "Max Nominations / Member", kind: "bigint" },
      { group: "Nominations & Retro Rewards", key: "nominationConvictionHalfLifeEpochs", apiKey: "nomination_conviction_half_life_epochs", label: "Nomination Conviction Half-Life (epochs)", kind: "bigint" },
      { group: "Nominations & Retro Rewards", key: "nominationRationaleMaxLength", apiKey: "nomination_rationale_max_length", label: "Nomination Rationale Max Length", kind: "number" },
      { group: "Nominations & Retro Rewards", key: "nominationMinTrustLevel", apiKey: "nomination_min_trust_level", label: "Nomination Min Trust Level", kind: "number" },
      { group: "Nominations & Retro Rewards", key: "nominationStakeMinTrustLevel", apiKey: "nomination_stake_min_trust_level", label: "Nomination Stake Min Trust Level", kind: "number" },
      { group: "Nominations & Retro Rewards", key: "nominationMinStake", apiKey: "nomination_min_stake", label: "Nomination Min Stake", kind: "dec" },
      { group: "Nominations & Retro Rewards", key: "retroRewardMaxRecipients", apiKey: "retro_reward_max_recipients", label: "Retro Reward Max Recipients", kind: "bigint" },
      { group: "Nominations & Retro Rewards", key: "retroRewardMinConviction", apiKey: "retro_reward_min_conviction", label: "Retro Reward Min Conviction", kind: "dec" },
      { group: "Nominations & Retro Rewards", key: "retroRewardBudgetRatio", apiKey: "retro_reward_budget_ratio", label: "Retro Reward Budget Ratio", kind: "dec" },
      { group: "Nominations & Retro Rewards", key: "retroRewardBudgetMin", apiKey: "retro_reward_budget_min", label: "Retro Reward Budget Min", kind: "dream" },
      { group: "Nominations & Retro Rewards", key: "retroRewardBudgetMax", apiKey: "retro_reward_budget_max", label: "Retro Reward Budget Max", kind: "dream" },
      { group: "Nominations & Retro Rewards", key: "retroRewardMaxRecipientShare", apiKey: "retro_reward_max_recipient_share", label: "Retro Reward Max Recipient Share", kind: "dec", hint: "Share of the season's retro budget one member may receive; 0 = no cap" },
      { group: "Nominations & Retro Rewards", key: "retroRewardMinStakersForFullFloor", apiKey: "retro_reward_min_stakers_for_full_floor", label: "Retro Reward Min Stakers For Full Floor", kind: "number", hint: "Distinct external stakers needed to unlock the whole budget floor; fewer scales it down. 0 disables" },

      // Retention
      { group: "Retention", key: "snapshotRetentionSeasons", apiKey: "snapshot_retention_seasons", label: "Snapshot Retention (seasons)", kind: "number" },
      { group: "Retention", key: "epochTrackerRetentionEpochs", apiKey: "epoch_tracker_retention_epochs", label: "Epoch Tracker Retention (epochs)", kind: "number" },
      { group: "Retention", key: "voteXpRecordRetentionSeasons", apiKey: "vote_xp_record_retention_seasons", label: "Vote XP Record Retention (seasons)", kind: "number" },

      // Invite cleanup
      { group: "Invite Cleanup", key: "inviteCleanupIntervalBlocks", apiKey: "invite_cleanup_interval_blocks", label: "Invite Cleanup Interval (blocks)", kind: "number" },
      { group: "Invite Cleanup", key: "inviteCleanupBatchSize", apiKey: "invite_cleanup_batch_size", label: "Invite Cleanup Batch Size", kind: "number" },
      { group: "XP", key: "levelThresholds", apiKey: "level_thresholds", label: "Level Thresholds", kind: "int-list", hint: "XP needed for each level, one per line, lowest level first. Must be strictly increasing and not empty." },
    ],
  },
  shield: {
    label: "Shield",
    paramPath: "/sparkdream/shield/v1/params",
    responseKey: "params",
    typeUrl: "/sparkdream.shield.v1.MsgUpdateParams",
    generic: async () => {
      const { MsgUpdateParams } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/shield/v1/tx");
      const { Params } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/shield/v1/params");
      return { MsgUpdateParams, Params };
    },
    fields: [
      { key: "enabled", apiKey: "enabled", label: "Enabled", kind: "boolean" },
      { key: "maxFundingPerDay", apiKey: "max_funding_per_day", label: "Max Funding / Day", kind: "int" },
      { key: "minGasReserve", apiKey: "min_gas_reserve", label: "Min Gas Reserve", kind: "int" },
      { key: "maxGasPerExec", apiKey: "max_gas_per_exec", label: "Max Gas Per Exec", kind: "bigint" },
      { key: "maxExecsPerIdentityPerEpoch", apiKey: "max_execs_per_identity_per_epoch", label: "Max Execs / Identity / Epoch", kind: "bigint" },
      { key: "encryptedBatchEnabled", apiKey: "encrypted_batch_enabled", label: "Encrypted Batch Enabled", kind: "boolean" },
      { key: "enableBatchAfterDkg", apiKey: "enable_batch_after_dkg", label: "Enable Batch After DKG", kind: "boolean", hint: "Whether a completed DKG turns encrypted batch mode on by itself. A re-key always turns it off" },
      // Chain v1.0.57: per-epoch randomness beacon, consumed by x/rep jury draws.
      { key: "beaconEnabled", apiKey: "beacon_enabled", label: "Beacon Enabled", kind: "boolean", hint: "Once a DKG has completed, reconstruct every closed epoch's decryption key as a public random value. x/rep seats juries from it" },
      { key: "shieldEpochInterval", apiKey: "shield_epoch_interval", label: "Shield Epoch Interval (blocks)", kind: "bigint" },
      { key: "minBatchSize", apiKey: "min_batch_size", label: "Min Batch Size", kind: "number" },
      { key: "maxPendingEpochs", apiKey: "max_pending_epochs", label: "Max Pending Epochs", kind: "number" },
      { key: "maxPendingQueueSize", apiKey: "max_pending_queue_size", label: "Max Pending Queue Size", kind: "number" },
      { key: "maxEncryptedPayloadSize", apiKey: "max_encrypted_payload_size", label: "Max Encrypted Payload Size", kind: "number" },
      { key: "maxOpsPerBatch", apiKey: "max_ops_per_batch", label: "Max Ops Per Batch", kind: "number" },
      { key: "tleMissWindow", apiKey: "tle_miss_window", label: "TLE Miss Window", kind: "bigint" },
      { key: "tleMissTolerance", apiKey: "tle_miss_tolerance", label: "TLE Miss Tolerance", kind: "bigint" },
      { key: "tleJailDuration", apiKey: "tle_jail_duration", label: "TLE Jail Duration (seconds)", kind: "bigint" },
      { key: "minTleValidators", apiKey: "min_tle_validators", label: "Min TLE Validators", kind: "number" },
      { key: "dkgWindowBlocks", apiKey: "dkg_window_blocks", label: "DKG Window (blocks)", kind: "bigint" },
      { key: "maxValidatorSetDrift", apiKey: "max_validator_set_drift", label: "Max Validator Set Drift", kind: "number" },
      // Chain commit df97a76: ceiling on the fee the module pays per shielded exec.
      { key: "maxFeePerExec", apiKey: "max_fee_per_exec", label: "Max Fee Per Exec", kind: "amount", hint: "Largest bond-denom fee the shield module pays for one MsgShieldedExec" },
      // Chain v1.0.56: cap on all fees the module pays in one shield epoch.
      { key: "maxFeesPerEpoch", apiKey: "max_fees_per_epoch", label: "Max Fees Per Epoch", kind: "amount", hint: "Total bond-denom fees the shield module pays per shield epoch; at least Max Fee Per Exec" },
    ],
  },
  vault: {
    label: "Vault",
    paramPath: "/sparkdream/vault/v1/params",
    responseKey: "params",
    typeUrl: "/sparkdream.vault.v1.MsgUpdateParams",
    generic: async () => {
      const { MsgUpdateParams } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/vault/v1/tx");
      const { Params } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/vault/v1/params");
      return { MsgUpdateParams, Params };
    },
    fields: [
      { key: "creationEnabled", apiKey: "creation_enabled", label: "Creation Enabled", kind: "boolean", hint: "Gates new vaults only; existing vaults keep working" },
      { key: "creationFeeAmount", apiKey: "creation_fee_amount", label: "Creation Fee", kind: "amount" },
    ],
  },
  artifact: {
    label: "Artifact",
    paramPath: "/sparkdream/artifact/v1/params",
    responseKey: "params",
    typeUrl: "/sparkdream.artifact.v1.MsgUpdateParams",
    generic: async () => {
      const { MsgUpdateParams } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/artifact/v1/tx");
      const { Params } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/artifact/v1/params");
      return { MsgUpdateParams, Params };
    },
    fields: [
      { group: "Gates", key: "minTrustLevelCreateClass", apiKey: "min_trust_level_create_class", label: "Min Trust Level to Create a Class", kind: "number", hint: "Trust level (0-4)" },
      { group: "Gates", key: "maxClassesPerCreator", apiKey: "max_classes_per_creator", label: "Max Classes Per Creator", kind: "number" },
      { group: "Gates", key: "defaultReceivePolicy", apiKey: "default_receive_policy", label: "Default Receive Policy", kind: "enum", options: [{ value: 1, name: "RECEIVE_POLICY_OPEN", label: "Open: accept every token" }, { value: 2, name: "RECEIVE_POLICY_MEMBERS", label: "Members: accept from members, inbox the rest" }, { value: 3, name: "RECEIVE_POLICY_INBOX", label: "Inbox: every token goes to the inbox" }] },
      { group: "Gates", key: "marketEnabled", apiKey: "market_enabled", label: "Market Enabled", kind: "boolean" },
      { group: "Gates", key: "publicMintEnabled", apiKey: "public_mint_enabled", label: "Public Mint Enabled", kind: "boolean" },
      { group: "Gates", key: "renderersEnabled", apiKey: "renderers_enabled", label: "Renderers Enabled", kind: "boolean", hint: "Query-time renderer evaluation" },
      { group: "Size Limits", key: "maxNameLength", apiKey: "max_name_length", label: "Max Name Length", kind: "number" },
      { group: "Size Limits", key: "maxSymbolLength", apiKey: "max_symbol_length", label: "Max Symbol Length", kind: "number" },
      { group: "Size Limits", key: "maxDescriptionLength", apiKey: "max_description_length", label: "Max Description Length", kind: "number" },
      { group: "Size Limits", key: "maxUriLength", apiKey: "max_uri_length", label: "Max URI Length", kind: "number" },
      { group: "Size Limits", key: "maxAttributes", apiKey: "max_attributes", label: "Max Attributes", kind: "number" },
      { group: "Size Limits", key: "maxAttributeKeyLength", apiKey: "max_attribute_key_length", label: "Max Attribute Key Length", kind: "number" },
      { group: "Size Limits", key: "maxAttributeValueLength", apiKey: "max_attribute_value_length", label: "Max Attribute Value Length", kind: "number" },
      { group: "Size Limits", key: "maxMintersPerClass", apiKey: "max_minters_per_class", label: "Max Minters Per Class", kind: "number" },
      { group: "Size Limits", key: "maxBatchSize", apiKey: "max_batch_size", label: "Max Batch Size", kind: "number" },
      { group: "Size Limits", key: "maxIssueBatchSize", apiKey: "max_issue_batch_size", label: "Max Issue Batch Size", kind: "number", hint: "Recipients per issue" },
      { group: "Size Limits", key: "allowedUriSchemes", apiKey: "allowed_uri_schemes", label: "Allowed URI Schemes", kind: "string-list", hint: "One scheme per line, lowercase, without ':' or '/'. The list cannot be empty." },
      { group: "Market", key: "maxRoyaltyBps", apiKey: "max_royalty_bps", label: "Max Royalty (bps)", kind: "number", hint: "1000 = 10%" },
      { group: "Market", key: "saleFeeBps", apiKey: "sale_fee_bps", label: "Sale Fee (bps)", kind: "number", hint: "100 = 1%" },
      { group: "Market", key: "maxListingDuration", apiKey: "max_listing_duration", label: "Max Listing Duration (seconds)", kind: "bigint" },
      { group: "Market", key: "maxRentalDuration", apiKey: "max_rental_duration", label: "Max Rental Duration (seconds)", kind: "bigint" },
      { group: "Market", key: "maxOffersPerBidder", apiKey: "max_offers_per_bidder", label: "Max Offers Per Bidder", kind: "number", hint: "Open escrowed offers" },
      { group: "Market", key: "auctionExtension", apiKey: "auction_extension", label: "Auction Extension (seconds)", kind: "bigint", hint: "How far a late bid pushes out an auction's end" },
      { group: "Fees & Deposits", key: "classCreationFee", apiKey: "class_creation_fee", label: "Class Creation Fee", kind: "amount", hint: "Burned on class creation" },
      { group: "Fees & Deposits", key: "tokenDeposit", apiKey: "token_deposit", label: "Token Deposit", kind: "amount", hint: "Held per token, refunded on burn or revoke" },
      { group: "Fees & Deposits", key: "inboxFee", apiKey: "inbox_fee", label: "Inbox Fee", kind: "amount", hint: "Burned per inbox item" },
      { group: "Inbox", key: "pendingTtl", apiKey: "pending_ttl", label: "Pending TTL (seconds)", kind: "bigint", hint: "How long an inbox item or class-owner proposal stays open" },
      { group: "Inbox", key: "maxPendingPerPair", apiKey: "max_pending_per_pair", label: "Max Pending Per Pair", kind: "number" },
      { group: "Inbox", key: "maxInboxPerRecipient", apiKey: "max_inbox_per_recipient", label: "Max Inbox Per Recipient", kind: "number" },
      { group: "Inbox", key: "maxExpirationsPerBlock", apiKey: "max_expirations_per_block", label: "Max Expirations Per Block", kind: "number" },
      { group: "Moderation", key: "maxHidesPerSentinelPerDay", apiKey: "max_hides_per_sentinel_per_day", label: "Max Hides Per Sentinel Per Day", kind: "number" },
      { group: "Moderation", key: "sentinelUnhideWindowBlocks", apiKey: "sentinel_unhide_window_blocks", label: "Sentinel Unhide Window (blocks)", kind: "bigint" },
      { group: "Moderation", key: "hideExpiryBlocks", apiKey: "hide_expiry_blocks", label: "Hide Expiry (blocks)", kind: "bigint" },
      { group: "Moderation", key: "sentinelHideCommitDream", apiKey: "sentinel_hide_commit_dream", label: "Sentinel Hide Commit", kind: "dream", hint: "DREAM reserved on the sentinel bond per hide" },
      { group: "Metadata & Media", key: "maxScheduleStages", apiKey: "max_schedule_stages", label: "Max Schedule Stages", kind: "number", hint: "Stages per token metadata schedule; 0 disables schedules" },
      { group: "Metadata & Media", key: "maxMediaProposalsPerToken", apiKey: "max_media_proposals_per_token", label: "Max Media Proposals Per Token", kind: "number", hint: "Open proposals per token; 0 disables proposals" },
      { group: "Metadata & Media", key: "maxMediaVersionsPerToken", apiKey: "max_media_versions_per_token", label: "Max Media Versions Per Token", kind: "number" },
      { group: "Nesting & Crafting", key: "maxNestDepth", apiKey: "max_nest_depth", label: "Max Nest Depth", kind: "number", hint: "Levels a nested tree may have below its root" },
      { group: "Nesting & Crafting", key: "maxNestedTokens", apiKey: "max_nested_tokens", label: "Max Nested Tokens", kind: "number", hint: "Tokens a nested tree may hold under its root" },
      { group: "Nesting & Crafting", key: "maxCraftRecipesPerClass", apiKey: "max_craft_recipes_per_class", label: "Max Craft Recipes Per Class", kind: "number" },
    ],
  },
  service: {
    label: "Service",
    paramPath: "/sparkdream/service/v1/params",
    responseKey: "params",
    typeUrl: "/sparkdream.service.v1.MsgUpdateParams",
    generic: async () => {
      const { MsgUpdateParams } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/service/v1/tx");
      const { Params } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/service/v1/params");
      return { MsgUpdateParams, Params };
    },
    fields: [
      { group: "Per-Type Defaults", key: "defaultUnbondingPeriodBlocks", apiKey: "default_unbonding_period_blocks", label: "Default Unbonding Period (blocks)", kind: "bigint" },
      { group: "Per-Type Defaults", key: "defaultUnilateralSlashCapBps", apiKey: "default_unilateral_slash_cap_bps", label: "Default Unilateral Slash Cap (bps)", kind: "number", hint: "Cap per slash; 500 = 5%" },
      { group: "Per-Type Defaults", key: "defaultTier1WindowBlocks", apiKey: "default_tier1_window_blocks", label: "Default Tier-1 Window (blocks)", kind: "bigint", hint: "Rolling window for the aggregate cap" },
      { group: "Per-Type Defaults", key: "defaultTier1AggregateCapBps", apiKey: "default_tier1_aggregate_cap_bps", label: "Default Tier-1 Aggregate Cap (bps)", kind: "number", hint: "Cumulative slash cap within the window; 1500 = 15%" },
      { group: "Per-Type Defaults", key: "defaultTier1CooldownBlocks", apiKey: "default_tier1_cooldown_blocks", label: "Default Tier-1 Cooldown (blocks)", kind: "bigint", hint: "Minimum interval between tier-1 slashes of one operator" },
      { group: "Per-Type Defaults", key: "defaultUnderfundedGraceBlocks", apiKey: "default_underfunded_grace_blocks", label: "Default Underfunded Grace (blocks)", kind: "bigint", hint: "Time to top up before a forced unbond" },
      { group: "Reports", key: "reportContestWindowBlocks", apiKey: "report_contest_window_blocks", label: "Report Contest Window (blocks)", kind: "bigint", hint: "Window to contest a tier-1 slash; also the escrow release delay" },
      { group: "Reports", key: "maxPendingBlocks", apiKey: "max_pending_blocks", label: "Max Pending (blocks)", kind: "bigint", hint: "Pending reports are dismissed after this long" },
      { group: "Reports", key: "maxEscalatedBlocks", apiKey: "max_escalated_blocks", label: "Max Escalated (blocks)", kind: "bigint", hint: "Must be greater than max pending" },
      { group: "Reports", key: "reportRefileCooldownBlocks", apiKey: "report_refile_cooldown_blocks", label: "Report Refile Cooldown (blocks)", kind: "bigint", hint: "Must be at least max pending" },
      { group: "Reports", key: "reportDepositAmount", apiKey: "report_deposit_amount", label: "Report Deposit", kind: "amount" },
      { group: "Reporters", key: "minReporterTrustLevel", apiKey: "min_reporter_trust_level", label: "Min Reporter Trust Level", kind: "string", hint: "Enum name, e.g. TRUST_LEVEL_ESTABLISHED" },
      { group: "Reporters", key: "maxReportsPerReporterPerOperatorPerWindow", apiKey: "max_reports_per_reporter_per_operator_per_window", label: "Max Reports Per Reporter Per Operator", kind: "number", hint: "Within the rate limit window below" },
      { group: "Reporters", key: "reporterRateLimitWindowBlocks", apiKey: "reporter_rate_limit_window_blocks", label: "Reporter Rate Limit Window (blocks)", kind: "bigint" },
      { group: "System Reports", key: "maxSystemReportsPerCallerPerWindow", apiKey: "max_system_reports_per_caller_per_window", label: "Max System Reports Per Caller", kind: "number", hint: "Per calling module, within the window below" },
      { group: "System Reports", key: "rateLimitWindowBlocks", apiKey: "rate_limit_window_blocks", label: "System Report Window (blocks)", kind: "bigint" },
      { group: "Limits", key: "endblockerSweepLimit", apiKey: "endblocker_sweep_limit", label: "EndBlocker Sweep Limit", kind: "number", hint: "Records processed per queue per block" },
      { group: "Limits", key: "maxMetadataBytes", apiKey: "max_metadata_bytes", label: "Max Metadata Bytes", kind: "number", hint: "Hard cap 65536" },
      { group: "Limits", key: "maxReasonBytes", apiKey: "max_reason_bytes", label: "Max Reason Bytes", kind: "number", hint: "Hard cap 4096" },
      { group: "Limits", key: "maxActiveOperatorsPerAddress", apiKey: "max_active_operators_per_address", label: "Max Active Operators Per Address", kind: "number" },
      { group: "Reputation & Queries", key: "reputationGrantPerBondBlock", apiKey: "reputation_grant_per_bond_block", label: "Reputation Grant Per Bond Block", kind: "dec", hint: "Reputation accrued per SPARK-block of active bond" },
      { group: "Reputation & Queries", key: "defaultPaginationLimit", apiKey: "default_pagination_limit", label: "Default Pagination Limit", kind: "number" },
      { group: "Reputation & Queries", key: "maxPaginationLimit", apiKey: "max_pagination_limit", label: "Max Pagination Limit", kind: "number", hint: "Absolute cap 10000" },
    ],
  },
  storage: {
    label: "Storage",
    paramPath: "/sparkdream/storage/v1/params",
    responseKey: "params",
    typeUrl: "/sparkdream.storage.v1.MsgUpdateParams",
    generic: async () => {
      const { MsgUpdateParams } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/storage/v1/tx");
      const { Params } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/storage/v1/params");
      return { MsgUpdateParams, Params };
    },
    fields: [
      { group: "Requests", key: "enabled", apiKey: "enabled", label: "Enabled", kind: "boolean", hint: "Off refuses new requests and nothing else" },
      { group: "Requests", key: "minRequesterTrustLevel", apiKey: "min_requester_trust_level", label: "Min Requester Trust Level", kind: "number", hint: "Trust level (0-4)" },
      { group: "Requests", key: "requestFee", apiKey: "request_fee", label: "Request Fee", kind: "amount", hint: "Burned per request, added source and non-requester dispute" },
      { group: "Windows", key: "requestTtlBlocks", apiKey: "request_ttl_blocks", label: "Request TTL (blocks)", kind: "bigint", hint: "A pending request expires this long after it opens" },
      { group: "Windows", key: "claimWindowBlocks", apiKey: "claim_window_blocks", label: "Claim Window (blocks)", kind: "bigint", hint: "How long a claim is exclusive" },
      { group: "Windows", key: "settleWindowBlocks", apiKey: "settle_window_blocks", label: "Settle Window (blocks)", kind: "bigint", hint: "From completion to settlement" },
      { group: "Windows", key: "disputeWindowBlocks", apiKey: "dispute_window_blocks", label: "Dispute Window (blocks)", kind: "bigint", hint: "How long a dispute holds settlement" },
      { group: "Windows", key: "flagHoldBlocks", apiKey: "flag_hold_blocks", label: "Flag Hold (blocks)", kind: "bigint", hint: "How long a flagged request's fee is held before it burns" },
      { group: "Windows", key: "minUnreachableBlocks", apiKey: "min_unreachable_blocks", label: "Min Unreachable (blocks)", kind: "bigint", hint: "Earliest unreachable decline after the newest source" },
      { group: "Windows", key: "terminalRetentionBlocks", apiKey: "terminal_retention_blocks", label: "Terminal Retention (blocks)", kind: "bigint", hint: "How long a closed request is kept" },
      { group: "Windows", key: "counterWindowBlocks", apiKey: "counter_window_blocks", label: "Counter Window (blocks)", kind: "bigint", hint: "Window for the per-window caps below" },
      { group: "Windows", key: "deadlineRetryBlocks", apiKey: "deadline_retry_blocks", label: "Deadline Retry (blocks)", kind: "bigint", hint: "When a failed timer is tried again" },
      { group: "Limits", key: "maxSourcesPerRequest", apiKey: "max_sources_per_request", label: "Max Sources Per Request", kind: "number" },
      { group: "Limits", key: "maxAttestationsPerCompletion", apiKey: "max_attestations_per_completion", label: "Max Attestations Per Completion", kind: "number" },
      { group: "Limits", key: "maxOperatorsPerBackend", apiKey: "max_operators_per_backend", label: "Max Operators Per Backend", kind: "number" },
      { group: "Limits", key: "maxApprovedScanners", apiKey: "max_approved_scanners", label: "Max Approved Scanners", kind: "number" },
      { group: "Limits", key: "maxOpenClaimsPerOperator", apiKey: "max_open_claims_per_operator", label: "Max Open Claims Per Operator", kind: "number" },
      { group: "Limits", key: "maxOpenRequestsPerRequester", apiKey: "max_open_requests_per_requester", label: "Max Open Requests Per Requester", kind: "number" },
      { group: "Limits", key: "maxBarredPerRequest", apiKey: "max_barred_per_request", label: "Max Barred Per Request", kind: "number" },
      { group: "Limits", key: "maxFlagsPerHash", apiKey: "max_flags_per_hash", label: "Max Flags Per Hash", kind: "number" },
      { group: "Limits", key: "maxHashesPerUnflag", apiKey: "max_hashes_per_unflag", label: "Max Hashes Per Unflag", kind: "number" },
      { group: "Limits", key: "maxUrlBytes", apiKey: "max_url_bytes", label: "Max URL Bytes", kind: "number" },
      { group: "Limits", key: "maxReasonBytes", apiKey: "max_reason_bytes", label: "Max Reason Bytes", kind: "number" },
      { group: "Limits", key: "maxDeadlinesPerBlock", apiKey: "max_deadlines_per_block", label: "Max Deadlines Per Block", kind: "number" },
      { group: "Per-Window Caps", key: "maxLapsesPerWindow", apiKey: "max_lapses_per_window", label: "Max Lapses", kind: "number" },
      { group: "Per-Window Caps", key: "maxMismatchDeclinesPerOperatorPerWindow", apiKey: "max_mismatch_declines_per_operator_per_window", label: "Max Mismatch Declines Per Operator", kind: "number" },
      { group: "Per-Window Caps", key: "maxUnreachableDeclinesPerOperatorPerWindow", apiKey: "max_unreachable_declines_per_operator_per_window", label: "Max Unreachable Declines Per Operator", kind: "number" },
      { group: "Per-Window Caps", key: "maxCompletionsPerOperatorPerWindow", apiKey: "max_completions_per_operator_per_window", label: "Max Completions Per Operator", kind: "number" },
      { group: "Per-Window Caps", key: "maxFlagsPerScannerPerWindow", apiKey: "max_flags_per_scanner_per_window", label: "Max Flags Per Scanner", kind: "number" },
    ],
  },
  rep: {
    label: "Rep",
    paramPath: "/sparkdream/rep/v1/params",
    responseKey: "params",
    typeUrl: "/sparkdream.rep.v1.MsgUpdateParams",
    generic: async () => {
      const { MsgUpdateParams } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/rep/v1/tx");
      const { Params } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/rep/v1/params");
      return { MsgUpdateParams, Params };
    },
    // ~90 params total. The generic path round-trips unedited fields from
    // the LCD response unchanged (including the 4 TierConfig sub-messages
    // and the TrustLevelConfig), so any subset of fields here is safe. We
    // expose the full tunable surface and group by the comment sections
    // from x/rep/types/params.proto so the form stays scannable.
    //
    // DREAM amounts (math.Int) and reputation/share/rate values
    // (math.LegacyDec) are wire-strings — `kind: "int"` / `kind: "dec"` —
    // so the encoder passes them through without any micro-denom math.
    // DREAM in x/rep is whole-token, not micro-DREAM.
    fields: [
      // Time
      { group: "Time", key: "epochBlocks", apiKey: "epoch_blocks", label: "Epoch (blocks)", kind: "bigint" },
      { group: "Time", key: "seasonDurationEpochs", apiKey: "season_duration_epochs", label: "Season Duration (epochs)", kind: "bigint" },

      // DREAM economics
      { group: "DREAM Economics", key: "unstakedDecayRate", apiKey: "unstaked_decay_rate", label: "Unstaked Decay Rate (per epoch)", kind: "dec", hint: "0.002 ≈ 0.2% per epoch (~73% annualized)" },
      { group: "DREAM Economics", key: "transferTaxRate", apiKey: "transfer_tax_rate", label: "Transfer Tax Rate", kind: "dec" },
      { group: "DREAM Economics", key: "maxTipAmount", apiKey: "max_tip_amount", label: "Max Tip Amount", kind: "dream" },
      // Chain commit b9da52e: tips capped by amount per sender (was a count),
      // gifts by a lifetime total per invitee (was per gift + per epoch + a
      // cooldown), and a recipient-side cap on tips + initiative bounty payouts.
      { group: "DREAM Economics", key: "maxTipsSentPerEpoch", apiKey: "max_tips_sent_per_epoch", label: "Max Tips Sent / Epoch", kind: "dream", hint: "Total DREAM one sender may tip per epoch" },
      { group: "DREAM Economics", key: "maxGiftPerInvitee", apiKey: "max_gift_per_invitee", label: "Max Gift / Invitee", kind: "dream", hint: "Lifetime total a sender may gift each of their own invitees" },
      { group: "DREAM Economics", key: "maxTransferReceivedPerEpoch", apiKey: "max_transfer_received_per_epoch", label: "Max Transfer Received / Epoch", kind: "dream", hint: "DREAM one member may take in through tips and initiative bounty payouts per epoch. Gifts excluded" },
      { group: "DREAM Economics", key: "maxTransferReceivedPerSeason", apiKey: "max_transfer_received_per_season", label: "Max Transfer Received / Season", kind: "dream", hint: "Season-scale counterpart of the epoch receive cap" },
      { group: "DREAM Economics", key: "giftOnlyToInvitees", apiKey: "gift_only_to_invitees", label: "Gift Only To Invitees", kind: "boolean" },

      // Initiative rewards
      { group: "Initiative Rewards", key: "completerShare", apiKey: "completer_share", label: "Completer Share", kind: "dec" },
      { group: "Initiative Rewards", key: "treasuryShare", apiKey: "treasury_share", label: "Treasury Share", kind: "dec" },
      { group: "Initiative Rewards", key: "maxMemberInitiativeRewardShare", apiKey: "max_member_initiative_reward_share", label: "Max Member Initiative Reward Share", kind: "dec", hint: "Share of the season's initiative mint cap one member's completions may take; 0 = no cap" },

      // Initiative tiers — TierConfig nested messages reached via dot-path.
      { group: "Apprentice Tier", key: "apprenticeTier.maxBudget", apiKey: "apprentice_tier.max_budget", label: "Max Budget", kind: "dream" },
      { group: "Apprentice Tier", key: "apprenticeTier.minReputation", apiKey: "apprentice_tier.min_reputation", label: "Min Reputation", kind: "dec" },
      { group: "Apprentice Tier", key: "apprenticeTier.reputationCap", apiKey: "apprentice_tier.reputation_cap", label: "Reputation Cap", kind: "dec" },
      { group: "Apprentice Tier", key: "apprenticeTier.rewardMultiplier", apiKey: "apprentice_tier.reward_multiplier", label: "Reward Multiplier", kind: "dec" },
      { group: "Apprentice Tier", key: "apprenticeTier.maxSpark", apiKey: "apprentice_tier.max_spark", label: "Max SPARK", kind: "amount", hint: "Treasury SPARK (reserved from the project plus group-sponsored) one initiative may carry; 0 = none" },

      { group: "Standard Tier", key: "standardTier.maxBudget", apiKey: "standard_tier.max_budget", label: "Max Budget", kind: "dream" },
      { group: "Standard Tier", key: "standardTier.minReputation", apiKey: "standard_tier.min_reputation", label: "Min Reputation", kind: "dec" },
      { group: "Standard Tier", key: "standardTier.reputationCap", apiKey: "standard_tier.reputation_cap", label: "Reputation Cap", kind: "dec" },
      { group: "Standard Tier", key: "standardTier.rewardMultiplier", apiKey: "standard_tier.reward_multiplier", label: "Reward Multiplier", kind: "dec" },
      { group: "Standard Tier", key: "standardTier.maxSpark", apiKey: "standard_tier.max_spark", label: "Max SPARK", kind: "amount", hint: "Treasury SPARK (reserved from the project plus group-sponsored) one initiative may carry; 0 = none" },

      { group: "Expert Tier", key: "expertTier.maxBudget", apiKey: "expert_tier.max_budget", label: "Max Budget", kind: "dream" },
      { group: "Expert Tier", key: "expertTier.minReputation", apiKey: "expert_tier.min_reputation", label: "Min Reputation", kind: "dec" },
      { group: "Expert Tier", key: "expertTier.reputationCap", apiKey: "expert_tier.reputation_cap", label: "Reputation Cap", kind: "dec" },
      { group: "Expert Tier", key: "expertTier.rewardMultiplier", apiKey: "expert_tier.reward_multiplier", label: "Reward Multiplier", kind: "dec" },
      { group: "Expert Tier", key: "expertTier.maxSpark", apiKey: "expert_tier.max_spark", label: "Max SPARK", kind: "amount", hint: "Treasury SPARK (reserved from the project plus group-sponsored) one initiative may carry; 0 = none" },

      { group: "Epic Tier", key: "epicTier.maxBudget", apiKey: "epic_tier.max_budget", label: "Max Budget", kind: "dream" },
      { group: "Epic Tier", key: "epicTier.minReputation", apiKey: "epic_tier.min_reputation", label: "Min Reputation", kind: "dec" },
      { group: "Epic Tier", key: "epicTier.reputationCap", apiKey: "epic_tier.reputation_cap", label: "Reputation Cap", kind: "dec" },
      { group: "Epic Tier", key: "epicTier.rewardMultiplier", apiKey: "epic_tier.reward_multiplier", label: "Reward Multiplier", kind: "dec" },
      { group: "Epic Tier", key: "epicTier.maxSpark", apiKey: "epic_tier.max_spark", label: "Max SPARK", kind: "amount", hint: "Treasury SPARK (reserved from the project plus group-sponsored) one initiative may carry; 0 = none" },

      // Conviction
      { group: "Conviction", key: "convictionHalfLifeEpochs", apiKey: "conviction_half_life_epochs", label: "Conviction Half-Life (epochs)", kind: "bigint" },
      { group: "Conviction", key: "externalConvictionRatio", apiKey: "external_conviction_ratio", label: "External Conviction Ratio", kind: "dec", hint: "Fraction of the threshold that must come from members unaffiliated with the work. Divided by the per-member cap, it is the minimum number of distinct stakers" },
      { group: "Conviction", key: "convictionPerDream", apiKey: "conviction_per_dream", label: "Conviction Per DREAM", kind: "dec" },
      { group: "Conviction", key: "newMemberExternalConvictionWeight", apiKey: "new_member_external_conviction_weight", label: "NEW Member External Conviction Weight", kind: "dec", hint: "Scales what a NEW staker adds to external conviction, in (0, 1]" },
      { group: "Conviction", key: "provisionalMemberExternalConvictionWeight", apiKey: "provisional_member_external_conviction_weight", label: "PROVISIONAL Member External Conviction Weight", kind: "dec", hint: "At least the NEW weight; ESTABLISHED and above count in full" },
      { group: "Conviction", key: "sparkConvictionWeight", apiKey: "spark_conviction_weight", label: "SPARK Conviction Weight", kind: "dec", hint: "DREAM-equivalent per SPARK when sizing required conviction; 0 disables SPARK scaling" },

      // Review periods
      { group: "Review Periods", key: "defaultReviewPeriodEpochs", apiKey: "default_review_period_epochs", label: "Default Review Period (epochs)", kind: "bigint" },
      { group: "Review Periods", key: "defaultChallengePeriodEpochs", apiKey: "default_challenge_period_epochs", label: "Default Challenge Period (epochs)", kind: "bigint" },

      // Invitations
      { group: "Invitations", key: "minInvitationStake", apiKey: "min_invitation_stake", label: "Min Invitation Stake", kind: "dream" },
      { group: "Invitations", key: "invitationAccountabilityEpochs", apiKey: "invitation_accountability_epochs", label: "Invitation Accountability (epochs)", kind: "bigint" },
      { group: "Invitations", key: "referralRewardRate", apiKey: "referral_reward_rate", label: "Referral Reward Rate", kind: "dec" },
      { group: "Invitations", key: "invitationCostMultiplier", apiKey: "invitation_cost_multiplier", label: "Invitation Cost Multiplier", kind: "dec" },
      { group: "Invitations", key: "invitationStakeBurnRate", apiKey: "invitation_stake_burn_rate", label: "Invitation Stake Burn Rate", kind: "dec", hint: "Fraction of the held stake burned when the accountability window closes with the invitee neither proven nor zeroed (e.g. 0.15)" },
      { group: "Invitations", key: "invitationAcceptanceEpochs", apiKey: "invitation_acceptance_epochs", label: "Invitation Acceptance (epochs)", kind: "bigint", hint: "How long a pending invitation stays open before it expires and the inviter's stake unlocks. 0 = never expires" },

      // Trust levels — TrustLevelConfig nested messages reached via dot-path.
      { group: "Trust Levels", key: "trustLevelConfig.provisionalMinRep", apiKey: "trust_level_config.provisional_min_rep", label: "PROVISIONAL Min Rep", kind: "dec" },
      { group: "Trust Levels", key: "trustLevelConfig.provisionalMinInterims", apiKey: "trust_level_config.provisional_min_interims", label: "PROVISIONAL Min Interims", kind: "number" },
      { group: "Trust Levels", key: "trustLevelConfig.establishedMinRep", apiKey: "trust_level_config.established_min_rep", label: "ESTABLISHED Min Rep", kind: "dec" },
      { group: "Trust Levels", key: "trustLevelConfig.establishedMinInterims", apiKey: "trust_level_config.established_min_interims", label: "ESTABLISHED Min Interims", kind: "number" },
      { group: "Trust Levels", key: "trustLevelConfig.trustedMinRep", apiKey: "trust_level_config.trusted_min_rep", label: "TRUSTED Min Rep", kind: "dec" },
      { group: "Trust Levels", key: "trustLevelConfig.trustedMinSeasons", apiKey: "trust_level_config.trusted_min_seasons", label: "TRUSTED Min Seasons", kind: "number" },
      { group: "Trust Levels", key: "trustLevelConfig.coreMinRep", apiKey: "trust_level_config.core_min_rep", label: "CORE Min Rep", kind: "dec" },
      { group: "Trust Levels", key: "trustLevelConfig.coreMinSeasons", apiKey: "trust_level_config.core_min_seasons", label: "CORE Min Seasons", kind: "number" },
      { group: "Trust Levels", key: "trustLevelConfig.newInvitationCredits", apiKey: "trust_level_config.new_invitation_credits", label: "NEW Invitation Credits", kind: "number", hint: "0 — NEW cannot invite" },
      { group: "Trust Levels", key: "trustLevelConfig.provisionalInvitationCredits", apiKey: "trust_level_config.provisional_invitation_credits", label: "PROVISIONAL Invitation Credits", kind: "number" },
      { group: "Trust Levels", key: "trustLevelConfig.establishedInvitationCredits", apiKey: "trust_level_config.established_invitation_credits", label: "ESTABLISHED Invitation Credits", kind: "number" },
      { group: "Trust Levels", key: "trustLevelConfig.trustedInvitationCredits", apiKey: "trust_level_config.trusted_invitation_credits", label: "TRUSTED Invitation Credits", kind: "number" },
      { group: "Trust Levels", key: "trustLevelConfig.coreInvitationCredits", apiKey: "trust_level_config.core_invitation_credits", label: "CORE Invitation Credits", kind: "number" },
      { group: "Trust Levels", key: "establishedMinReviewedInitiatives", apiKey: "established_min_reviewed_initiatives", label: "ESTABLISHED Min Reviewed Initiatives", kind: "number", hint: "Completed interims plus reviewed or externally assigned initiatives needed for ESTABLISHED; 0 disables" },

      // Challenges
      { group: "Challenges", key: "minChallengeStake", apiKey: "min_challenge_stake", label: "Min Challenge Stake", kind: "dream" },
      { group: "Challenges", key: "challengerRewardRate", apiKey: "challenger_reward_rate", label: "Challenger Reward Rate", kind: "dec" },
      { group: "Challenges", key: "jurySize", apiKey: "jury_size", label: "Jury Size", kind: "number" },
      { group: "Challenges", key: "jurySuperMajority", apiKey: "jury_super_majority", label: "Jury Super Majority", kind: "dec" },
      { group: "Challenges", key: "minJurorReputation", apiKey: "min_juror_reputation", label: "Min Juror Reputation", kind: "dec" },
      { group: "Challenges", key: "challengeResponseDeadlineEpochs", apiKey: "challenge_response_deadline_epochs", label: "Challenge Response Deadline (epochs)", kind: "bigint" },

      // Interim compensation
      { group: "Interim Compensation", key: "simpleComplexityBudget", apiKey: "simple_complexity_budget", label: "Simple Complexity Budget", kind: "dream" },
      { group: "Interim Compensation", key: "standardComplexityBudget", apiKey: "standard_complexity_budget", label: "Standard Complexity Budget", kind: "dream" },
      { group: "Interim Compensation", key: "complexComplexityBudget", apiKey: "complex_complexity_budget", label: "Complex Complexity Budget", kind: "dream" },
      { group: "Interim Compensation", key: "expertComplexityBudget", apiKey: "expert_complexity_budget", label: "Expert Complexity Budget", kind: "dream" },
      { group: "Interim Compensation", key: "soloExpertBonusRate", apiKey: "solo_expert_bonus_rate", label: "Solo Expert Bonus Rate", kind: "dec" },
      { group: "Interim Compensation", key: "interimDeadlineEpochs", apiKey: "interim_deadline_epochs", label: "Interim Deadline (epochs)", kind: "bigint" },
      { group: "Interim Compensation", key: "maxInterimRewardsPerSeason", apiKey: "max_interim_rewards_per_season", label: "Max Interim Rewards / Season", kind: "dream", hint: "Season cap on DREAM minted for interim work. Interims are self-assigned and self-completed, so the per-member active cap alone does not bound the total" },

      // Rate limits
      { group: "Rate Limits", key: "maxActiveInitiativesPerMember", apiKey: "max_active_initiatives_per_member", label: "Max Active Initiatives / Member", kind: "number", hint: "0 = unbounded" },
      { group: "Rate Limits", key: "maxActiveInterimsPerMember", apiKey: "max_active_interims_per_member", label: "Max Active Interims / Member", kind: "number", hint: "0 = unbounded" },
      { group: "Rate Limits", key: "maxDreamMintPerEpoch", apiKey: "max_dream_mint_per_epoch", label: "Max DREAM Mint / Epoch", kind: "dream", hint: "0 = unbounded" },
      { group: "Rate Limits", key: "maxReputationGainPerEpoch", apiKey: "max_reputation_gain_per_epoch", label: "Max Reputation Gain / Epoch", kind: "dec" },

      // Slashing
      { group: "Slashing", key: "severeSlashPenalty", apiKey: "severe_slash_penalty", label: "Severe Slash Penalty", kind: "dec" },

      // Extended staking
      { group: "Extended Staking", key: "projectCompletionBonusRate", apiKey: "project_completion_bonus_rate", label: "Project Completion Bonus Rate", kind: "dec" },
      { group: "Extended Staking", key: "memberStakeRevenueShare", apiKey: "member_stake_revenue_share", label: "Member Stake Revenue Share", kind: "dec" },
      { group: "Extended Staking", key: "tagStakeRevenueShare", apiKey: "tag_stake_revenue_share", label: "Tag Stake Revenue Share", kind: "dec" },
      { group: "Extended Staking", key: "minStakeDurationSeconds", apiKey: "min_stake_duration_seconds", label: "Min Stake Duration (seconds)", kind: "bigint" },
      { group: "Extended Staking", key: "allowSelfMemberStake", apiKey: "allow_self_member_stake", label: "Allow Self Member Stake", kind: "boolean" },
      { group: "Extended Staking", key: "maxInitiativeStakePerMember", apiKey: "max_initiative_stake_per_member", label: "Max Initiative Stake / Member", kind: "dream", hint: "Anti-whale cap on single-initiative stake" },
      { group: "Extended Staking", key: "minStakeAmount", apiKey: "min_stake_amount", label: "Min Stake Amount", kind: "dream", hint: "Anti-dust floor on every stake; below it an epoch's yield truncates to zero" },

      // Content conviction staking
      { group: "Content Conviction", key: "contentConvictionHalfLifeEpochs", apiKey: "content_conviction_half_life_epochs", label: "Content Conviction Half-Life (epochs)", kind: "bigint" },
      { group: "Content Conviction", key: "maxContentStakePerMember", apiKey: "max_content_stake_per_member", label: "Max Content Stake / Member", kind: "dream" },
      { group: "Content Conviction", key: "maxTotalContentStakePerMember", apiKey: "max_total_content_stake_per_member", label: "Max Total Content Stake / Member", kind: "dream", hint: "Aggregate ceiling across every content stake a member holds, on top of the per-item cap. Content stakes neither decay nor earn, so without this they are a decay-free store of value. Must be >= the per-item cap" },
      { group: "Content Conviction", key: "maxAuthorBondPerContent", apiKey: "max_author_bond_per_content", label: "Max Author Bond / Content", kind: "dream" },
      { group: "Content Conviction", key: "authorBondSlashOnModeration", apiKey: "author_bond_slash_on_moderation", label: "Slash Author Bond on Moderation", kind: "boolean" },
      { group: "Content Conviction", key: "contentChallengeRewardShare", apiKey: "content_challenge_reward_share", label: "Content Challenge Reward Share", kind: "dec" },
      { group: "Content Conviction", key: "convictionPropagationRatio", apiKey: "conviction_propagation_ratio", label: "Conviction Propagation Ratio", kind: "dec" },
      // The cap and the two conviction ratios jointly set how many distinct
      // members an initiative needs: a gate at `ratio` takes
      // ceil(ratio / cap) stakers. Only the cap is council-tunable, so
      // Params.Validate holds it inside [1/3, 0.375) to stop an ops-only edit
      // retuning a floor governance set (chain commit 7ab3c3b).
      { group: "Content Conviction", key: "maxConvictionSharePerMember", apiKey: "max_conviction_share_per_member", label: "Max Conviction Share / Member", kind: "dec", hint: "At least 1/3 and under 0.375. Below that three stakers cannot cover the full threshold; at or above it two clear the self-assigned floor and that safeguard collapses" },

      // Tag anti-gaming
      { group: "Tags", key: "maxTagsPerInitiative", apiKey: "max_tags_per_initiative", label: "Max Tags / Initiative", kind: "number" },
      { group: "Tags", key: "tagCreationFee", apiKey: "tag_creation_fee", label: "Tag Creation Fee", kind: "dream" },
      { group: "Tags", key: "tagBudgetAwarderEpochCapBps", apiKey: "tag_budget_awarder_epoch_cap_bps", label: "Tag Budget Awarder Epoch Cap (bps)", kind: "bigint", hint: "Most one group member may award from one tag budget per epoch, in bps of the pool (0 = default 2500, max 10000)" },

      // Member key migration and recovery (chain v1.0.56). Params-only: no
      // committee can shorten these delays.
      { group: "Member Key Migration", key: "migrationEnabled", apiKey: "migration_enabled", label: "Migration Enabled", kind: "boolean" },
      { group: "Member Key Migration", key: "keyPathEnabled", apiKey: "key_path_enabled", label: "Key Path Enabled", kind: "boolean", hint: "Off if the account signature scheme is considered broken; recovery and council migrations keep working" },
      { group: "Member Key Migration", key: "keyMigrationDelay", apiKey: "key_migration_delay", label: "Key Migration Delay (seconds)", kind: "bigint" },
      { group: "Member Key Migration", key: "councilMigrationDelay", apiKey: "council_migration_delay", label: "Council Migration Delay (seconds)", kind: "bigint", hint: "Window in which the old address may object" },
      { group: "Member Key Migration", key: "recoveryMigrationDelay", apiKey: "recovery_migration_delay", label: "Recovery Migration Delay (seconds)", kind: "bigint" },
      { group: "Member Key Migration", key: "migrationAcceptWindow", apiKey: "migration_accept_window", label: "Migration Accept Window (seconds)", kind: "bigint" },
      { group: "Member Key Migration", key: "migrationCooldown", apiKey: "migration_cooldown", label: "Migration Cooldown (seconds)", kind: "bigint" },
      { group: "Member Key Migration", key: "keyMigrationWindow", apiKey: "key_migration_window", label: "Key Migration Window (seconds)", kind: "bigint", hint: "At least twice the migration cooldown" },
      { group: "Member Key Migration", key: "maxKeyMigrationsPerWindow", apiKey: "max_key_migrations_per_window", label: "Max Key Migrations / Window", kind: "number" },
      { group: "Member Key Migration", key: "migrationObjectionBond", apiKey: "migration_objection_bond", label: "Migration Objection Bond", kind: "amount" },
      { group: "Member Key Migration", key: "recoveryChangeDelay", apiKey: "recovery_change_delay", label: "Recovery Change Delay (seconds)", kind: "bigint" },
      { group: "Member Key Migration", key: "recoveryCommitDeposit", apiKey: "recovery_commit_deposit", label: "Recovery Commit Deposit", kind: "amount" },
      { group: "Member Key Migration", key: "recoveryCommitTtl", apiKey: "recovery_commit_ttl", label: "Recovery Commit TTL (seconds)", kind: "bigint" },
      { group: "Member Key Migration", key: "recoveryRevealMinBlocks", apiKey: "recovery_reveal_min_blocks", label: "Recovery Reveal Min Age (blocks)", kind: "bigint" },
      { group: "Member Key Migration", key: "zkKeyActivationDelay", apiKey: "zk_key_activation_delay", label: "ZK Key Activation Delay (epochs)", kind: "bigint", hint: "Must exceed every anonymous action window, council voting periods included" },

      // Reputation decay
      { group: "Reputation Decay", key: "reputationDecayRate", apiKey: "reputation_decay_rate", label: "Reputation Decay Rate (per epoch)", kind: "dec" },

      // Seasonal staking
      { group: "Seasonal Staking", key: "maxStakingRewardsPerSeason", apiKey: "max_staking_rewards_per_season", label: "Max Staking Rewards / Season", kind: "dream" },
      { group: "Seasonal Staking", key: "stakedDecayRate", apiKey: "staked_decay_rate", label: "Staked Decay Rate (per epoch)", kind: "dec" },
      { group: "Seasonal Staking", key: "newMemberDecayGraceEpochs", apiKey: "new_member_decay_grace_epochs", label: "New-Member Decay Grace (epochs)", kind: "bigint" },
      { group: "Seasonal Staking", key: "stakingRewardYieldPerEpoch", apiKey: "staking_reward_yield_per_epoch", label: "Staking Reward Yield / Epoch", kind: "dec", hint: "Cap on the epoch's reward slice as a yield on total staked. Keeps a dust-staked pool from handing the whole season budget to whoever happens to be staked" },
      { group: "Seasonal Staking", key: "stakingPoolMintShare", apiKey: "staking_pool_mint_share", label: "Staking Pool Mint Share", kind: "dec", hint: "Share of last season's non-staking mints that sizes the incoming season's staking budget" },
      { group: "Seasonal Staking", key: "stakingPoolCapBase", apiKey: "staking_pool_cap_base", label: "Staking Pool Cap Base", kind: "dream", hint: "Schedule anchor (the chain's genesis DREAM supply); the schedule ceiling is base × (season + 1) × cap rate" },
      { group: "Seasonal Staking", key: "stakingPoolCapRate", apiKey: "staking_pool_cap_rate", label: "Staking Pool Cap Rate", kind: "dec", hint: "Schedule rate per season elapsed; bounds the pool's growth even on a mint spike" },

      // Treasury
      { group: "Treasury", key: "maxTreasuryBalance", apiKey: "max_treasury_balance", label: "Max Treasury Balance", kind: "dream" },
      { group: "Treasury", key: "treasuryFundsInterims", apiKey: "treasury_funds_interims", label: "Treasury Funds Interims", kind: "boolean" },
      { group: "Treasury", key: "treasuryFundsRetroPgf", apiKey: "treasury_funds_retro_pgf", label: "Treasury Funds Retro PGF", kind: "boolean" },

      // Project caps
      { group: "Project Caps", key: "maxInitiativeRewardsPerSeason", apiKey: "max_initiative_rewards_per_season", label: "Max Initiative Rewards / Season", kind: "dream" },
      { group: "Project Caps", key: "largeProjectBudgetThreshold", apiKey: "large_project_budget_threshold", label: "Large Project Budget Threshold", kind: "dream", hint: "Above this, council proposal approval is required" },
      // Chain v1.0.57. Governance only.
      { group: "Project Caps", key: "budgetReviewThreshold", apiKey: "budget_review_threshold", label: "Budget Review Threshold", kind: "dream", hint: "At or above this requested budget a project proposal opens a budget review (complex) interim instead of a project approval one" },
      { group: "Project Caps", key: "maxProposedProjectsPerCreator", apiKey: "max_proposed_projects_per_creator", label: "Max Proposed Projects / Creator", kind: "number", hint: "Budget-backed proposals one member (across aliases) may hold in PROPOSED at once" },
      { group: "Project Caps", key: "maxProjectRequestedBudget", apiKey: "max_project_requested_budget", label: "Max Project Requested Budget", kind: "dream" },
      { group: "Project Caps", key: "maxProjectRequestedSpark", apiKey: "max_project_requested_spark", label: "Max Project Requested", kind: "amount" },
      { group: "Project Caps", key: "proposedProjectExpiryBlocks", apiKey: "proposed_project_expiry_blocks", label: "Proposed Project Expiry (blocks)", kind: "bigint" },

      // Self-assignment safeguards
      { group: "Self-Assignment", key: "selfAssignedBondRate", apiKey: "self_assigned_bond_rate", label: "Self-Assigned Bond Rate", kind: "dec", hint: "Fraction of budget locked as bond when the assignee authored the initiative or its project; 0 disables" },
      { group: "Self-Assignment", key: "selfAssignedExternalConvictionRatio", apiKey: "self_assigned_external_conviction_ratio", label: "Self-Assigned External Conviction Ratio", kind: "dec", hint: ">= External Conviction Ratio and <= 1. Set above it, this must demand more distinct stakers than ordinary work at the current per-member cap, or the msg is rejected" },
      { group: "Self-Assignment", key: "selfAssignedChallengeMultiplier", apiKey: "self_assigned_challenge_multiplier", label: "Self-Assigned Challenge Multiplier", kind: "bigint", hint: "Challenge window multiplier for self-assigned initiatives; >= 1" },
      { group: "Self-Assignment", key: "permissionlessSelfAssignedBondRate", apiKey: "permissionless_self_assigned_bond_rate", label: "Permissionless Self-Assigned Bond Rate", kind: "dec", hint: "Higher than the funded rate: permissionless work mints DREAM nobody approved" },

      // Permissionless creation
      { group: "Permissionless", key: "projectCreationFee", apiKey: "project_creation_fee", label: "Project Creation Fee", kind: "dream" },
      { group: "Permissionless", key: "initiativeCreationFeeApprentice", apiKey: "initiative_creation_fee_apprentice", label: "Initiative Creation Fee (Apprentice)", kind: "dream" },
      { group: "Permissionless", key: "initiativeCreationFeeStandard", apiKey: "initiative_creation_fee_standard", label: "Initiative Creation Fee (Standard)", kind: "dream" },
      { group: "Permissionless", key: "permissionlessMinTrustLevel", apiKey: "permissionless_min_trust_level", label: "Permissionless Min Trust Level", kind: "number", hint: "2 = ESTABLISHED" },
      { group: "Permissionless", key: "permissionlessMaxTier", apiKey: "permissionless_max_tier", label: "Permissionless Max Tier", kind: "number", hint: "1 = STANDARD" },

      // Sentinel rewards
      { group: "Sentinel Rewards", key: "maxSentinelRewardPool", apiKey: "max_sentinel_reward_pool", label: "Max Sentinel Reward Pool", kind: "amount" },
      { group: "Sentinel Rewards", key: "sentinelRewardPoolOverflowBurnRatio", apiKey: "sentinel_reward_pool_overflow_burn_ratio", label: "Sentinel Pool Overflow Burn Ratio", kind: "dec" },
      { group: "Sentinel Rewards", key: "sentinelRewardEpochBlocks", apiKey: "sentinel_reward_epoch_blocks", label: "Sentinel Reward Epoch (blocks)", kind: "bigint" },
      { group: "Sentinel Rewards", key: "minSentinelAccuracy", apiKey: "min_sentinel_accuracy", label: "Min Sentinel Accuracy", kind: "dec" },
      { group: "Sentinel Rewards", key: "minAppealsForAccuracy", apiKey: "min_appeals_for_accuracy", label: "Min Appeals For Accuracy", kind: "bigint" },
      { group: "Sentinel Rewards", key: "sentinelAccuracyWindowEpochs", apiKey: "sentinel_accuracy_window_epochs", label: "Sentinel Accuracy Window (epochs)", kind: "bigint", hint: "Rolling window over which reward accuracy is measured. Recent overturns move the ratio; inactivity ages a sentinel out" },
      { group: "Sentinel Rewards", key: "minEpochActivityForReward", apiKey: "min_epoch_activity_for_reward", label: "Min Epoch Activity For Reward", kind: "bigint" },
      { group: "Sentinel Rewards", key: "minAppealRate", apiKey: "min_appeal_rate", label: "Min Appeal Rate", kind: "dec" },

      // Curator rewards. Same shape and cadence as the sentinel pool and sized
      // to match it, but kept as separate params so neither role can be
      // retuned by the other's bar (chain commit 32f2cee).
      { group: "Curator Rewards", key: "maxCuratorRewardPool", apiKey: "max_curator_reward_pool", label: "Max Curator Reward Pool", kind: "amount" },
      { group: "Curator Rewards", key: "curatorRewardPoolOverflowBurnRatio", apiKey: "curator_reward_pool_overflow_burn_ratio", label: "Curator Pool Overflow Burn Ratio", kind: "dec" },
      { group: "Curator Rewards", key: "curatorRewardEpochBlocks", apiKey: "curator_reward_epoch_blocks", label: "Curator Reward Epoch (blocks)", kind: "bigint" },
      { group: "Curator Rewards", key: "minCuratorAccuracy", apiKey: "min_curator_accuracy", label: "Min Curator Accuracy", kind: "dec" },
      { group: "Curator Rewards", key: "curatorAccuracyWindowEpochs", apiKey: "curator_accuracy_window_epochs", label: "Curator Accuracy Window (epochs)", kind: "bigint" },

      // Reviewer rewards. The DREAM review fee pays for the act of reviewing;
      // this SPARK pool pays for reviewing well, gated on windowed accuracy.
      { group: "Reviewer Rewards", key: "maxReviewerRewardPool", apiKey: "max_reviewer_reward_pool", label: "Max Reviewer Reward Pool", kind: "amount" },
      { group: "Reviewer Rewards", key: "reviewerRewardPoolOverflowBurnRatio", apiKey: "reviewer_reward_pool_overflow_burn_ratio", label: "Reviewer Pool Overflow Burn Ratio", kind: "dec" },
      { group: "Reviewer Rewards", key: "reviewerRewardEpochBlocks", apiKey: "reviewer_reward_epoch_blocks", label: "Reviewer Reward Epoch (blocks)", kind: "bigint" },
      { group: "Reviewer Rewards", key: "minReviewerAccuracy", apiKey: "min_reviewer_accuracy", label: "Min Reviewer Accuracy", kind: "dec" },
      { group: "Reviewer Rewards", key: "reviewerAccuracyWindowEpochs", apiKey: "reviewer_accuracy_window_epochs", label: "Reviewer Accuracy Window (epochs)", kind: "bigint" },

      // Reviewer bonded-role policy (chain commit f853356). Before this, the
      // reviewer was the one bonded role no module owned, so its BondedRoleConfig
      // was reachable only by editing genesis. These params are now the source
      // of truth and are written through to rep's enforcement state, the same
      // way x/forum owns the sentinel's and x/collect the curator's.
      //
      // The bond floor is a low barrier to entry, not a measure of what a bad
      // verdict costs: per-verdict exposure is the reserve above, which scales
      // with the initiative's budget. Reviewers scale up by bonding more.
      { group: "Reviewers", key: "minReviewerBond", apiKey: "min_reviewer_bond", label: "Min Reviewer Bond", kind: "dream", hint: "Entry floor only. Per-verdict liability is the bond reserve rate against the budget" },
      { group: "Reviewers", key: "reviewerDemotionThreshold", apiKey: "reviewer_demotion_threshold", label: "Reviewer Demotion Threshold", kind: "dream", hint: "Free bond below which a reviewer is demoted out of the role. Conventionally half the floor" },
      { group: "Reviewers", key: "minReviewerTrustLevel", apiKey: "min_reviewer_trust_level", label: "Min Reviewer Trust Level", kind: "string", hint: "Required: an empty value skips the trust check entirely, opening the one role whose approvals mint DREAM" },
      { group: "Reviewers", key: "minReviewerRepTier", apiKey: "min_reviewer_rep_tier", label: "Min Reviewer Rep Tier", kind: "bigint" },
      { group: "Reviewers", key: "minReviewerAgeBlocks", apiKey: "min_reviewer_age_blocks", label: "Min Reviewer Age (blocks)", kind: "bigint" },
      { group: "Reviewers", key: "reviewerDemotionCooldown", apiKey: "reviewer_demotion_cooldown", label: "Reviewer Demotion Cooldown (blocks)", kind: "bigint" },
      { group: "Reviewers", key: "reviewerUnbondCooldown", apiKey: "reviewer_unbond_cooldown", label: "Reviewer Unbond Cooldown (blocks)", kind: "bigint", hint: "Bond stays slashable this long after an unbond request, so open verdicts can still be charged" },
      { group: "Reviewers", key: "maxReviewerBond", apiKey: "max_reviewer_bond", label: "Max Reviewer Bond", kind: "dream", hint: "Most DREAM one reviewer may keep bonded; 0 = no cap, otherwise at least the floor" },
      { group: "Reviewers", key: "reviewerInactivityUnbondEpochs", apiKey: "reviewer_inactivity_unbond_epochs", label: "Reviewer Inactivity Unbond (epochs)", kind: "bigint", hint: "Epochs without a verdict, while others file, before the uncommitted bond is queued for unbonding; 0 = never" },
      { group: "Reviewers", key: "blockReviewerAssigneeMemberStake", apiKey: "block_reviewer_assignee_member_stake", label: "Block Reviewer Assignee Member Stake", kind: "boolean", hint: "A reviewer may not review work by a member they hold a member stake on" },
      { group: "Reviewers", key: "blockReviewerProjectStake", apiKey: "block_reviewer_project_stake", label: "Block Reviewer Project Stake", kind: "boolean", hint: "A reviewer may not review work under a project they hold a project stake on" },

      // Federation verifier pay, moved here from x/federation (chain commit
      // 9033c4e) when the verifier's accountability record moved onto the
      // shared RoleActivity. x/federation keeps the verifier's eligibility and
      // slashing terms; what a verifier is PAID is a bonded-role reward
      // question, so it is funded from the same capped community-pool skim as
      // the sentinel, curator and reviewer pools.
      { group: "Verifier Rewards", key: "maxVerifierRewardPool", apiKey: "max_verifier_reward_pool", label: "Max Verifier Reward Pool", kind: "amount" },
      { group: "Verifier Rewards", key: "verifierRewardPoolOverflowBurnRatio", apiKey: "verifier_reward_pool_overflow_burn_ratio", label: "Verifier Pool Overflow Burn Ratio", kind: "dec" },
      { group: "Verifier Rewards", key: "verifierRewardEpochBlocks", apiKey: "verifier_reward_epoch_blocks", label: "Verifier Reward Epoch (blocks)", kind: "bigint" },
      { group: "Verifier Rewards", key: "minVerifierAccuracy", apiKey: "min_verifier_accuracy", label: "Min Verifier Accuracy", kind: "dec" },
      { group: "Verifier Rewards", key: "verifierAccuracyWindowEpochs", apiKey: "verifier_accuracy_window_epochs", label: "Verifier Accuracy Window (epochs)", kind: "bigint" },
      { group: "Verifier Rewards", key: "minEpochVerifications", apiKey: "min_epoch_verifications", label: "Min Epoch Verifications", kind: "number" },
      { group: "Verifier Rewards", key: "verifierDreamReward", apiKey: "verifier_dream_reward", label: "Verifier DREAM Reward", kind: "dream" },
      { group: "Verifier Rewards", key: "maxVerifierDreamMintPerEpoch", apiKey: "max_verifier_dream_mint_per_epoch", label: "Max Verifier DREAM Mint / Epoch", kind: "dream" },

      // Shared bonded-role funding. One capped claim on the community pool for
      // the whole module, divided internally by each pool's headroom.
      { group: "Role Rewards", key: "roleRewardInflationShare", apiKey: "role_reward_inflation_share", label: "Role Reward Inflation Share", kind: "dec", hint: "Share of the community pool's inflation income drawn per day; 0 disables the skim" },
      { group: "Role Rewards", key: "maxRoleRewardPerHolderPerEpoch", apiKey: "max_role_reward_per_holder_per_epoch", label: "Max Role Reward / Holder / Epoch", kind: "amount", hint: "Most SPARK one bonded-role holder is paid from a role pool per rep epoch; 0 = no cap" },

      // Initiative review (chain commits 70dce72 / 32f2cee)
      { group: "Initiative Review", key: "reviewRequiredAboveBudget", apiKey: "review_required_above_budget", label: "Review Required Above Budget", kind: "dream", hint: "Budgets above this cannot complete without a reviewer verdict; 0 leaves review to project policy" },
      { group: "Initiative Review", key: "reviewerBondReserveRate", apiKey: "reviewer_bond_reserve_rate", label: "Reviewer Bond Reserve Rate", kind: "dec", hint: "Fraction of the budget a reviewer commits per verdict, and what an overturn slashes" },
      { group: "Initiative Review", key: "reviewFeeRate", apiKey: "review_fee_rate", label: "Review Fee Rate", kind: "dec", hint: "Fraction of the budget split across the round's reviewers, paid per verdict filed" },
      { group: "Initiative Review", key: "maxReviewRounds", apiKey: "max_review_rounds", label: "Max Review Rounds", kind: "number", hint: "Rounds before a rejection is terminal" },
      { group: "Initiative Review", key: "reviewBountyReclaimDelay", apiKey: "review_bounty_reclaim_delay", label: "Review Bounty Reclaim Delay (blocks)", kind: "bigint" },
      // Initiative bounties (chain commit b9da52e): DREAM escrowed for the
      // assignee, paid on completion. Distinct from the review bounty above.
      { group: "Initiative Bounties", key: "initiativeBountyMaxBudgetRatio", apiKey: "initiative_bounty_max_budget_ratio", label: "Initiative Bounty Max Budget Ratio", kind: "dec", hint: "Cap on an initiative's total bounty as a fraction of its budget; 0 disables funding" },
      { group: "Initiative Bounties", key: "maxInitiativeBountyPerFunderEpoch", apiKey: "max_initiative_bounty_per_funder_epoch", label: "Max Initiative Bounty / Funder / Epoch", kind: "dream" },
      { group: "Initiative Bounties", key: "minInitiativeBountyContribution", apiKey: "min_initiative_bounty_contribution", label: "Min Initiative Bounty Contribution", kind: "dream" },
      { group: "Initiative Bounties", key: "maxInitiativeBountyContributions", apiKey: "max_initiative_bounty_contributions", label: "Max Initiative Bounty Contributions", kind: "number", hint: "Contributions one initiative's bounty may hold" },
      { group: "Initiative Bounties", key: "initiativeBountyReclaimDelay", apiKey: "initiative_bounty_reclaim_delay", label: "Initiative Bounty Reclaim Delay (blocks)", kind: "bigint", hint: "Age a contribution must reach before its funder may reclaim it, while the initiative is unassigned" },
      // SPARK pay (chain v1.1.2): sponsorships reuse the bounty contribution
      // cap and reclaim delay above.
      { group: "SPARK Pay", key: "minInitiativeSponsorship", apiKey: "min_initiative_sponsorship", label: "Min Initiative Sponsorship", kind: "amount", hint: "Smallest SPARK one sponsorship may escrow; 0 disables sponsorship" },
      { group: "SPARK Pay", key: "maxTreasurySponsorshipSlots", apiKey: "max_treasury_sponsorship_slots", label: "Max Treasury Sponsorship Slots", kind: "number", hint: "Group policies that may sponsor one initiative, apart from the individual cap" },
      { group: "SPARK Pay", key: "postCompletionAuditBps", apiKey: "post_completion_audit_bps", label: "Post-Completion Audit (bps)", kind: "number", hint: "Chance an unchallenged SPARK-paying initiative gets a random audit interim; 0 disables" },
      { group: "SPARK Pay", key: "maxSessionSparkReward", apiKey: "max_session_spark_reward", label: "Max Session SPARK Reward", kind: "amount", hint: "Most spark_reward a session key may reserve at creation; 0 disables it under session keys" },
      { group: "SPARK Pay", key: "maxSessionStakeAmount", apiKey: "max_session_stake_amount", label: "Max Session Stake Amount", kind: "dream", hint: "Most DREAM one session-key MsgStake may stake; 0 disables staking under session keys" },

      { group: "Initiative Review", key: "permissionlessMinReviewBountyRate", apiKey: "permissionless_min_review_bounty_rate", label: "Permissionless Min Review Bounty Rate", kind: "dec", hint: "Fraction of budget a permissionless initiative escrows at creation, above the review threshold" },

      // Jury economics and timing
      { group: "Jury", key: "jurorRewardRate", apiKey: "juror_reward_rate", label: "Juror Reward Rate", kind: "dec", hint: "Fraction of the disputed initiative's budget split across the seats" },
      { group: "Jury", key: "minJurorReward", apiKey: "min_juror_reward", label: "Min Juror Reward", kind: "dream", hint: "Floor on one juror's pay, and the whole rate for disputes with no initiative budget" },
      { group: "Jury", key: "abandonedJurySeatPenalty", apiKey: "abandoned_jury_seat_penalty", label: "Abandoned Jury Seat Penalty", kind: "dec", hint: "Reputation deducted per tag from a juror who accepted and then lapsed" },
      { group: "Jury", key: "juryAcceptanceWindowRatio", apiKey: "jury_acceptance_window_ratio", label: "Jury Acceptance Window Ratio", kind: "dec", hint: "Fraction of the review period a juror has to answer a summons" },
      { group: "Jury", key: "maxJuryRedraws", apiKey: "max_jury_redraws", label: "Max Jury Redraws", kind: "number" },
      { group: "Jury", key: "minJurorSelectionWeight", apiKey: "min_juror_selection_weight", label: "Min Juror Selection Weight", kind: "dec", hint: "Floor on the responsiveness multiplier; never zero, or a juror could not earn their way back" },
      { group: "Jury", key: "minJurySeatingsForWeighting", apiKey: "min_jury_seatings_for_weighting", label: "Min Jury Seatings For Weighting", kind: "bigint" },

      // Initiative payouts
      { group: "Initiatives", key: "initiativeCompletionBonusRate", apiKey: "initiative_completion_bonus_rate", label: "Initiative Completion Bonus Rate", kind: "dec", hint: "Conviction-weighted bonus to external stakers on completion" },
      { group: "Initiatives", key: "maxCompletionBonusStakeMultiple", apiKey: "max_completion_bonus_stake_multiple", label: "Max Completion Bonus / Stake", kind: "dec", hint: "Caps the completion bonus at this multiple of the external stake behind it; 0 disables the bonus" },
    ],
  },
};

// ── Value display helpers ───────────────────────────────────────────

export function displayValue(field: FieldDef, raw: unknown): string {
  if (raw === undefined || raw === null) return "";

  if (field.kind === "duration") {
    // Duration comes as "172800s" or { seconds: "172800", nanos: 0 }
    const secs = parseDurationSeconds(raw);
    return String(Math.round(secs / (field.unitDivisor || 1)));
  }

  if (field.kind === "coins") {
    // Coin array — show first coin amount in display units
    const arr = raw as { denom: string; amount: string }[];
    if (!arr?.length) return "0";
    return String(parseInt(arr[0].amount, 10) / 1_000_000);
  }

  if (field.kind === "coin") {
    // Single coin
    const c = raw as { denom: string; amount: string };
    if (!c?.amount) return "0";
    return String(parseInt(c.amount, 10) / 1_000_000);
  }

  if (field.kind === "amount") {
    // Bare math.Int string in bond-denom micro-units (post-efcf392). Render
    // as a decimal display unit (1 SPARK = 1_000_000 micro).
    if (typeof raw !== "string" || !raw) return "0";
    return String(parseInt(raw, 10) / 1_000_000);
  }

  if (field.kind === "dream") {
    // Bare math.Int micro-DREAM string. Render as whole DREAM (1 DREAM =
    // 1_000_000 micro-DREAM).
    if (typeof raw !== "string" || !raw) return "0";
    return String(parseInt(raw, 10) / 1_000_000);
  }

  if (field.kind === "boolean") {
    return String(!!raw);
  }

  if (field.kind === "string-list" || field.kind === "int-list") {
    return Array.isArray(raw) ? raw.map(String).join("\n") : "";
  }

  if (field.kind === "enum") {
    // Name from the LCD, number from a decoded message; show the name either way.
    const opt = field.options?.find((o) => o.name === raw || o.value === raw);
    return opt ? opt.name : String(raw);
  }

  if (field.kind === "dec-bytes") {
    // Decimal bytes — displayed as decimal string from API
    return String(raw);
  }

  return String(raw);
}

/** The entries of a "string-list" field's edit box: one per line, trimmed,
 * blanks and repeats dropped, order kept. */
export function parseStringList(text: string): string[] {
  const seen = new Set<string>();
  for (const line of text.split("\n")) {
    const entry = line.trim();
    if (entry) seen.add(entry);
  }
  return [...seen];
}

/** The entries of an "int-list" field's edit box, in the order typed. */
export function parseIntList(text: string): string[] {
  return text
    .split(/[\n,]/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function parseDurationSeconds(raw: unknown): number {
  if (typeof raw === "string") {
    // "172800s" format
    const match = raw.match(/^(\d+(?:\.\d+)?)s$/);
    if (match) return parseFloat(match[1]);
    return parseFloat(raw) || 0;
  }
  if (typeof raw === "object" && raw !== null) {
    const obj = raw as Record<string, unknown>;
    return Number(obj.seconds || 0);
  }
  return Number(raw) || 0;
}

/** Read a (possibly dot-pathed) value out of a nested object. Returns
 * undefined when any segment is missing — matches the existing
 * `params?.[apiKey]` lookup behavior for flat keys. */
export function getByPath(obj: unknown, path: string): unknown {
  const parts = path.split(".");
  let cur: unknown = obj;
  for (const p of parts) {
    if (cur == null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return cur;
}

/** Find the module whose `MsgUpdateParams` a proposal message carries. The
 * LCD renders the type URL with a leading slash ("/sparkdream.rep.v1.Msg…"),
 * the same form we store, but tolerate its absence. */
export function findModuleByTypeUrl(
  typeUrl: string
): { key: string; module: ModuleDef } | null {
  const want = typeUrl.startsWith("/") ? typeUrl : `/${typeUrl}`;
  for (const [key, module] of Object.entries(MODULES)) {
    if (module.typeUrl === want) return { key, module };
  }
  return null;
}

/** Field definition for an LCD param path (the dot-path form used by
 * `apiKey`), so a diff can borrow the form's label, kind and unit. */
export function findFieldByApiKey(
  module: ModuleDef,
  apiKey: string
): FieldDef | undefined {
  return module.fields.find((f) => f.apiKey === apiKey);
}
