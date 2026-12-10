// Truncate a bech32 address for display: sprkdrm1234...5678
export function truncateAddress(address: string, prefixLen = 11, suffixLen = 4): string {
  if (address.length <= prefixLen + suffixLen + 3) return address;
  return `${address.slice(0, prefixLen)}...${address.slice(-suffixLen)}`;
}

// Format a timestamp string to a readable date.
// Accepts both RFC 3339 / ISO 8601 strings and unix seconds.
export function formatTime(timestampStr: string): string {
  if (!timestampStr) return "";
  let date: Date;
  if (/^\d+$/.test(timestampStr)) {
    const ts = parseInt(timestampStr, 10);
    if (ts === 0) return "";
    date = new Date(ts * 1000);
  } else {
    date = new Date(timestampStr);
    if (isNaN(date.getTime()) || date.getFullYear() <= 1) return "";
  }
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Relative time (e.g., "2 hours ago")
export function timeAgo(timestampStr: string): string {
  if (!timestampStr) return "";
  let ts: number;
  if (/^\d+$/.test(timestampStr)) {
    ts = parseInt(timestampStr, 10);
  } else {
    const date = new Date(timestampStr);
    if (isNaN(date.getTime()) || date.getFullYear() <= 1) return "";
    ts = Math.floor(date.getTime() / 1000);
  }
  if (ts === 0) return "";
  const now = Math.floor(Date.now() / 1000);
  const diff = now - ts;

  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 2592000) return `${Math.floor(diff / 86400)}d ago`;
  return formatTime(timestampStr);
}

// Parse a count string to number, defaulting to 0
export function countToNum(count: string | undefined): number {
  if (!count) return 0;
  return parseInt(count, 10) || 0;
}

// Format an integer base-denom amount (uspark) for display as the
// display denom (SPARK, 6 decimals). Trailing zeros in the fractional
// part are trimmed; whole numbers omit the decimal point entirely.
export function formatSpark(uspark: string | bigint, opts?: { maxFractionDigits?: number }): string {
  if (uspark === undefined || uspark === null || uspark === "") return "0";
  const max = opts?.maxFractionDigits ?? 6;
  let n: bigint;
  try {
    n = typeof uspark === "bigint" ? uspark : BigInt(uspark);
  } catch {
    return "0";
  }
  if (n === BigInt(0)) return "0";
  const divisor = BigInt(1_000_000);
  const negative = n < BigInt(0);
  if (negative) n = -n;
  const whole = n / divisor;
  const frac = n % divisor;
  const wholeStr = whole.toLocaleString();
  if (frac === BigInt(0)) return negative ? `-${wholeStr}` : wholeStr;
  let fracStr = frac.toString().padStart(6, "0").replace(/0+$/, "");
  if (fracStr.length > max) fracStr = fracStr.slice(0, max);
  if (!fracStr) return negative ? `-${wholeStr}` : wholeStr;
  return negative ? `-${wholeStr}.${fracStr}` : `${wholeStr}.${fracStr}`;
}

// Parse a user-entered SPARK amount (e.g. "1.5") to integer uspark.
// Returns null on invalid input so callers can show inline validation.
export function parseSparkToUspark(input: string): string | null {
  if (!input || !/^\d*\.?\d*$/.test(input)) return null;
  const [whole, frac = ""] = input.split(".");
  if (!whole && !frac) return null;
  const fracPadded = (frac + "000000").slice(0, 6);
  const result = BigInt(whole || "0") * BigInt(1_000_000) + BigInt(fracPadded || "0");
  return result.toString();
}

// DREAM uses the same 1e6 micro-denomination as SPARK, so user-entered
// DREAM amounts convert to udream identically.
export const parseDreamToUdream = parseSparkToUspark;

// The inverse of parseSparkToUspark for pre-filling an input: a micro-denom
// integer string as a plain decimal ("2500000000" -> "2500", "1500000" ->
// "1.5"), with no locale grouping so it parses back unchanged. Invalid input
// gives "".
export function microToPlainAmount(micro: string | undefined): string {
  if (!micro || !/^\d+$/.test(micro)) return "";
  const n = BigInt(micro);
  const divisor = BigInt(1_000_000);
  const frac = (n % divisor).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${n / divisor}.${frac}` : `${n / divisor}`;
}

// Floor a legacy `sdk.DecCoin` amount string (e.g. "1.234567890000000000")
// to its integer base-denom part. The x/distribution withdraw handler does
// the same flooring on-chain, so this is what users actually receive.
export function decCoinToBaseDenom(amount: string | undefined): bigint {
  if (!amount) return BigInt(0);
  const [intPart] = amount.split(".");
  try {
    return BigInt(intPart || "0");
  } catch {
    return BigInt(0);
  }
}

// Format a legacy Dec rate (e.g. "0.100000000000000000") as a percent
// string with up to 2 fractional digits ("10%" / "12.5%").
export function formatDecPercent(decStr: string | undefined): string {
  if (!decStr) return "0%";
  const n = parseFloat(decStr);
  if (!isFinite(n)) return "0%";
  const pct = n * 100;
  // Drop trailing zeros after the decimal point.
  return `${pct % 1 === 0 ? pct.toFixed(0) : pct.toFixed(2).replace(/0+$/, "").replace(/\.$/, "")}%`;
}

// Parse a duration string like "1814400s" (chain's unbonding_time format)
// into seconds. Returns 0 on parse failure.
export function parseDurationSeconds(d: string | undefined): number {
  if (!d) return 0;
  const m = /^(\d+(?:\.\d+)?)s$/.exec(d.trim());
  if (!m) {
    const n = parseInt(d, 10);
    return Number.isFinite(n) ? n : 0;
  }
  return Math.floor(parseFloat(m[1]));
}

// Format a duration in seconds as a human-readable span ("21d", "4h 30m").
export function formatDurationApprox(seconds: number): string {
  if (!seconds || seconds <= 0) return "—";
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  return `${minutes}m`;
}

// Time remaining until a deadline, e.g. "2d 4h" or "45m" or "expired".
// `now` is overridable so callers ticking from a shared clock (e.g. a
// `useNow()` hook) can drive live countdowns without re-evaluating Date.now()
// on every formatter call.
export function timeRemaining(deadline: string | number, now: number = Date.now()): string {
  let target: number;
  if (typeof deadline === "string") {
    // Could be unix seconds string or ISO 8601
    if (/^\d+$/.test(deadline)) {
      target = parseInt(deadline, 10) * 1000;
    } else {
      target = new Date(deadline).getTime();
    }
  } else {
    target = deadline > 1e12 ? deadline : deadline * 1000;
  }

  if (!target || isNaN(target)) return "";

  const diff = target - now;
  if (diff <= 0) return "expired";
  // Avoid floor()'ing sub-minute remainders to "0m left" — the badge would
  // park there for up to a full tick (30s) before flipping to expired,
  // reading as a stuck/broken countdown ("Executable in 0m"). Anything below
  // a minute collapses to a single sentinel instead.
  if (diff < 60_000) return "<1m left";

  const days = Math.floor(diff / 86_400_000);
  const hours = Math.floor((diff % 86_400_000) / 3_600_000);
  const minutes = Math.floor((diff % 3_600_000) / 60_000);

  if (days > 0) return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h ${minutes}m left`;
  return `${minutes}m left`;
}

// Human-readable label for a message typeUrl
const MSG_TYPE_LABELS: Record<string, string> = {
  "/sparkdream.commons.v1.MsgUpdateGroupMembers": "Member Update",
  "/sparkdream.commons.v1.MsgSpendFromCommons": "Treasury Spend",
  "/sparkdream.commons.v1.MsgUpdateGroupConfig": "Config Update",
  "/sparkdream.commons.v1.MsgRenewGroup": "Council Election",
  "/sparkdream.commons.v1.MsgRegisterGroup": "Register Council",
  "/sparkdream.commons.v1.MsgSubmitProposal": "Proposal",
  "/sparkdream.commons.v1.MsgUpdateParams": "Commons Param Change",
  "/sparkdream.commons.v1.MsgCreateCategory": "Create Swarm Category",
  "/sparkdream.commons.v1.MsgDeleteCategory": "Delete Swarm Category",
  "/sparkdream.commons.v1.MsgOpenPoll": "Open poll",
  "/sparkdream.commons.v1.MsgVotePoll": "Vote on poll",
  "/sparkdream.commons.v1.MsgAnonymousVotePoll": "Secret poll vote",
  "/sparkdream.commons.v1.MsgCancelPoll": "Cancel poll",
  "/sparkdream.blog.v1.MsgUpdateParams": "Imaginarium Param Change",
  "/sparkdream.blog.v1.MsgPinPost": "Pin Dream",
  "/sparkdream.blog.v1.MsgUnpinPost": "Unpin Dream",
  "/sparkdream.blog.v1.MsgPinReply": "Pin Reply",
  "/sparkdream.blog.v1.MsgUnpinReply": "Unpin Reply",
  "/sparkdream.blog.v1.MsgMakePostPermanent": "Make Dream Permanent",
  "/sparkdream.blog.v1.MsgMakeReplyPermanent": "Make Reply Permanent",
  "/sparkdream.session.v1.MsgUpdateParams": "Session Param Change",
  "/cosmos.gov.v1.MsgUpdateParams": "Gov Param Change",
  "/cosmos.staking.v1beta1.MsgUpdateParams": "Staking Param Change",
  "/cosmos.mint.v1beta1.MsgUpdateParams": "Mint Param Change",
  "/cosmos.distribution.v1beta1.MsgUpdateParams": "Distribution Param Change",
  "/cosmos.slashing.v1beta1.MsgUpdateParams": "Slashing Param Change",
  "/cosmos.upgrade.v1beta1.MsgSoftwareUpgrade": "Software Upgrade",
  "/cosmos.upgrade.v1beta1.MsgCancelUpgrade": "Cancel Software Upgrade",
  "/cosmos.bank.v1beta1.MsgSend": "Bank Send",
  "/sparkdream.rep.v1.MsgUpdateParams": "Rep Param Change",
  "/sparkdream.rep.v1.MsgInviteMember": "Invite Member",
  "/sparkdream.rep.v1.MsgAcceptInvitation": "Accept Invitation",
  "/sparkdream.rep.v1.MsgTransferDream": "Transfer DREAM",
  "/sparkdream.rep.v1.MsgProposeProject": "Propose Project",
  "/sparkdream.rep.v1.MsgApproveProjectBudget": "Approve Project Budget",
  "/sparkdream.rep.v1.MsgCancelProject": "Cancel Project",
  "/sparkdream.rep.v1.MsgCompleteProject": "Complete project",
  "/sparkdream.rep.v1.MsgInviteExpertWitness": "Invite expert witness",
  "/sparkdream.rep.v1.MsgEndorseExpertWitness": "Endorse expert witness",
  "/sparkdream.federation.v1.MsgRevokeIdentityLink": "Revoke identity link",
  "/sparkdream.session.v1.MsgAcceptGrant": "Accept grant",
  "/sparkdream.session.v1.MsgDisallowGranter": "Remove accepted sender",
  "/sparkdream.rep.v1.MsgSubmitExpertTestimony": "Submit expert testimony",
  "/sparkdream.rep.v1.MsgCreateInitiative": "Create Initiative",
  "/sparkdream.rep.v1.MsgAssignInitiative": "Take or Offer Initiative",
  "/sparkdream.rep.v1.MsgSubmitInitiativeWork": "Submit Initiative Work",
  "/sparkdream.rep.v1.MsgApproveInitiative": "Approve Initiative",
  "/sparkdream.rep.v1.MsgUnassignInitiative": "Release Initiative",
  "/sparkdream.rep.v1.MsgCloseInitiative": "Close Initiative",
  "/sparkdream.rep.v1.MsgCompleteInitiative": "Complete Initiative",
  "/sparkdream.rep.v1.MsgStake": "Stake DREAM",
  "/sparkdream.rep.v1.MsgUnstake": "Unstake DREAM",
  "/sparkdream.rep.v1.MsgClaimStakingRewards": "Claim Staking Rewards",
  "/sparkdream.rep.v1.MsgCompoundStakingRewards": "Compound Staking Rewards",
  "/sparkdream.rep.v1.MsgCreateChallenge": "Create Challenge",
  "/sparkdream.rep.v1.MsgRespondToChallenge": "Respond to Challenge",
  "/sparkdream.rep.v1.MsgSubmitJurorVote": "Submit Juror Vote",
  "/sparkdream.rep.v1.MsgAcceptJuryDuty": "Accept Jury Duty",
  "/sparkdream.rep.v1.MsgDeclineJuryDuty": "Decline Jury Duty",
  "/sparkdream.rep.v1.MsgSubmitInitiativeReview": "Submit Initiative Review",
  "/sparkdream.rep.v1.MsgSetVerificationPolicy": "Set Verification Policy",
  "/sparkdream.rep.v1.MsgResolveReviewEscalation": "Resolve Review Escalation",
  "/sparkdream.rep.v1.MsgFundReviewBounty": "Fund Review Bounty",
  "/sparkdream.rep.v1.MsgReclaimReviewBounty": "Reclaim Review Bounty",
  "/sparkdream.rep.v1.MsgFundInitiativeBounty": "Fund Initiative Bounty",
  "/sparkdream.rep.v1.MsgReclaimInitiativeBounty": "Reclaim Initiative Bounty",
  "/sparkdream.rep.v1.MsgSponsorInitiative": "Sponsor Initiative",
  "/sparkdream.rep.v1.MsgReclaimSponsorship": "Reclaim Sponsorship",
  "/sparkdream.rep.v1.MsgReserveInitiativeSpark": "Reserve Initiative SPARK",
  "/sparkdream.collect.v1.MsgUpdateParams": "Wonders Param Change",
  "/sparkdream.collect.v1.MsgUpdateOperationalParams": "Wonders Op Param Change",
  "/sparkdream.collect.v1.MsgCreateCollection": "Create Collection",
  "/sparkdream.collect.v1.MsgUpdateCollection": "Update Collection",
  "/sparkdream.collect.v1.MsgDeleteCollection": "Delete Collection",
  "/sparkdream.collect.v1.MsgAddItem": "Add Item",
  "/sparkdream.collect.v1.MsgAddItems": "Add Items",
  "/sparkdream.collect.v1.MsgUpdateItem": "Update Item",
  "/sparkdream.collect.v1.MsgRemoveItem": "Remove Item",
  "/sparkdream.collect.v1.MsgRemoveItems": "Remove Items",
  "/sparkdream.collect.v1.MsgReorderItem": "Reorder Item",
  "/sparkdream.collect.v1.MsgAddCollaborator": "Add Collaborator",
  "/sparkdream.collect.v1.MsgRemoveCollaborator": "Remove Collaborator",
  "/sparkdream.collect.v1.MsgUpdateCollaboratorRole": "Update Collaborator Role",
  "/sparkdream.collect.v1.MsgRateCollection": "Rate Collection",
  "/sparkdream.collect.v1.MsgChallengeReview": "Challenge Review",
  "/sparkdream.collect.v1.MsgResolveCurationChallenge": "Resolve curation challenge",
  "/sparkdream.collect.v1.MsgRequestSponsorship": "Request Sponsorship",
  "/sparkdream.collect.v1.MsgCancelSponsorshipRequest": "Cancel Sponsorship",
  "/sparkdream.collect.v1.MsgSponsorCollection": "Sponsor Collection",
  "/sparkdream.collect.v1.MsgUpvoteContent": "Upvote",
  "/sparkdream.collect.v1.MsgDownvoteContent": "Downvote",
  "/sparkdream.collect.v1.MsgFlagContent": "Flag Content",
  "/sparkdream.collect.v1.MsgHideContent": "Hide Content",
  "/sparkdream.collect.v1.MsgAppealHide": "Appeal Hide",
  "/sparkdream.collect.v1.MsgEndorseCollection": "Endorse Collection",
  "/sparkdream.collect.v1.MsgSetSeekingEndorsement": "Seek Endorsement",
  "/sparkdream.collect.v1.MsgPinCollection": "Pin Collection",
  "/sparkdream.collect.v1.MsgUnpinCollection": "Unpin Collection",
  "/sparkdream.collect.v1.MsgMakeCollectionPermanent": "Make Collection Permanent",
  "/sparkdream.name.v1.MsgUpdateParams": "Name Param Change",
  "/sparkdream.name.v1.MsgUpdateOperationalParams": "Name Op Param Change",
  "/sparkdream.name.v1.MsgRegisterName": "Register Name",
  "/sparkdream.name.v1.MsgSetPrimary": "Set Primary Name",
  "/sparkdream.name.v1.MsgUpdateName": "Update Name",
  "/sparkdream.name.v1.MsgFileDispute": "File Name Dispute",
  "/sparkdream.name.v1.MsgContestDispute": "Contest Name Dispute",
  "/sparkdream.name.v1.MsgResolveDispute": "Resolve Name Dispute",
  "/sparkdream.forum.v1.MsgCreatePost": "Send Spark",
  "/sparkdream.forum.v1.MsgEditPost": "Edit Spark",
  "/sparkdream.forum.v1.MsgDeletePost": "Delete Spark",
  "/sparkdream.forum.v1.MsgUpvotePost": "Upvote Spark",
  "/sparkdream.forum.v1.MsgDownvotePost": "Downvote Spark",
  "/sparkdream.forum.v1.MsgFlagPost": "Flag Spark",
  "/sparkdream.forum.v1.MsgFollowThread": "Follow Thread",
  "/sparkdream.forum.v1.MsgUnfollowThread": "Unfollow Thread",
  "/sparkdream.forum.v1.MsgCreateBounty": "Create Bounty",
  "/sparkdream.forum.v1.MsgAwardBounty": "Award Bounty",
  "/sparkdream.forum.v1.MsgIncreaseBounty": "Increase Bounty",
  "/sparkdream.forum.v1.MsgCancelBounty": "Cancel Bounty",
  "/sparkdream.forum.v1.MsgAssignBountyToReply": "Assign Bounty Award",
  "/sparkdream.forum.v1.MsgHidePost": "Hide Spark",
  "/sparkdream.forum.v1.MsgUnhidePost": "Unhide Spark",
  "/sparkdream.forum.v1.MsgAppealPost": "Appeal Spark",
  "/sparkdream.forum.v1.MsgLockThread": "Lock Thread",
  "/sparkdream.forum.v1.MsgUnlockThread": "Unlock Thread",
  "/sparkdream.forum.v1.MsgMoveThread": "Move Thread",
  "/sparkdream.forum.v1.MsgPinPost": "Pin Spark",
  "/sparkdream.forum.v1.MsgUnpinPost": "Unpin Spark",
  "/sparkdream.forum.v1.MsgPinReply": "Pin Reply",
  "/sparkdream.forum.v1.MsgUnpinReply": "Unpin Reply",
  "/sparkdream.forum.v1.MsgDisputePin": "Dispute Pin",
  "/sparkdream.forum.v1.MsgMakePostPermanent": "Make Spark Permanent",
  "/sparkdream.forum.v1.MsgOpenPoll": "Open Member Poll",
  "/sparkdream.forum.v1.MsgVotePoll": "Vote on Member Poll",
  "/sparkdream.forum.v1.MsgCancelPoll": "Cancel Member Poll",
  "/sparkdream.forum.v1.MsgSetThreadSubjects": "Set Thread Subjects",
  "/sparkdream.forum.v1.MsgPinDiscussion": "Pin Discussion",
  "/sparkdream.forum.v1.MsgUnpinDiscussion": "Unpin Discussion",
  "/sparkdream.season.v1.MsgSetProfile": "Set Profile",
  "/sparkdream.season.v1.MsgWithdrawNomination": "Withdraw Nomination Support",
  "/sparkdream.rep.v1.MsgAmendProject": "Amend Project",
  "/sparkdream.rep.v1.MsgUpdateProject": "Update Project",
  "/sparkdream.rep.v1.MsgSetProjectAdmins": "Set Project Admins",
  "/sparkdream.rep.v1.MsgAcceptProjectAdmin": "Accept Project Admin",
  "/sparkdream.rep.v1.MsgResignProjectAdmin": "Resign Project Admin",
  "/sparkdream.forum.v1.MsgMarkAcceptedReply": "Accept Reply",
  "/sparkdream.forum.v1.MsgFreezeThread": "Archive Thread",
  "/sparkdream.forum.v1.MsgUnarchiveThread": "Unarchive Thread",
  "/sparkdream.forum.v1.MsgCreateCategory": "Create Category",
  "/sparkdream.forum.v1.MsgUpdateParams": "Swarm Param Change",
  "/sparkdream.forum.v1.MsgUpdateOperationalParams": "Swarm Op Param Change",
  "/sparkdream.forum.v1.MsgCreateTagBudget": "Create Tag Budget",
  "/sparkdream.forum.v1.MsgAwardFromTagBudget": "Award From Tag Budget",
  "/sparkdream.forum.v1.MsgTopUpTagBudget": "Top Up Tag Budget",
  "/sparkdream.artifact.v1.MsgUpdateParams": "Artifact param change",
  "/sparkdream.artifact.v1.MsgUpdateOperationalParams": "Artifact op param change",
  "/sparkdream.artifact.v1.MsgCreateClass": "Create artifact class",
  "/sparkdream.artifact.v1.MsgUpdateClass": "Update artifact class",
  "/sparkdream.artifact.v1.MsgFreezeClassMetadata": "Freeze class metadata",
  "/sparkdream.artifact.v1.MsgSetMintPolicy": "Set mint policy",
  "/sparkdream.artifact.v1.MsgSetMinters": "Set artifact minters",
  "/sparkdream.artifact.v1.MsgSetMaxSupply": "Set max supply",
  "/sparkdream.artifact.v1.MsgCloseMinting": "Close minting",
  "/sparkdream.artifact.v1.MsgProposeClassOwner": "Propose class owner",
  "/sparkdream.artifact.v1.MsgAcceptClassOwner": "Accept class ownership",
  "/sparkdream.artifact.v1.MsgCancelClassOwner": "Cancel class handover",
  "/sparkdream.artifact.v1.MsgDeleteClass": "Delete artifact class",
  "/sparkdream.artifact.v1.MsgMint": "Mint artifacts",
  "/sparkdream.artifact.v1.MsgPublicMint": "Public mint",
  "/sparkdream.artifact.v1.MsgTransfer": "Transfer artifacts",
  "/sparkdream.artifact.v1.MsgAcceptIncoming": "Accept incoming artifacts",
  "/sparkdream.artifact.v1.MsgRejectIncoming": "Reject incoming artifacts",
  "/sparkdream.artifact.v1.MsgCancelOutgoing": "Cancel outgoing artifacts",
  "/sparkdream.artifact.v1.MsgSetReceivePolicy": "Set receive policy",
  "/sparkdream.artifact.v1.MsgBurn": "Burn artifacts",
  "/sparkdream.artifact.v1.MsgRevoke": "Revoke artifacts",
  "/sparkdream.artifact.v1.MsgUpdateToken": "Update artifact metadata",
  "/sparkdream.artifact.v1.MsgFreezeTokenMetadata": "Freeze artifact metadata",
  "/sparkdream.artifact.v1.MsgList": "List artifact",
  "/sparkdream.artifact.v1.MsgUpdateListing": "Update listing",
  "/sparkdream.artifact.v1.MsgDelist": "Delist artifact",
  "/sparkdream.artifact.v1.MsgBuy": "Buy artifact",
  // Retired with x/artifact moderation; kept so past transactions still read.
  "/sparkdream.artifact.v1.MsgHideContent": "Hide artifact content (retired)",
  "/sparkdream.artifact.v1.MsgUnhideContent": "Unhide artifact content (retired)",
  "/sparkdream.artifact.v1.MsgAppealHide": "Appeal artifact hide (retired)",
  "/sparkdream.artifact.v1.MsgIssue": "Issue artifacts",
  "/sparkdream.artifact.v1.MsgRenew": "Renew artifact",
  "/sparkdream.artifact.v1.MsgRedeem": "Redeem tickets",
  "/sparkdream.artifact.v1.MsgLockRoyalty": "Lock royalties",
  "/sparkdream.artifact.v1.MsgReveal": "Reveal artifact",
  "/sparkdream.artifact.v1.MsgRevealSeed": "Reveal generative seed",
  "/sparkdream.artifact.v1.MsgProposeMedia": "Propose media version",
  "/sparkdream.artifact.v1.MsgAcceptMedia": "Accept media version",
  "/sparkdream.artifact.v1.MsgRejectMedia": "Reject media version",
  "/sparkdream.artifact.v1.MsgSetDisplayedMedia": "Choose displayed media",
  "/sparkdream.artifact.v1.MsgCreateEdition": "Create edition",
  "/sparkdream.artifact.v1.MsgMintUnits": "Mint edition units",
  "/sparkdream.artifact.v1.MsgTransferUnits": "Transfer edition units",
  "/sparkdream.artifact.v1.MsgBurnUnits": "Burn edition units",
  "/sparkdream.artifact.v1.MsgRevokeUnits": "Revoke edition units",
  "/sparkdream.artifact.v1.MsgListUnits": "List edition units",
  "/sparkdream.artifact.v1.MsgUpdateUnitListing": "Update unit listing",
  "/sparkdream.artifact.v1.MsgDelistUnits": "Delist edition units",
  "/sparkdream.artifact.v1.MsgBuyUnits": "Buy edition units",
  "/sparkdream.artifact.v1.MsgFundEdition": "Fund impact certificate",
  "/sparkdream.artifact.v1.MsgClaimEditionRewards": "Claim edition rewards",
  "/sparkdream.artifact.v1.MsgAddCraftRecipe": "Add craft recipe",
  "/sparkdream.artifact.v1.MsgRemoveCraftRecipe": "Remove craft recipe",
  "/sparkdream.artifact.v1.MsgCraft": "Craft artifact",
  "/sparkdream.artifact.v1.MsgOfferRental": "Offer rental",
  "/sparkdream.artifact.v1.MsgCancelRentalOffer": "Cancel rental offer",
  "/sparkdream.artifact.v1.MsgAcceptRental": "Rent artifact",
  "/sparkdream.artifact.v1.MsgEndRental": "End rental",
  "/sparkdream.artifact.v1.MsgNest": "Nest artifact",
  "/sparkdream.artifact.v1.MsgDetach": "Detach artifact",
  "/sparkdream.artifact.v1.MsgSetHarbergerPrice": "Set Harberger price",
  "/sparkdream.artifact.v1.MsgForceBuy": "Force-buy artifact",
  "/sparkdream.artifact.v1.MsgMakeOffer": "Make offer",
  "/sparkdream.artifact.v1.MsgCancelOffer": "Cancel offer",
  "/sparkdream.artifact.v1.MsgAcceptOffer": "Accept offer",
  "/sparkdream.artifact.v1.MsgStartAuction": "Start auction",
  "/sparkdream.artifact.v1.MsgBid": "Bid in auction",
  "/sparkdream.artifact.v1.MsgSettleAuction": "Settle auction",
  "/sparkdream.artifact.v1.MsgCancelAuction": "Cancel auction",
  "/sparkdream.rep.v1.MsgRequestMigration": "Request key migration",
  "/sparkdream.rep.v1.MsgAcceptMigration": "Accept key migration",
  "/sparkdream.rep.v1.MsgCancelMigration": "Cancel key migration",
  "/sparkdream.rep.v1.MsgSetRecoveryCommitment": "Set recovery commitment",
  "/sparkdream.rep.v1.MsgRemoveRecoveryCommitment": "Remove recovery commitment",
  "/sparkdream.rep.v1.MsgCommitRecovery": "Commit recovery",
  "/sparkdream.rep.v1.MsgRevealRecovery": "Reveal recovery",
  "/sparkdream.rep.v1.MsgObjectMigration": "Object to migration",
  "/sparkdream.rep.v1.MsgSweepTombstone": "Sweep old address",
  "/sparkdream.rep.v1.MsgForceMigration": "Force member migration",
  "/sparkdream.rep.v1.MsgClearZkPublicKey": "Clear anonymous identity key",
  "/sparkdream.vault.v1.MsgCreateVault": "Create vault",
  "/sparkdream.vault.v1.MsgPropose": "Propose vault action",
  "/sparkdream.vault.v1.MsgApprove": "Approve vault action",
  "/sparkdream.vault.v1.MsgRevokeApproval": "Revoke vault approval",
  "/sparkdream.vault.v1.MsgExecute": "Execute vault action",
  "/sparkdream.vault.v1.MsgCancelProposal": "Cancel vault proposal",
  "/sparkdream.vault.v1.MsgUpdateVault": "Update vault signers",
  "/sparkdream.vault.v1.MsgAcceptVaultSigner": "Accept vault signer seat",
  "/sparkdream.vault.v1.MsgLeaveVault": "Leave vault",
  "/sparkdream.vault.v1.MsgUpdateParams": "Vault param change",
  "/sparkdream.storage.v1.MsgRequestPermanentCopy": "Request a permanent copy",
  "/sparkdream.storage.v1.MsgAddSource": "Add a source to a copy request",
  "/sparkdream.storage.v1.MsgCancelRequest": "Cancel a copy request",
  "/sparkdream.storage.v1.MsgDisputeCompletion": "Dispute a permanent copy",
  "/sparkdream.storage.v1.MsgApproveOperator": "Approve a storage operator",
  "/sparkdream.storage.v1.MsgRemoveOperator": "Remove a storage operator",
  "/sparkdream.storage.v1.MsgApproveScanner": "Approve a storage scanner",
  "/sparkdream.storage.v1.MsgRemoveScanner": "Remove a storage scanner",
  "/sparkdream.storage.v1.MsgVoidCompletion": "Void a permanent copy",
  "/sparkdream.storage.v1.MsgUnflagRemoved": "Lift a removed-content flag",
  "/sparkdream.storage.v1.MsgUpdateBackend": "Update a storage backend",
  "/sparkdream.storage.v1.MsgUpdateOperationalParams": "Storage price change",
  "/sparkdream.storage.v1.MsgUpdateParams": "Storage param change",
  "/sparkdream.rep.v1.MsgBondRole": "Bond Role",
  "/sparkdream.rep.v1.MsgUnbondRole": "Unbond Role",
};

// The table above spells the internal token "DREAM"; `dreamDenom` swaps in the
// ticker the chain this UI points at actually prints (see useDreamDenom).
export function messageTypeLabel(typeUrl: string, dreamDenom = "DREAM"): string {
  const known = MSG_TYPE_LABELS[typeUrl];
  if (known) return dreamDenom === "DREAM" ? known : known.replace(/\bDREAM\b/g, dreamDenom);
  // Fallback: extract the last segment and remove "Msg" prefix
  const parts = typeUrl.split(".");
  return parts[parts.length - 1].replace("Msg", "");
}

export function describeProposalMessages(
  msgs: { type_url?: string; "@type"?: string }[],
  dreamDenom = "DREAM"
): string {
  if (!msgs?.length) return "General Vote";
  // A batch repeats one message type (20 membership moves): count it once.
  const counts = new Map<string, number>();
  for (const m of msgs) {
    const label = messageTypeLabel(m.type_url || m["@type"] || "", dreamDenom);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts].map(([label, n]) => (n > 1 ? `${label} x${n}` : label)).join(", ");
}
