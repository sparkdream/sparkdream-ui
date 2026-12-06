"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import {
  getForumPost,
  getForumThread,
  getForumThreadMetadata,
  getThreadFollowCount,
  isFollowingThread,
  getBountyByThread,
  getForumBounty,
  listCategories,
  authorBondsByType,
  getForumParams,
} from "@/lib/api";
import ScannedText from "@/components/content/ScannedText";
import { useWallet } from "@/contexts/WalletContext";
import { useTrustRank } from "@/hooks/useTrustRank";
import { useIsRepMember } from "@/hooks/useIsRepMember";
import { useCommonsCouncil } from "@/hooks/useCommonsCouncil";
import { useSessionPermits } from "@/hooks/useSessionPermits";
import { useIsEligibleSentinel } from "@/hooks/useIsEligibleSentinel";
import { ForumMsgTypeUrls, ModerationAuthority } from "@/lib/tx";
import { timeAgo, formatSpark } from "@/lib/utils";
import NameOrAddress from "@/components/NameOrAddress";
import CreatePostForm from "@/components/forum/CreatePostForm";
import StakeOnTarget from "@/components/StakeOnTarget";
import { StakeTargetType } from "@/types/rep";
import EditForumPostForm, { editSecondsLeft, formatLeft } from "@/components/forum/EditForumPostForm";
import FederateContentForm from "@/components/federation/FederateContentForm";
import BountyPanel, { MAX_BOUNTY_WINNERS, provisionalShares } from "@/components/forum/BountyPanel";
import AuthorBondPanel from "@/components/AuthorBondPanel";
import type { Category } from "@/types/commons";
import ThreadPoll from "@/components/forum/ThreadPoll";
import ThreadSubjects from "@/components/forum/ThreadSubjects";
import type { ForumPost, ForumParams, ThreadMetadata, Bounty, ForumPoll } from "@/types/forum";
import { PostStatus, BountyStatus, ForumPollStatus } from "@/types/forum";
import { bodyFormat } from "@/lib/contentScan/bodyFormat";
import ErrorState from "@/components/ErrorState";
import ActionBanner from "@/components/ActionBanner";
import { useTxAction } from "@/hooks/useTxAction";
import AnonymousToggle from "@/components/AnonymousToggle";
import { SHIELD_PHASE_LABELS, useAnonymousSubmit } from "@/hooks/useShieldIdentity";
import { useMyAliases } from "@/hooks/useMyAliases";

// Promoting an ephemeral post to permanent is a member action gated on
// make_permanent_min_trust_level (default PROVISIONAL). Pinning a thread,
// unlike blog/collect, is NOT trust-gated: forum MsgPinPost/MsgUnpinPost are
// restricted to the commons "operations" committee and apply only to root
// posts (it's a moderation/featuring action), so it's gated on ops-committee
// membership below rather than trust rank.
const MAKE_PERMANENT_RANK = 1;

// StakeTargetType numeric value for x/forum author bonds. Forum replies are
// posts with parent_id set, so posts and replies share this target type.
const FORUM_AUTHOR_BOND = 8;

// sparkdream.common.v1.ModerationReason values, shared by MsgHidePost
// (reason_code) and MsgFlagPost (category) — both are uint64 fields over the
// same enum, and the LCD echoes the enum name on the resulting record.
// UNSPECIFIED (0) is excluded: a hide/flag must state its reason, and OTHER
// must say it in the free-text field.
const MODERATION_REASONS = [
  { code: 1, label: "Spam" },
  { code: 2, label: "Harassment" },
  { code: 3, label: "Misinformation" },
  { code: 4, label: "Off-topic" },
  { code: 5, label: "Low quality" },
  { code: 6, label: "Inappropriate" },
  { code: 7, label: "Impersonation" },
  { code: 8, label: "Policy violation" },
  { code: 9, label: "Duplicate" },
  { code: 10, label: "Scam" },
  { code: 11, label: "Copyright" },
  { code: 12, label: "Other" },
] as const;
const REASON_OTHER = 12;

// Tooltip for the up/down vote buttons, which are disabled for the post's own
// author (the chain rejects self-votes) and for visitors with no wallet.
function voteTitle(isAuthor: boolean, connected: boolean, action: string): string {
  if (isAuthor) return "You can't vote on your own post";
  if (!connected) return "Connect a wallet to vote";
  return action;
}

interface ThreadDetailProps {
  threadId: string;
  onBack: () => void;
}

export default function ThreadDetail({ threadId, onBack }: ThreadDetailProps) {
  const { address, signAndBroadcast } = useWallet();
  const { isMine } = useMyAliases();
  const [anonVotes, setAnonVotes] = useState(false);
  const { submit: submitAnonymously, phase: anonPhase, shield } = useAnonymousSubmit();
  const rank = useTrustRank(address);
  const isMember = useIsRepMember(address);
  const { isOpsCommitteeMember } = useCommonsCouncil(address);
  const permits = useSessionPermits();
  const canMakePermanent = rank !== null && rank >= MAKE_PERMANENT_RANK;

  const [rootPost, setRootPost] = useState<ForumPost | null>(null);
  const [replies, setReplies] = useState<ForumPost[]>([]);
  const [metadata, setMetadata] = useState<ThreadMetadata | null>(null);
  const [followCount, setFollowCount] = useState<string>("0");
  const [isFollowing, setIsFollowing] = useState(false);
  const [bounty, setBounty] = useState<Bounty | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const { pending: actionLoading, error: actionError, clearError, run } = useTxAction();
  // Success acknowledgement for actions that leave no visible trace on the
  // page (currently only Flag).
  const [notice, setNotice] = useState<string | null>(null);
  const [showReplyForm, setShowReplyForm] = useState(false);
  const [replyToId, setReplyToId] = useState<string>(threadId);
  const [category, setCategory] = useState<Category | null>(null);
  // Post ids in this thread carrying an author bond. Fetched as one indexed
  // query so we only mount the (self-querying) bond panel under posts that
  // actually have one, instead of two LCD calls per reply.
  const [bondedIds, setBondedIds] = useState<Set<string>>(new Set());
  const [hideFormId, setHideFormId] = useState<string | null>(null);
  const [hideReason, setHideReason] = useState(0);
  const [hideReasonText, setHideReasonText] = useState("");
  // Community flag form. Any member can flag a spark for moderator review; the
  // chain accrues weighted flags and queues the post once the threshold is hit.
  const [flagFormId, setFlagFormId] = useState<string | null>(null);
  const [flagCategory, setFlagCategory] = useState(0);
  const [flagReasonText, setFlagReasonText] = useState("");
  // Thread lock / move moderator forms (root only).
  const [allCategories, setAllCategories] = useState<Category[]>([]);
  const [lockFormOpen, setLockFormOpen] = useState(false);
  const [lockReason, setLockReason] = useState("");
  const [lockAsCouncil, setLockAsCouncil] = useState(false);
  const [moveFormOpen, setMoveFormOpen] = useState(false);
  const [moveCategoryId, setMoveCategoryId] = useState("");
  const [moveReason, setMoveReason] = useState("");
  const [moveAsCouncil, setMoveAsCouncil] = useState(false);
  // When the account is both sentinel and committee, this opt-in switches the
  // hide from the default sentinel path to an explicit council hide.
  const [hideAsCouncil, setHideAsCouncil] = useState(false);
  const [bountyAssignId, setBountyAssignId] = useState<string | null>(null);
  const [bountyReason, setBountyReason] = useState("");
  // Post id whose "federate to a peer" form is open, or null. Keyed rather
  // than boolean so the form belongs to a specific post.
  const [federatingPostId, setFederatingPostId] = useState<string | null>(null);
  // The spark whose stake control is open (one at a time).
  const [stakingPostId, setStakingPostId] = useState<string | null>(null);
  // Thread author's pin-dispute form, keyed by the pinned reply's post id.
  const [disputeFormId, setDisputeFormId] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState("");
  // Thread author's reject-proposal form (open when set to the proposed reply's
  // post id). A reason is recorded with the rejection.
  const [rejectFormOpen, setRejectFormOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  // The author's own post whose edit form is open, the forum params that set
  // the edit window and fee, and a minute clock so Edit disappears when the
  // window closes.
  const [editingId, setEditingId] = useState<string | null>(null);
  // The thread's member poll, reported by ThreadPoll (null: none). The
  // root's content and subjects are the question the votes answer, so the
  // chain refuses an edit while the poll is open and once it has a vote.
  const [poll, setPoll] = useState<ForumPoll | null>(null);
  const pollLock = !poll
    ? null
    : poll.status === ForumPollStatus.OPEN
      ? "Not while the poll is open. Cancel the poll first if nobody has voted."
      : Number(poll.total_votes ?? "0") > 0
        ? "The poll has votes, so the question is fixed."
        : null;
  const [forumParams, setForumParams] = useState<ForumParams | null>(null);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    let active = true;
    getForumParams()
      .then((r) => { if (active) setForumParams(r.params); })
      .catch(() => { /* no params, no Edit */ });
    const t = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 60_000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, []);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const [postRes, threadRes] = await Promise.all([
        getForumPost(threadId),
        getForumThread(threadId, { limit: "100" }),
      ]);

      setRootPost(postRes.post);
      // Replies are all posts in the thread except the root
      const allPosts = threadRes.posts || [];
      setReplies(allPosts.filter((p) => p.post_id !== threadId));

      // Fetch metadata, follow count, bounty in parallel (non-critical)
      const metaP = getForumThreadMetadata(threadId).catch(() => null);
      const followP = getThreadFollowCount(threadId).catch(() => null);
      // bounty_by_thread returns a flat {bounty_id, amount, ...} summary
      // (zero values when the thread has no bounty — amount is the existence
      // signal since bounty ids start at 0), so chain into the full Bounty
      // fetch for creator/status/awards.
      const bountyP = getBountyByThread(threadId)
        .then((r) => (r.amount ? getForumBounty(r.bounty_id) : null))
        .catch(() => null);
      const bondsP = (async () => {
        const ids = new Set<string>();
        let key: string | undefined;
        do {
          const res = await authorBondsByType(FORUM_AUTHOR_BOND, {
            limit: "200",
            ...(key ? { key } : {}),
          });
          for (const b of res.bonds || []) ids.add(b.target_id);
          key = res.pagination?.next_key || undefined;
        } while (key);
        return ids;
      })().catch(() => new Set<string>());

      const [metaRes, followRes, bountyRes, bondIds] = await Promise.all([metaP, followP, bountyP, bondsP]);

      if (metaRes) setMetadata(metaRes.thread_metadata);
      if (followRes) setFollowCount(followRes.thread_follow_count?.follower_count || "0");
      setBounty(bountyRes?.bounty ?? null);
      setBondedIds(bondIds);

      // Check if current user follows this thread
      if (address) {
        isFollowingThread(threadId, address)
          .then((r) => setIsFollowing(r.is_following))
          .catch(() => setIsFollowing(false));

      }
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [threadId, address]);

  // Deferred by a microtask: fetchData sets state as it starts, and an effect
  // body must not do that synchronously (react-hooks/set-state-in-effect).
  useEffect(() => {
    let live = true;
    void Promise.resolve().then(() => {
      if (live) fetchData();
    });
    return () => {
      live = false;
    };
  }, [fetchData]);

  // Whether the viewer is a forum sentinel currently eligible to moderate.
  // Eligibility is also gated per action on the session-key permit (canHide
  // etc.); the chain enforces epoch limits, cooldowns, and bond/rep floors.
  const isEligibleSentinel = useIsEligibleSentinel(address);
  const canHide =
    permits(ForumMsgTypeUrls.HidePost) &&
    (isOpsCommitteeMember || isEligibleSentinel);
  // An account that is both an eligible sentinel and a committee member must
  // choose which authority it acts under. Gov-hiding is opt-in and visible:
  // the default is the accountable (bonded, appealable) sentinel path.
  const hideAuthorityIsAmbiguous = isEligibleSentinel && isOpsCommitteeMember;
  // Lock and move carry the same sentinel-vs-council authority field as hide
  // (chain commit ca0508c). The disambiguation trigger is identical: only an
  // account holding both roles has a choice to make. The chain's per-action
  // eligibility (lock bond/rep floor, reserved-tag block on move) is still
  // enforced server-side and surfaces as a broadcast error.
  const moderationAuthorityIsAmbiguous = hideAuthorityIsAmbiguous;
  // Who may read a hidden post's content. Viewing isn't a tx, so this does not
  // require the session-key permit (canHide does). Moderators see it to review;
  // the author sees their own post to appeal it. Everyone else gets a
  // placeholder so hidden content stays out of public view even by direct link.
  const canModerate = isOpsCommitteeMember || isEligibleSentinel;
  // Thread lock / move / unlock authority mirrors the chain: the ops committee
  // or an eligible sentinel. Finer chain rules (lock rep-tier + 2x bond, move
  // reason + reserved-tag block, per-epoch limits and cooldowns) are enforced
  // chain-side and surface as broadcast errors. Unlock is additionally gated to
  // the sentinel who placed the lock (the ops committee can always unlock).
  const canLockThread =
    permits(ForumMsgTypeUrls.LockThread) && (isOpsCommitteeMember || isEligibleSentinel);
  const canMoveThread =
    permits(ForumMsgTypeUrls.MoveThread) && (isOpsCommitteeMember || isEligibleSentinel);
  const canUnlockThread =
    permits(ForumMsgTypeUrls.UnlockThread) && (isOpsCommitteeMember || isEligibleSentinel);

  // The thread's category decides who may post: members_only_write blocks
  // non-members, admin_only_write blocks everyone but the ops committee. We
  // list categories (there are few) and match by id so the reply affordance
  // reflects the chain's CreatePost gate instead of offering a form the chain
  // would reject.
  const categoryId = rootPost?.category_id;
  // Drop the category as the thread loses its category id, at render time:
  // doing it in the effect would trip react-hooks/set-state-in-effect.
  const [trackedCategoryId, setTrackedCategoryId] = useState(categoryId);
  if (categoryId !== trackedCategoryId) {
    setTrackedCategoryId(categoryId);
    if (!categoryId) setCategory(null);
  }
  useEffect(() => {
    if (!categoryId) return;
    let cancelled = false;
    listCategories({ limit: "200" })
      .then((res) => {
        if (cancelled) return;
        const cats = res.category || [];
        setAllCategories(cats);
        setCategory(cats.find((c) => c.category_id === categoryId) || null);
      })
      .catch(() => {
        if (!cancelled) {
          setCategory(null);
          setAllCategories([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [categoryId]);

  // Mirrors x/forum CreatePost: the ops committee and the thread author may
  // always reply (the author exception matches the chain's creator self-reply
  // rule); otherwise admin-only locks out everyone and members-only locks out
  // confirmed non-members. `isMember !== false` keeps the form available while
  // membership is still resolving rather than flashing the notice.
  const adminOnlyWrite = category?.admin_only_write ?? false;
  const membersOnlyWrite = category?.members_only_write ?? false;
  const isThreadAuthor = isMine(rootPost?.author);
  const canReply =
    isOpsCommitteeMember ||
    isThreadAuthor ||
    (!adminOnlyWrite && (!membersOnlyWrite || isMember !== false));

  const handleVote = async (postId: string, direction: "up" | "down") => {
    if (!address) return;
    await run(`vote-${postId}`, async () => {
      const typeUrl = direction === "up"
        ? ForumMsgTypeUrls.UpvotePost
        : ForumMsgTypeUrls.DownvotePost;
      if (anonVotes) {
        await submitAnonymously(typeUrl, (shieldAddress) => ({ creator: shieldAddress, postId: BigInt(postId) }));
      } else {
        await signAndBroadcast([{
          typeUrl,
          value: { creator: address, postId: BigInt(postId) },
        }]);
      }
      await fetchData();
    }, "Vote failed");
  };

  const handleFollow = async () => {
    if (!address) return;
    await run("follow", async () => {
      const typeUrl = isFollowing
        ? ForumMsgTypeUrls.UnfollowThread
        : ForumMsgTypeUrls.FollowThread;
      await signAndBroadcast([{
        typeUrl,
        value: { creator: address, threadId: BigInt(threadId) },
      }]);
      setIsFollowing(!isFollowing);
      const res = await getThreadFollowCount(threadId).catch(() => null);
      if (res) setFollowCount(res.thread_follow_count?.follower_count || "0");
    }, "Follow action failed");
  };

  const handleDelete = async (postId: string) => {
    if (!address || !confirm("Delete this spark? This cannot be undone.")) return;
    await run(`delete-${postId}`, async () => {
      await signAndBroadcast([{
        typeUrl: ForumMsgTypeUrls.DeletePost,
        value: { creator: address, postId: BigInt(postId) },
      }]);
      await fetchData();
    }, "Delete failed");
  };

  // Sentinel moderation: hide a spark with a stated reason. The chain reserves
  // a slash amount from the sentinel's available bond per hide, releasable by
  // self-correcting via Unhide (in the Sentinel panel) inside the
  // sentinel_unhide_window.
  const handleHide = async (postId: string) => {
    if (!address || !hideReason) return;
    // Send the authority explicitly so the chain never has to guess: a council
    // member who is also a sentinel defaults to the sentinel path and only
    // gov-hides when they opt in. Sentinel-only and council-only accounts get
    // the one path they're eligible for.
    const authority = hideAuthorityIsAmbiguous
      ? hideAsCouncil
        ? ModerationAuthority.COUNCIL
        : ModerationAuthority.SENTINEL
      : isEligibleSentinel
        ? ModerationAuthority.SENTINEL
        : ModerationAuthority.COUNCIL;
    await run(`hide-${postId}`, async () => {
      await signAndBroadcast([{
        typeUrl: ForumMsgTypeUrls.HidePost,
        // post_id/reason_code are uint64; pass BigInt so the amino override's
        // omit-zero strict-equality check matches the chain's aminojson.
        value: {
          creator: address,
          postId: BigInt(postId),
          reasonCode: BigInt(hideReason),
          reasonText: hideReasonText.trim(),
          authority,
        },
      }]);
      setHideFormId(null);
      setHideReason(0);
      setHideReasonText("");
      setHideAsCouncil(false);
      await fetchData();
    }, "Hide failed");
  };

  // Community flag: any member reports a spark for moderator review with a
  // stated reason. The chain accrues weighted flags per post (members weigh
  // more than non-members, who also pay flag_spam_tax) and moves the post into
  // the sentinel review queue once total weight crosses flag_review_threshold.
  // Self-correctable concerns (rate limit, already-flagged, max flaggers)
  // surface as broadcast errors rather than being pre-checked here.
  const handleFlag = async (postId: string) => {
    if (!address || !flagCategory) return;
    const ok = await run(`flag-${postId}`, async () => {
      await signAndBroadcast([{
        typeUrl: ForumMsgTypeUrls.FlagPost,
        // post_id/category are uint64; pass BigInt so the amino override's
        // omit-zero strict-equality check matches the chain's aminojson.
        value: {
          creator: address,
          postId: BigInt(postId),
          category: BigInt(flagCategory),
          reason: flagReasonText.trim(),
        },
      }]);
    }, "Flag failed");
    if (!ok) return;
    setFlagFormId(null);
    setFlagCategory(0);
    setFlagReasonText("");
    // A flag leaves no visible trace on the post -- it only accrues weight
    // toward flag_review_threshold -- so without an explicit acknowledgement
    // the action looks like it did nothing.
    setNotice("Flag submitted for moderator review.");
  };

  // Lock a thread (root only) so no new replies can be posted. Reason is
  // optional. rootId is the root post's id.
  const handleLock = async (rootId: string) => {
    if (!address) return;
    await run(`lock-${rootId}`, async () => {
      await signAndBroadcast([{
        typeUrl: ForumMsgTypeUrls.LockThread,
        // root_id is uint64; BigInt keeps the amino override's omit-zero check sound.
        // authority disambiguates sentinel-vs-council exactly like hide (chain
        // commit ca0508c): default to the accountable sentinel path, council
        // only when the dual-role account opts in.
        value: {
          creator: address,
          rootId: BigInt(rootId),
          reason: lockReason.trim(),
          authority: moderationAuthorityIsAmbiguous
            ? lockAsCouncil
              ? ModerationAuthority.COUNCIL
              : ModerationAuthority.SENTINEL
            : isEligibleSentinel
              ? ModerationAuthority.SENTINEL
              : ModerationAuthority.COUNCIL,
        },
      }]);
      setLockFormOpen(false);
      setLockReason("");
      setLockAsCouncil(false);
      await fetchData();
    }, "Lock failed");
  };

  const handleUnlock = async (rootId: string) => {
    if (!address) return;
    await run(`unlock-${rootId}`, async () => {
      await signAndBroadcast([{
        typeUrl: ForumMsgTypeUrls.UnlockThread,
        value: { creator: address, rootId: BigInt(rootId) },
      }]);
      await fetchData();
    }, "Unlock failed");
  };

  // Move a thread to another category. The chain requires a reason and rejects
  // moving a thread that carries a reserved tag.
  const handleMove = async (rootId: string) => {
    if (!address || !moveCategoryId || !moveReason.trim()) return;
    await run(`move-${rootId}`, async () => {
      await signAndBroadcast([{
        typeUrl: ForumMsgTypeUrls.MoveThread,
        // root_id / new_category_id are uint64; BigInt for the omit-zero check.
        value: {
          creator: address,
          rootId: BigInt(rootId),
          newCategoryId: BigInt(moveCategoryId),
          reason: moveReason.trim(),
          authority: moderationAuthorityIsAmbiguous
            ? moveAsCouncil
              ? ModerationAuthority.COUNCIL
              : ModerationAuthority.SENTINEL
            : isEligibleSentinel
              ? ModerationAuthority.SENTINEL
              : ModerationAuthority.COUNCIL,
        },
      }]);
      setMoveFormOpen(false);
      setMoveCategoryId("");
      setMoveReason("");
      setMoveAsCouncil(false);
      await fetchData();
    }, "Move failed");
  };

  // Pin/Unpin are display-only "feature" markers requiring a permanent target;
  // the chain rejects pinning an ephemeral post (ErrCannotPinEphemeral).
  const handlePin = async (postId: string, pin: boolean) => {
    if (!address) return;
    await run(`pin-${postId}`, async () => {
      await signAndBroadcast([{
        typeUrl: pin ? ForumMsgTypeUrls.PinPost : ForumMsgTypeUrls.UnpinPost,
        // MsgPinPost carries a pin_priority (lower sorts first, see ThreadList's
        // fetchPinned); 0 puts the pin in the top tier, newest pin first.
        // MsgUnpinPost takes no priority.
        value: pin
          ? { creator: address, postId: BigInt(postId), priority: BigInt(0) }
          : { creator: address, postId: BigInt(postId) },
      }]);
      await fetchData();
    }, pin ? "Pin failed" : "Unpin failed");
  };

  // Promote an ephemeral post to permanent — separate lifecycle action from
  // pinning, on the lower make_permanent_min_trust_level gate.
  const handleMakePermanent = async (postId: string) => {
    if (!address) return;
    await run(`permanent-${postId}`, async () => {
      await signAndBroadcast([{
        typeUrl: ForumMsgTypeUrls.MakePostPermanent,
        value: { creator: address, postId: BigInt(postId) },
      }]);
      await fetchData();
    }, "Make permanent failed");
  };

  // Assign a bounty share to a reply (bounty creator only). Funds stay in
  // escrow until the creator finalizes with Pay Out in the bounty panel, at
  // which point the chain splits the escrow equally among all assigned awards.
  const handleAssignBounty = async (postId: string) => {
    if (!address) return;
    await run(`bounty-assign-${postId}`, async () => {
      await signAndBroadcast([{
        typeUrl: ForumMsgTypeUrls.AssignBountyToReply,
        value: {
          creator: address,
          threadId: BigInt(threadId),
          replyId: BigInt(postId),
          reason: bountyReason.trim(),
        },
      }]);
      setBountyAssignId(null);
      setBountyReason("");
      await fetchData();
    }, "Bounty award failed");
  };

  // Dispute a sentinel's reply pin (thread author only). Opens a jury appeal
  // through the moderation-appeal path: an upheld dispute releases the
  // sentinel's committed bond and keeps the pin, an overturned one slashes the
  // bond and unpins the reply. threadId is the root post id; replyId is the
  // pinned reply. The chain rejects disputing governance pins and re-disputes.
  const handleDisputePin = async (replyId: string) => {
    if (!address || !disputeReason.trim()) return;
    await run(`dispute-${replyId}`, async () => {
      await signAndBroadcast([{
        typeUrl: ForumMsgTypeUrls.DisputePin,
        // thread_id / reply_id are uint64; BigInt keeps the amino omit-zero
        // strict-equality check aligned with the chain's aminojson.
        value: {
          creator: address,
          threadId: BigInt(threadId),
          replyId: BigInt(replyId),
          reason: disputeReason.trim(),
        },
      }]);
      setDisputeFormId(null);
      setDisputeReason("");
      await fetchData();
    }, "Dispute failed");
  };

  // Accepted-reply curation (chain commit c8be748, sparkdreamjs 0.0.25). One
  // message, two outcomes by who signs: the thread author accepts the reply
  // immediately; an eligible sentinel records a pending proposal that the author
  // confirms/rejects or that auto-confirms after accept_proposal_timeout.
  const handleMarkAccepted = async (replyId: string, asProposal: boolean) => {
    if (!address) return;
    await run(`accept-${replyId}`, async () => {
      await signAndBroadcast([{
        typeUrl: ForumMsgTypeUrls.MarkAcceptedReply,
        // thread_id / reply_id are uint64; BigInt keeps the amino omit-zero
        // strict-equality check aligned with the chain's aminojson.
        value: {
          creator: address,
          threadId: BigInt(threadId),
          replyId: BigInt(replyId),
        },
      }]);
      await fetchData();
    }, asProposal ? "Proposal failed" : "Accept failed");
  };

  // Thread author clears the accepted reply (chain commit b991fc9). Same message
  // with reply_id 0; the author's direct choice supersedes any pending proposal.
  const handleClearAccepted = async () => {
    if (!address) return;
    await run("clear-accepted", async () => {
      await signAndBroadcast([{
        typeUrl: ForumMsgTypeUrls.MarkAcceptedReply,
        value: {
          creator: address,
          threadId: BigInt(threadId),
          replyId: BigInt(0),
        },
      }]);
      await fetchData();
    }, "Clear failed");
  };

  // Thread author opens/closes the thread to sentinel accepted-reply proposals
  // (chain commit b991fc9, sparkdreamjs 0.0.26). Locking lets the author close a
  // discussion thread (or one with no good answer) to curation without being
  // forced into an irreversible acceptance.
  const handleSetProposalsLock = async (locked: boolean) => {
    if (!address) return;
    await run("proposals-lock", async () => {
      await signAndBroadcast([{
        typeUrl: ForumMsgTypeUrls.SetThreadProposalsLock,
        value: {
          creator: address,
          threadId: BigInt(threadId),
          locked,
        },
      }]);
      await fetchData();
    }, "Failed to update curation lock");
  };

  // Thread author confirms the pending sentinel proposal, promoting the proposed
  // reply to the accepted answer and crediting the proposing sentinel.
  const handleConfirmProposed = async () => {
    if (!address) return;
    await run("confirm-proposal", async () => {
      await signAndBroadcast([{
        typeUrl: ForumMsgTypeUrls.ConfirmProposedReply,
        value: { creator: address, threadId: BigInt(threadId) },
      }]);
      await fetchData();
    }, "Confirm failed");
  };

  // Thread author rejects the pending sentinel proposal. A reason is recorded.
  const handleRejectProposed = async () => {
    if (!address || !rejectReason.trim()) return;
    await run("reject-proposal", async () => {
      await signAndBroadcast([{
        typeUrl: ForumMsgTypeUrls.RejectProposedReply,
        value: { creator: address, threadId: BigInt(threadId), reason: rejectReason.trim() },
      }]);
      setRejectFormOpen(false);
      setRejectReason("");
      await fetchData();
    }, "Reject failed");
  };

  const handleReplyCreated = () => {
    setShowReplyForm(false);
    setReplyToId(threadId);
    fetchData();
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-48 animate-pulse rounded bg-zinc-800" />
        <div className="h-40 animate-pulse sd-hull-tile rounded-xl" />
        <div className="h-24 animate-pulse sd-hull-tile rounded-xl" />
      </div>
    );
  }

  if (error || !rootPost) {
    return (
      <div>
        <button onClick={onBack} className="mb-4 text-sm text-zinc-400 hover:text-zinc-200">
          &larr; Back
        </button>
        <ErrorState error={error} onRetry={fetchData} fallback="Spark not found" />
      </div>
    );
  }

  const renderPost = (post: ForumPost, isRoot: boolean) => {
    const votes = parseInt(post.upvote_count || "0", 10) - parseInt(post.downvote_count || "0", 10);
    const isAuthor = isMine(post.author);
    const editLeft = editSecondsLeft(post, forumParams, nowSec);
    const isEditing = editingId === post.post_id;
    const depth = parseInt(post.depth || "0", 10);
    const indent = isRoot ? 0 : Math.min(depth - 1, 3);
    const isAcceptedReply = metadata?.accepted_reply_id === post.post_id;
    // Pending sentinel accepted-reply proposal (sparkdreamjs 0.0.25). 0/empty
    // means no proposal is in flight.
    const proposedReplyId = metadata?.proposed_reply_id;
    const hasPendingProposal = !!proposedReplyId && proposedReplyId !== "0";
    const isProposedReply = hasPendingProposal && proposedReplyId === post.post_id;
    // Author has closed the thread to sentinel accepted-reply proposals
    // (chain commit b991fc9, sparkdreamjs 0.0.26).
    const proposalsLocked = !!metadata?.proposals_locked;
    const isEphemeral = Boolean(post.expiration_time && post.expiration_time !== "0");
    const isActive = post.status === PostStatus.ACTIVE;
    // Pinned-reply state (replies only; root pins use post.pinned). Drives the
    // "Pinned"/"Pin disputed" badges and the thread author's dispute affordance.
    const pinnedRecord = !isRoot
      ? metadata?.pinned_records?.find((r) => r.post_id === post.post_id)
      : undefined;
    // Only sentinel pins are disputable, only by the thread (root) author, and
    // only once — mirrors MsgDisputePin's gates on the chain.
    const canDisputePin =
      !!pinnedRecord &&
      pinnedRecord.is_sentinel_pin &&
      !pinnedRecord.disputed &&
      isActive &&
      isMine(rootPost.author) &&
      permits(ForumMsgTypeUrls.DisputePin);
    // Accepted-reply curation affordances (replies only). The thread author may
    // accept any active reply directly, change to a different one, or clear the
    // current pick — their direct choice supersedes any pending sentinel
    // proposal (chain commit b991fc9), so Accept stays offered even while a
    // proposal is in flight. It's only suppressed on the reply that is already
    // accepted (re-accepting it is a no-op error); that reply gets Clear instead.
    const canAcceptReply =
      !isRoot &&
      isActive &&
      !isAcceptedReply &&
      isMine(rootPost.author) &&
      permits(ForumMsgTypeUrls.MarkAcceptedReply);
    const canClearAccepted =
      !isRoot &&
      isAcceptedReply &&
      isMine(rootPost.author) &&
      permits(ForumMsgTypeUrls.MarkAcceptedReply);
    // An eligible sentinel on someone else's thread may propose a reply, unless
    // the author has closed the thread to curation (proposals_locked) — the
    // chain rejects a locked-thread proposal with ErrThreadProposalsLocked.
    const canProposeReply =
      !isRoot &&
      isActive &&
      !isAcceptedReply &&
      !hasPendingProposal &&
      !proposalsLocked &&
      !isAuthor &&
      !isMine(rootPost.author) &&
      isEligibleSentinel &&
      permits(ForumMsgTypeUrls.MarkAcceptedReply);
    // Thread author resolves a pending proposal on this reply (confirm/reject).
    const canResolveProposal =
      isProposedReply &&
      isActive &&
      isMine(rootPost.author) &&
      permits(ForumMsgTypeUrls.ConfirmProposedReply);
    // Conceal hidden content from non-author, non-moderator viewers (e.g. a
    // direct link to a hidden spark). The header still shows the "Hidden" badge.
    // Scanner verdicts (removed, held, media not yet cleared) are applied by
    // ScannedText below; a removed reply stays in the thread as a placeholder.
    const concealContent =
      post.status === PostStatus.HIDDEN && !isAuthor && !canModerate;
    // Bounty creator's per-reply award affordance. Mirrors the chain's
    // AssignBountyToReply gates: active bounty, creator only, reply not yet
    // awarded, winner slots left. Awards show on the reply in any status.
    const awardIndex = bounty?.awards?.findIndex((a) => a.post_id === post.post_id) ?? -1;
    const bountyAward = awardIndex >= 0 ? bounty?.awards?.[awardIndex] : undefined;
    // Awards carry the actual paid amount only after payout; until then show the
    // provisional equal split of the current escrow (same math the chain uses).
    const bountyAwardPaid = bounty?.status === BountyStatus.AWARDED;
    const bountyAwardAmount =
      bountyAward?.amount && bountyAward.amount !== "0"
        ? bountyAward.amount
        : provisionalShares(bounty?.amount || "0", bounty?.awards?.length || 0)[awardIndex]?.toString() ?? "0";
    const canAssignBounty =
      !isRoot &&
      isActive &&
      !!bounty &&
      bounty.status === BountyStatus.ACTIVE &&
      isMine(bounty.creator) &&
      !bountyAward &&
      (bounty.awards?.length || 0) < MAX_BOUNTY_WINNERS &&
      permits(ForumMsgTypeUrls.AssignBountyToReply);

    return (
      <div
        key={post.post_id}
        className={`sd-hull-tile rounded-xl p-4 ${
          isAcceptedReply ? "border-emerald-700/50!" : ""
        }`}
        style={{ marginLeft: `${indent * 24}px` }}
      >
        {isAcceptedReply && (
          <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-emerald-400">
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            Accepted answer
          </div>
        )}
        {/* Thread author has closed this thread to sentinel answer proposals. */}
        {isRoot && proposalsLocked && (
          <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-zinc-400">
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
            </svg>
            Curation closed
          </div>
        )}
        {/* A sentinel has proposed this reply as the accepted answer; the thread
            author can confirm or reject it, or it auto-confirms after the
            timeout. */}
        {isProposedReply && (
          <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs font-medium text-amber-400">
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            Proposed answer
            {metadata?.proposed_by && (
              <span className="font-normal text-zinc-500">
                by <NameOrAddress address={metadata.proposed_by} />
              </span>
            )}
          </div>
        )}

        {/* Post header */}
        <div className="flex items-center gap-3 text-xs text-zinc-500">
          <NameOrAddress address={post.author} />
          {post.created_at && <span>{timeAgo(post.created_at)}</span>}
          {post.edited && <span className="italic">edited</span>}
          {post.pinned && <span className="text-amber-400">Pinned</span>}
          {pinnedRecord && (
            <span className={pinnedRecord.disputed ? "text-orange-400" : "text-amber-400"}>
              {pinnedRecord.disputed ? "Pin disputed" : "Pinned"}
            </span>
          )}
          {bountyAward && (
            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-medium text-amber-400">
              {bountyAwardPaid ? "Bounty award" : "Pending award"}: {formatSpark(bountyAwardAmount)} SPARK
            </span>
          )}
          {isEphemeral && <span className="text-yellow-500">Ephemeral</span>}
          {post.status !== PostStatus.ACTIVE && (
            <span className="text-red-400">{post.status.replace("POST_STATUS_", "")}</span>
          )}
        </div>

        {/* Post content */}
        {concealContent ? (
          <div className="mt-2 text-sm italic text-zinc-500">
            This spark was hidden by moderation.
          </div>
        ) : isEditing && forumParams ? (
          <EditForumPostForm
            post={post}
            params={forumParams}
            nowSec={nowSec}
            onSaved={() => { setEditingId(null); fetchData(); }}
            onCancel={() => setEditingId(null)}
          />
        ) : (
          <ScannedText
            input={{
              kind: "forum-post",
              id: post.post_id,
              body: post.content,
              media_flags: post.media_flags,
              body_hash: post.body_hash,
              author: post.author,
            }}
            noun="spark"
            rich={bodyFormat(post.content_type)}
            className="mt-2 whitespace-pre-wrap text-sm text-zinc-200"
            noticeClassName="mt-2"
          />
        )}

        {/* Tags */}
        {!concealContent && !isEditing && post.tags?.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {post.tags.map((tag) => (
              <span key={tag} className="rounded-full bg-zinc-800 px-2.5 py-0.5 text-xs text-zinc-400">{tag}</span>
            ))}
          </div>
        )}

        {/* What the thread is about, and the author's editor for it. */}
        {isRoot && !concealContent && !isEditing && (
          <ThreadSubjects
            className="mt-2"
            postId={post.post_id}
            subjects={post.subjects ?? []}
            updatedAt={post.subjects_updated_at}
            canEdit={isAuthor && isActive}
            lockedReason={pollLock}
            onChanged={fetchData}
          />
        )}

        {/* Member poll attached to the thread; renders nothing without one. */}
        {isRoot && (
          <ThreadPoll
            className="mt-3"
            postId={post.post_id}
            rootActive={isActive}
            onPoll={setPoll}
          />
        )}

        {/* Post actions */}
        <div className="mt-3 flex items-center gap-2 border-t border-zinc-800 pt-3">
          {/* The chain rejects self-votes ("cannot vote on your own post"),
              so disable the buttons up front rather than failing at broadcast.
              handleVote is also a no-op without a wallet, so gate on that too
              rather than offering a button that silently does nothing. */}
          <button
            onClick={() => handleVote(post.post_id, "up")}
            disabled={actionLoading === `vote-${post.post_id}` || isAuthor || !address}
            title={voteTitle(isAuthor, !!address, "Upvote")}
            className="rounded-lg border border-zinc-700 px-2.5 py-1 text-xs text-zinc-400 transition-colors hover:border-emerald-700 hover:text-emerald-400 disabled:opacity-50"
          >
            +{post.upvote_count || 0}
          </button>
          <button
            onClick={() => handleVote(post.post_id, "down")}
            disabled={actionLoading === `vote-${post.post_id}` || isAuthor || !address}
            title={voteTitle(isAuthor, !!address, "Downvote")}
            className="rounded-lg border border-zinc-700 px-2.5 py-1 text-xs text-zinc-400 transition-colors hover:border-red-700 hover:text-red-400 disabled:opacity-50"
          >
            -{post.downvote_count || 0}
          </button>
          <span className={`text-xs font-medium ${votes >= 0 ? "text-emerald-400" : "text-red-400"}`}>
            {votes >= 0 ? "+" : ""}{votes}
          </span>
          <div className="flex-1" />
          {!isRoot && !rootPost.locked && canReply && (
            <button
              onClick={() => { setReplyToId(post.post_id); setShowReplyForm(true); }}
              className="text-xs text-zinc-400 transition-colors hover:text-indigo-400"
            >
              Reply
            </button>
          )}
          {/* The author edits text, content type and tags inside the chain's
              edit_max_window (MsgEditPost). */}
          {isAuthor && isActive && editLeft !== null && editLeft > 0 && !(isRoot && pollLock) && (
            <button
              onClick={() => setEditingId(isEditing ? null : post.post_id)}
              title={`You can edit the text, content type or tags of your spark for ${formatLeft(editLeft)} more`}
              className={`text-xs transition-colors hover:text-indigo-400 ${editLeft < 3600 ? "text-amber-400" : "text-zinc-400"}`}
            >
              {isEditing ? "Cancel edit" : `Edit · ${formatLeft(editLeft)} left`}
            </button>
          )}
          {/* Stake on this spark (labelled "Stake", not "Back": the page already
              has a Back button that returns to the list). It is the x/rep
              content conviction stake, the same
              stake as on a dream or a collection. It counts as conviction
              and, from an Established or higher member, earns the author
              reputation in the spark's tags. The chain refuses the author. */}
          {isActive && !isAuthor && (
            <button
              onClick={() => setStakingPostId(stakingPostId === post.post_id ? null : post.post_id)}
              title="Stake DREAM on this spark"
              className="text-xs text-indigo-400 transition-colors hover:text-indigo-300"
            >
              {stakingPostId === post.post_id ? "Cancel" : "Stake"}
            </button>
          )}
          {/* Promote an ephemeral post to permanent. */}
          {isActive && isEphemeral && (
            <button
              onClick={() => handleMakePermanent(post.post_id)}
              disabled={actionLoading === `permanent-${post.post_id}` || !canMakePermanent}
              title={canMakePermanent ? "Keep this ephemeral spark from expiring" : "Requires Provisional trust level or higher"}
              className="text-xs text-emerald-400 transition-colors hover:text-emerald-300 disabled:opacity-50"
            >
              {actionLoading === `permanent-${post.post_id}` ? "..." : "Make permanent"}
            </button>
          )}
          {/* Publish this thread to a federation peer. Creator-signed, so only
              the author sees it; the chain rejects anyone else. Root posts
              only -- a reply federates as part of its thread, and the
              content type for a thread is "forum_thread". */}
          {isRoot && isAuthor && isActive && (
            <button
              onClick={() =>
                setFederatingPostId(federatingPostId === post.post_id ? null : post.post_id)
              }
              title="Send this thread to a federated peer chain"
              className="text-xs text-sky-400 transition-colors hover:text-sky-300"
            >
              {federatingPostId === post.post_id ? "Cancel" : "Federate"}
            </button>
          )}
          {/* Feature (pin) a permanent thread, or remove the marker. Forum
              pinning is an ops-committee moderation action limited to root
              posts, so only surface it to authorized members on the root. */}
          {isRoot && isOpsCommitteeMember && isActive && !isEphemeral && !post.pinned && (
            <button
              onClick={() => handlePin(post.post_id, true)}
              disabled={actionLoading === `pin-${post.post_id}`}
              title="Feature this thread (operations committee)"
              className="text-xs text-amber-400 transition-colors hover:text-amber-300 disabled:opacity-50"
            >
              {actionLoading === `pin-${post.post_id}` ? "..." : "Pin"}
            </button>
          )}
          {isRoot && isOpsCommitteeMember && isActive && !isEphemeral && post.pinned && (
            <button
              onClick={() => handlePin(post.post_id, false)}
              disabled={actionLoading === `pin-${post.post_id}`}
              title="Remove the feature marker (operations committee)"
              className="text-xs text-zinc-400 transition-colors hover:text-zinc-200 disabled:opacity-50"
            >
              {actionLoading === `pin-${post.post_id}` ? "..." : "Unpin"}
            </button>
          )}
          {/* Thread lock / unlock / move (root only). Available to the ops
              committee and eligible sentinels; the chain enforces the finer
              bond / rep-tier / reason rules. */}
          {isRoot && isActive && !post.locked && canLockThread && (
            <button
              onClick={() => { setLockFormOpen((v) => !v); setLockReason(""); setLockAsCouncil(false); }}
              title="Lock this thread to stop new replies"
              className="text-xs text-orange-400 transition-colors hover:text-orange-300"
            >
              Lock
            </button>
          )}
          {isRoot && post.locked && canUnlockThread &&
            (isOpsCommitteeMember || isMine(post.locked_by)) && (
            <button
              onClick={() => handleUnlock(post.post_id)}
              disabled={actionLoading === `unlock-${post.post_id}`}
              title="Unlock this thread"
              className="text-xs text-orange-400 transition-colors hover:text-orange-300 disabled:opacity-50"
            >
              {actionLoading === `unlock-${post.post_id}` ? "..." : "Unlock"}
            </button>
          )}
          {isRoot && isActive && canMoveThread && (
            <button
              onClick={() => {
                setMoveFormOpen((v) => !v);
                setMoveReason("");
                setMoveCategoryId("");
                setMoveAsCouncil(false);
              }}
              title="Move this thread to another category"
              className="text-xs text-indigo-400 transition-colors hover:text-indigo-300"
            >
              Move
            </button>
          )}
          {/* Thread author opens/closes the thread to sentinel accepted-reply
              proposals (chain commit b991fc9). Only meaningful while no reply is
              accepted; once one is, curation is moot. */}
          {isRoot && isActive && isMine(rootPost.author) &&
            (!metadata?.accepted_reply_id || metadata.accepted_reply_id === "0") &&
            permits(ForumMsgTypeUrls.SetThreadProposalsLock) && (
            <button
              onClick={() => handleSetProposalsLock(!metadata?.proposals_locked)}
              disabled={actionLoading === "proposals-lock"}
              title={metadata?.proposals_locked
                ? "Reopen this thread to sentinel answer proposals"
                : "Close this thread to sentinel answer proposals"}
              className="text-xs text-zinc-400 transition-colors hover:text-zinc-200 disabled:opacity-50"
            >
              {actionLoading === "proposals-lock"
                ? "..."
                : metadata?.proposals_locked ? "Reopen curation" : "Close curation"}
            </button>
          )}
          {/* Assign this reply a bounty share (bounty creator only). */}
          {canAssignBounty && (
            <button
              onClick={() => {
                setBountyAssignId(bountyAssignId === post.post_id ? null : post.post_id);
                setBountyReason("");
              }}
              title="Assign this reply a share of the bounty"
              className="text-xs text-amber-400 transition-colors hover:text-amber-300"
            >
              Award bounty
            </button>
          )}
          {/* Thread author accepts a reply as the answer (immediate). */}
          {canAcceptReply && (
            <button
              onClick={() => handleMarkAccepted(post.post_id, false)}
              disabled={actionLoading === `accept-${post.post_id}`}
              title={metadata?.accepted_reply_id && metadata.accepted_reply_id !== "0"
                ? "Make this the accepted answer instead"
                : "Mark this reply as the accepted answer"}
              className="text-xs text-emerald-400 transition-colors hover:text-emerald-300 disabled:opacity-50"
            >
              {actionLoading === `accept-${post.post_id}`
                ? "..."
                : metadata?.accepted_reply_id && metadata.accepted_reply_id !== "0"
                  ? "Accept instead"
                  : "Accept answer"}
            </button>
          )}
          {/* Thread author clears the accepted answer (chain commit b991fc9). */}
          {canClearAccepted && (
            <button
              onClick={handleClearAccepted}
              disabled={actionLoading === "clear-accepted"}
              title="Remove the accepted-answer mark from this reply"
              className="text-xs text-zinc-400 transition-colors hover:text-zinc-200 disabled:opacity-50"
            >
              {actionLoading === "clear-accepted" ? "..." : "Clear accepted"}
            </button>
          )}
          {/* Eligible sentinel proposes a reply as the answer on another
              member's thread; the author confirms/rejects or it auto-confirms. */}
          {canProposeReply && (
            <button
              onClick={() => handleMarkAccepted(post.post_id, true)}
              disabled={actionLoading === `accept-${post.post_id}`}
              title="Propose this reply as the accepted answer (sentinel curation)"
              className="text-xs text-amber-400 transition-colors hover:text-amber-300 disabled:opacity-50"
            >
              {actionLoading === `accept-${post.post_id}` ? "..." : "Propose answer"}
            </button>
          )}
          {/* Thread author resolves a sentinel's pending proposal. */}
          {canResolveProposal && (
            <>
              <button
                onClick={handleConfirmProposed}
                disabled={actionLoading === "confirm-proposal"}
                title="Confirm this proposed answer"
                className="text-xs text-emerald-400 transition-colors hover:text-emerald-300 disabled:opacity-50"
              >
                {actionLoading === "confirm-proposal" ? "..." : "Confirm answer"}
              </button>
              <button
                onClick={() => { setRejectFormOpen((v) => !v); setRejectReason(""); }}
                title="Reject this proposed answer"
                className="text-xs text-orange-400 transition-colors hover:text-orange-300"
              >
                Reject
              </button>
            </>
          )}
          {/* Community flag: report a spark for moderator review. Offered to any
              signed-in member except the author (who would Delete instead) on an
              active post. The chain enforces rate limits and de-dup. */}
          {isActive && !isAuthor && !!address && permits(ForumMsgTypeUrls.FlagPost) && (
            <button
              onClick={() => {
                setFlagFormId(flagFormId === post.post_id ? null : post.post_id);
                setFlagCategory(0);
                setFlagReasonText("");
              }}
              title="Flag this spark for moderator review"
              className="text-xs text-zinc-400 transition-colors hover:text-orange-400"
            >
              Flag
            </button>
          )}
          {/* Sentinel moderation. Authors already have Delete, so don't offer
              hiding one's own spark. */}
          {canHide && isActive && !isAuthor && (
            <button
              onClick={() => {
                setHideFormId(hideFormId === post.post_id ? null : post.post_id);
                setHideReason(0);
                setHideReasonText("");
              }}
              title="Hide this spark (sentinel moderation)"
              className="text-xs text-red-400 transition-colors hover:text-red-300"
            >
              Hide
            </button>
          )}
          {/* Thread author can dispute a sentinel's pin of a reply in their
              thread. Opens a jury appeal; the chain handles bond/unpin. */}
          {canDisputePin && (
            <button
              onClick={() => {
                setDisputeFormId(disputeFormId === post.post_id ? null : post.post_id);
                setDisputeReason("");
              }}
              title="Dispute this sentinel pin (thread author)"
              className="text-xs text-orange-400 transition-colors hover:text-orange-300"
            >
              Dispute pin
            </button>
          )}
          {isAuthor && (
            <button
              onClick={() => handleDelete(post.post_id)}
              disabled={actionLoading === `delete-${post.post_id}`}
              className="text-xs text-red-400 transition-colors hover:text-red-300 disabled:opacity-50"
            >
              {actionLoading === `delete-${post.post_id}` ? "..." : "Delete"}
            </button>
          )}
        </div>

        {/* Bounty award form: optional reason, recorded on-chain with the
            award. The escrow is split equally among all assigned awards at
            payout, so only the reason is collected here. */}
        {stakingPostId === post.post_id && isActive && (
          <StakeOnTarget
            compact
            defaultOpen
            onClose={() => setStakingPostId(null)}
            className="mt-3"
            targetType={StakeTargetType.FORUM_CONTENT}
            targetId={post.post_id}
            owner={post.author}
          />
        )}

        {federatingPostId === post.post_id && isRoot && (
          <div className="mt-3">
            <FederateContentForm
              contentType="forum_thread"
              localContentId={post.post_id}
              // A forum post has no separate title field, so the content
              // doubles as both; the author can edit either before sending.
              defaultTitle={post.content.slice(0, 120)}
              defaultBody={post.content}
              onDone={() => setFederatingPostId(null)}
              onCancel={() => setFederatingPostId(null)}
            />
          </div>
        )}
        {bountyAssignId === post.post_id && canAssignBounty && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-amber-800/50 bg-amber-950/20 p-3">
            <input
              type="text"
              value={bountyReason}
              onChange={(e) => setBountyReason(e.target.value)}
              placeholder="Reason (optional)"
              className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-800/50 px-2.5 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 focus:border-zinc-600 focus:outline-none"
            />
            <button
              onClick={() => handleAssignBounty(post.post_id)}
              disabled={actionLoading === `bounty-assign-${post.post_id}`}
              className="rounded-lg border border-amber-700/50 px-3 py-1.5 text-xs text-amber-400 transition-colors hover:border-amber-600 disabled:opacity-50"
            >
              {actionLoading === `bounty-assign-${post.post_id}` ? "Signing..." : "Assign award"}
            </button>
            <button
              onClick={() => setBountyAssignId(null)}
              className="text-xs text-zinc-500 hover:text-zinc-300"
            >
              Cancel
            </button>
          </div>
        )}

        {/* Pin dispute form (thread author). A reason is required and is
            recorded with the appeal for the jury to review. */}
        {disputeFormId === post.post_id && canDisputePin && (
          <div className="mt-3 space-y-2 rounded-lg border border-orange-900/50 bg-orange-950/20 p-3">
            <p className="text-[11px] text-zinc-400">
              Disputing opens a jury appeal of this sentinel pin. If the jury
              sides with you the pin is removed and the sentinel&apos;s bond is
              slashed. If it is upheld, the pin stays and the sentinel&apos;s
              bond is released.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={disputeReason}
                onChange={(e) => setDisputeReason(e.target.value)}
                placeholder="Why is this pin inappropriate? (required)"
                className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-800/50 px-2.5 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 focus:border-zinc-600 focus:outline-none"
              />
              <button
                onClick={() => handleDisputePin(post.post_id)}
                disabled={!disputeReason.trim() || actionLoading === `dispute-${post.post_id}`}
                className="rounded-lg border border-orange-800/50 px-3 py-1.5 text-xs text-orange-400 transition-colors hover:border-orange-700 disabled:opacity-50"
              >
                {actionLoading === `dispute-${post.post_id}` ? "Submitting..." : "Submit dispute"}
              </button>
              <button
                onClick={() => { setDisputeFormId(null); setDisputeReason(""); }}
                className="text-xs text-zinc-500 hover:text-zinc-300"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Reject-proposal form (thread author). A reason is recorded with the
            rejection for the proposing sentinel. */}
        {rejectFormOpen && canResolveProposal && (
          <div className="mt-3 space-y-2 rounded-lg border border-orange-900/50 bg-orange-950/20 p-3">
            <p className="text-[11px] text-zinc-400">
              Rejecting dismisses this sentinel&apos;s proposed answer. You can
              still accept a different reply yourself.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Why reject this proposal? (required)"
                className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-800/50 px-2.5 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 focus:border-zinc-600 focus:outline-none"
              />
              <button
                onClick={handleRejectProposed}
                disabled={!rejectReason.trim() || actionLoading === "reject-proposal"}
                className="rounded-lg border border-orange-800/50 px-3 py-1.5 text-xs text-orange-400 transition-colors hover:border-orange-700 disabled:opacity-50"
              >
                {actionLoading === "reject-proposal" ? "Submitting..." : "Submit rejection"}
              </button>
              <button
                onClick={() => { setRejectFormOpen(false); setRejectReason(""); }}
                className="text-xs text-zinc-500 hover:text-zinc-300"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Flag reason form. A reason is required, and "Other" must be
            explained in the free-text field. Mirrors the hide form but is a
            community report (no bond, no authority choice). */}
        {flagFormId === post.post_id && (
          <div className="mt-3 space-y-2 rounded-lg border border-orange-900/50 bg-orange-950/20 p-3">
            <p className="text-[11px] text-zinc-400">
              Flagging sends this spark to the moderator review queue. Repeated or
              false flags are rate-limited, and non-members pay a small spam tax
              per flag.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={flagCategory}
                onChange={(e) => setFlagCategory(parseInt(e.target.value, 10))}
                className="rounded-lg border border-zinc-700 bg-zinc-800/50 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-zinc-600 focus:outline-none"
              >
                <option value={0}>Select a reason...</option>
                {MODERATION_REASONS.map((r) => (
                  <option key={r.code} value={r.code}>{r.label}</option>
                ))}
              </select>
              <input
                type="text"
                value={flagReasonText}
                onChange={(e) => setFlagReasonText(e.target.value)}
                placeholder={flagCategory === REASON_OTHER ? "Reason (required)" : "Details (optional)"}
                className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-800/50 px-2.5 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 focus:border-zinc-600 focus:outline-none"
              />
              <button
                onClick={() => handleFlag(post.post_id)}
                disabled={
                  !flagCategory ||
                  (flagCategory === REASON_OTHER && !flagReasonText.trim()) ||
                  actionLoading === `flag-${post.post_id}`
                }
                className="rounded-lg border border-orange-800/50 px-3 py-1.5 text-xs text-orange-400 transition-colors hover:border-orange-700 disabled:opacity-50"
              >
                {actionLoading === `flag-${post.post_id}` ? "Flagging..." : "Submit flag"}
              </button>
              <button
                onClick={() => { setFlagFormId(null); setFlagCategory(0); setFlagReasonText(""); }}
                className="text-xs text-zinc-500 hover:text-zinc-300"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Hide reason form. A reason is required, and "Other" must be
            explained in the free-text field. */}
        {hideFormId === post.post_id && (
          <div className="mt-3 space-y-2 rounded-lg border border-red-900/50 bg-red-950/20 p-3">
            {/* Make the acting authority explicit and visible. When the account
                holds both roles, gov-hiding is an opt-in toggle (default:
                sentinel). Otherwise we label the single path the account is
                eligible for. Mirrors MsgHidePost.authority on the chain. */}
            {hideAuthorityIsAmbiguous ? (
              <div className="space-y-1.5">
                <label className="flex items-start gap-2 text-[11px] text-zinc-300">
                  <input
                    type="radio"
                    name={`hide-authority-${post.post_id}`}
                    checked={!hideAsCouncil}
                    onChange={() => setHideAsCouncil(false)}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="font-medium text-zinc-200">Hide as sentinel</span>
                    {" "}— commits your sentinel bond, author can appeal, self-correctable within the unhide window.
                  </span>
                </label>
                <label className="flex items-start gap-2 text-[11px] text-amber-300/80">
                  <input
                    type="radio"
                    name={`hide-authority-${post.post_id}`}
                    checked={hideAsCouncil}
                    onChange={() => setHideAsCouncil(true)}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="font-medium text-amber-300">Hide as committee</span>
                    {" "}— council hide: no bond committed, reversal only via a Commons Operations Committee proposal.
                  </span>
                </label>
              </div>
            ) : isEligibleSentinel ? (
              <p className="text-[11px] text-zinc-500">
                Acting as a bonded sentinel. This commits your sentinel bond and can
                be self-corrected within the unhide window.
              </p>
            ) : (
              <p className="text-[11px] text-amber-300/80">
                Acting as Commons Operations Committee. Recorded as a council hide:
                no sentinel bond is committed, and reversal goes through a council
                proposal rather than the sentinel self-correct window.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={hideReason}
                onChange={(e) => setHideReason(parseInt(e.target.value, 10))}
                className="rounded-lg border border-zinc-700 bg-zinc-800/50 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-zinc-600 focus:outline-none"
              >
                <option value={0}>Select a reason...</option>
                {MODERATION_REASONS.map((r) => (
                  <option key={r.code} value={r.code}>{r.label}</option>
                ))}
              </select>
              <input
                type="text"
                value={hideReasonText}
                onChange={(e) => setHideReasonText(e.target.value)}
                placeholder={hideReason === REASON_OTHER ? "Reason (required)" : "Details (optional)"}
                className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-800/50 px-2.5 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 focus:border-zinc-600 focus:outline-none"
              />
              <button
                onClick={() => handleHide(post.post_id)}
                disabled={
                  !hideReason ||
                  (hideReason === REASON_OTHER && !hideReasonText.trim()) ||
                  actionLoading === `hide-${post.post_id}`
                }
                className="rounded-lg border border-red-800/50 px-3 py-1.5 text-xs text-red-400 transition-colors hover:border-red-700 disabled:opacity-50"
              >
                {actionLoading === `hide-${post.post_id}` ? "Hiding..." : "Hide spark"}
              </button>
              <button
                onClick={() => {
                  setHideFormId(null);
                  setHideAsCouncil(false);
                }}
                className="text-xs text-zinc-500 hover:text-zinc-300"
              >
                Cancel
              </button>
            </div>
            <p className="text-[10px] text-zinc-500">
              Hiding commits part of your sentinel bond. You can self-correct from the Sentinel panel while the unhide window is open.
            </p>
          </div>
        )}

        {/* Lock form (root only). Reason is optional. */}
        {isRoot && lockFormOpen && (
          <div className="mt-3 space-y-2 rounded-lg border border-orange-900/50 bg-orange-950/20 p-3">
            {/* Dual-role accounts choose the acting authority, same as hide. */}
            {moderationAuthorityIsAmbiguous && (
              <div className="space-y-1.5">
                <label className="flex items-start gap-2 text-[11px] text-zinc-300">
                  <input
                    type="radio"
                    name={`lock-authority-${post.post_id}`}
                    checked={!lockAsCouncil}
                    onChange={() => setLockAsCouncil(false)}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="font-medium text-zinc-200">Lock as sentinel</span>
                    {" "}— commits your sentinel bond, the author can appeal, and you can unlock within the appeal window.
                  </span>
                </label>
                <label className="flex items-start gap-2 text-[11px] text-amber-300/80">
                  <input
                    type="radio"
                    name={`lock-authority-${post.post_id}`}
                    checked={lockAsCouncil}
                    onChange={() => setLockAsCouncil(true)}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="font-medium text-amber-300">Lock as committee</span>
                    {" "}— council lock: no bond committed, reversal only via a Commons Operations Committee proposal.
                  </span>
                </label>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={lockReason}
                onChange={(e) => setLockReason(e.target.value)}
                placeholder="Reason (optional)"
                className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-800/50 px-2.5 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 focus:border-zinc-600 focus:outline-none"
              />
              <button
                onClick={() => handleLock(post.post_id)}
                disabled={actionLoading === `lock-${post.post_id}`}
                className="rounded-lg border border-orange-800/50 px-3 py-1.5 text-xs text-orange-400 transition-colors hover:border-orange-700 disabled:opacity-50"
              >
                {actionLoading === `lock-${post.post_id}` ? "Locking..." : "Lock thread"}
              </button>
              <button
                onClick={() => setLockFormOpen(false)}
                className="text-xs text-zinc-500 hover:text-zinc-300"
              >
                Cancel
              </button>
            </div>
            <p className="text-[10px] text-zinc-500">
              Locking stops new replies. Sentinels need the lock rep tier and a higher bond; you can unlock within the appeal window.
            </p>
          </div>
        )}

        {/* Move form (root only). Reason and a destination category required. */}
        {isRoot && moveFormOpen && (
          <div className="mt-3 space-y-2 rounded-lg border border-indigo-900/50 bg-indigo-950/20 p-3">
            {/* Dual-role accounts choose the acting authority, same as hide. */}
            {moderationAuthorityIsAmbiguous && (
              <div className="space-y-1.5">
                <label className="flex items-start gap-2 text-[11px] text-zinc-300">
                  <input
                    type="radio"
                    name={`move-authority-${post.post_id}`}
                    checked={!moveAsCouncil}
                    onChange={() => setMoveAsCouncil(false)}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="font-medium text-zinc-200">Move as sentinel</span>
                    {" "}— commits your sentinel bond and the author can appeal.
                  </span>
                </label>
                <label className="flex items-start gap-2 text-[11px] text-amber-300/80">
                  <input
                    type="radio"
                    name={`move-authority-${post.post_id}`}
                    checked={moveAsCouncil}
                    onChange={() => setMoveAsCouncil(true)}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="font-medium text-amber-300">Move as committee</span>
                    {" "}— council move: no bond committed, reversal only via a Commons Operations Committee proposal.
                  </span>
                </label>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={moveCategoryId}
                onChange={(e) => setMoveCategoryId(e.target.value)}
                className="rounded-lg border border-zinc-700 bg-zinc-800/50 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-zinc-600 focus:outline-none"
              >
                <option value="">Move to category...</option>
                {allCategories
                  .filter((c) => c.category_id !== post.category_id)
                  .map((c) => (
                    <option key={c.category_id} value={c.category_id}>{c.title}</option>
                  ))}
              </select>
              <input
                type="text"
                value={moveReason}
                onChange={(e) => setMoveReason(e.target.value)}
                placeholder="Reason (required)"
                className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-800/50 px-2.5 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 focus:border-zinc-600 focus:outline-none"
              />
              <button
                onClick={() => handleMove(post.post_id)}
                disabled={
                  !moveCategoryId ||
                  !moveReason.trim() ||
                  actionLoading === `move-${post.post_id}`
                }
                className="rounded-lg border border-indigo-700/50 px-3 py-1.5 text-xs text-indigo-400 transition-colors hover:border-indigo-600 disabled:opacity-50"
              >
                {actionLoading === `move-${post.post_id}` ? "Moving..." : "Move thread"}
              </button>
              <button
                onClick={() => setMoveFormOpen(false)}
                className="text-xs text-zinc-500 hover:text-zinc-300"
              >
                Cancel
              </button>
            </div>
            <p className="text-[10px] text-zinc-500">
              Threads carrying a reserved tag can&apos;t be moved by sentinels.
            </p>
          </div>
        )}

        {/* Always mounted on the root (it self-hides when unbonded, matching
            the blog detail view); replies only when the bond index says one
            exists, to avoid per-reply queries. */}
        {(isRoot || bondedIds.has(post.post_id)) && (
          <AuthorBondPanel
            postId={post.post_id}
            targetType={FORUM_AUTHOR_BOND}
            noun={isRoot ? "spark" : "reply"}
          />
        )}
      </div>
    );
  };

  return (
    <div>
      {/* Back button */}
      <button onClick={onBack} className="mb-4 flex items-center gap-1 text-sm text-zinc-400 transition-colors hover:text-zinc-200">
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
        </svg>
        Back
      </button>

      <ActionBanner message={actionError} onDismiss={clearError} className="mb-4" />
      <ActionBanner
        // A later failure supersedes an earlier success: showing both at once
        // reads as though the failed action succeeded.
        message={actionError ? null : notice}
        tone="success"
        onDismiss={() => setNotice(null)}
        className="mb-4"
      />

      {/* Thread header with follow / bounty info */}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <button
            onClick={handleFollow}
            disabled={actionLoading === "follow"}
            className={`rounded-lg border px-3 py-1.5 text-xs transition-colors disabled:opacity-50 ${
              isFollowing
                ? "border-indigo-600 bg-indigo-600/15 text-indigo-400 hover:bg-indigo-600/25"
                : "border-zinc-700 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"
            }`}
          >
            {actionLoading === "follow" ? "..." : isFollowing ? "Following" : "Follow"}
          </button>
          <span className="text-xs text-zinc-500">{followCount} follower{followCount !== "1" ? "s" : ""}</span>
        </div>
        {anonPhase && <span className="text-xs text-zinc-400">{SHIELD_PHASE_LABELS[anonPhase]}</span>}
        {rootPost.locked && (
          <span className="rounded-lg border border-red-800/50 bg-red-900/15 px-3 py-1.5 text-xs text-red-400">
            Locked{rootPost.lock_reason ? `: ${rootPost.lock_reason}` : ""}
          </span>
        )}
      </div>

      <div className="mb-4">
        <AnonymousToggle
          typeUrl={ForumMsgTypeUrls.UpvotePost}
          checked={anonVotes}
          onChange={setAnonVotes}
          shield={shield}
          label="Vote anonymously"
          note="One anonymous vote per post, up or down. Each vote takes about 10 seconds to prove."
        />
      </div>

      {/* Bounty lifecycle: view the active bounty and its assigned awards;
          create / increase / cancel / pay out for the authorized roles. */}
      <BountyPanel
        threadId={threadId}
        bounty={bounty}
        isThreadAuthor={isThreadAuthor}
        onChanged={fetchData}
      />

      {/* Root post */}
      {renderPost(rootPost, true)}

      {/* Reply button for root */}
      {!rootPost.locked && (
        <div className="mt-3">
          {canReply ? (
            !showReplyForm ? (
              <button
                onClick={() => { setReplyToId(threadId); setShowReplyForm(true); }}
                className="sd-btn-ember px-4 py-2"
              >
                Reply
              </button>
            ) : (
              <CreatePostForm
                mode="reply"
                parentId={replyToId}
                categoryId={rootPost.category_id}
                rootId={threadId}
                inheritedTags={rootPost.tags ?? []}
                onCreated={handleReplyCreated}
                onCancel={() => setShowReplyForm(false)}
              />
            )
          ) : (
            <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3 text-sm text-zinc-500">
              {adminOnlyWrite ? (
                "This channel is restricted. Only administrators can post here."
              ) : (
                <>
                  Replies in this channel are open to members. Ask any existing{" "}
                  <Link href="/contribute?view=members" className="text-indigo-400 underline hover:text-indigo-300">
                    member
                  </Link>
                  {" "}to invite you in.
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Replies */}
      {replies.length > 0 && (
        <div className="mt-6">
          <h3 className="mb-3 text-sm font-semibold text-zinc-300">
            {replies.length} Repl{replies.length === 1 ? "y" : "ies"}
          </h3>
          <div className="space-y-2">
            {replies.map((reply) => renderPost(reply, false))}
          </div>
        </div>
      )}
    </div>
  );
}
