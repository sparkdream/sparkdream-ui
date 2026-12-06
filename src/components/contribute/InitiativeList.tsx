"use client";

import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useWallet } from "@/contexts/WalletContext";
import {
  listRepInitiatives,
  initiativesByProject,
  availableInitiatives,
  initiativesByAssignee,
  initiativesByCreator,
  initiativesOfferedTo,
  listRepProjects,
  initiativeConviction,
  listRepMembers,
  reverseResolveName,
  stakesByTarget,
  getRepParams,
} from "@/lib/api";
import type { InitiativeSortKey } from "@/lib/api";
import { truncateAddress, formatDurationApprox, formatSpark, formatTime, parseSparkToUspark } from "@/lib/utils";
import { useChainConfig } from "@/contexts/ChainConfigContext";
import { useBlockClock, formatBlockEta } from "@/hooks/useBlockClock";
import { useProjectOps } from "@/hooks/useProjectOps";
import { useIsActiveMember } from "@/hooks/useIsActiveMember";
import { projectReviewCommittee } from "@/lib/projectCouncil";
import { useDisplayName } from "@/hooks/useDisplayName";
import { buildCreateTagMsgs, useCanCreateTags, useTagRegistry } from "@/lib/tags";
import TagPicker from "@/components/contribute/TagPicker";
import { RepMsgTypeUrls } from "@/lib/tx";
import CopyableAddress from "@/components/CopyableAddress";
import ActionBanner from "@/components/ActionBanner";
import { AddressInput, useResolvedAddress } from "@/components/permissions/fields";
import { useIsRepMember } from "@/hooks/useIsRepMember";
import { loadRepMember } from "@/lib/repMember";
import { useConvictionClock } from "@/hooks/useConvictionClock";
import type { Initiative, RepMember, RepProject, RepStake } from "@/types/rep";
import {
  INITIATIVE_STATUS_LABELS,
  INITIATIVE_TIER_LABELS,
  INITIATIVE_CATEGORY_LABELS,
  InitiativeStatus,
  InitiativeTier,
  InitiativeCategory,
  StakeTargetType,
  CriteriaType,
  CriteriaTypeValue,
  CRITERIA_TYPE_LABELS,
  liveOffer,
} from "@/types/rep";
import {
  initiativeTierFromJSON,
  initiativeCategoryFromJSON,
} from "@sparkdreamnft/sparkdreamjs/sparkdream/rep/v1/initiative";
import { stakeTargetTypeFromJSON } from "@sparkdreamnft/sparkdreamjs/sparkdream/rep/v1/stake";
import SearchableSelect from "@/components/contribute/SearchableSelect";
import SearchField from "@/components/contribute/SearchField";
import TrendingRailCard from "@/components/contribute/TrendingRailCard";
import InitiativeReviewPanel from "@/components/contribute/InitiativeReviewPanel";
import InitiativeChallengePanel from "@/components/contribute/InitiativeChallengePanel";
import InitiativeBountyPanel from "@/components/contribute/InitiativeBountyPanel";
import InitiativeSparkPanel from "@/components/contribute/InitiativeSparkPanel";
import { useSearchShortcut } from "@/hooks/useSearchShortcut";
import ErrorState from "@/components/ErrorState";
import Discussions from "@/components/forum/Discussions";
import { isMissingEndpoint, txErrorMessage } from "@/lib/errors";
import { useDreamDenom } from "@/hooks/useDreamDenom";
import ContentLicenseNotice from "@/components/license/ContentLicenseNotice";
import { useMyAliases } from "@/hooks/useMyAliases";
import { deferEffect } from "@/lib/deferEffect";

type Tab = "all" | "available" | "offered" | "mine" | "authored";

// Terminal statuses: nothing further can happen to an initiative in one of
// these. They're hidden by default so finished and retired work (including
// initiatives superseded by a recreated one) doesn't crowd out live work.
//
// Releasing an assignment is deliberately absent. It used to land here as
// ABANDONED; since chain commit 50c6fb6 it returns the initiative to OPEN with
// its conviction intact, so it belongs in the live list where someone can pick
// it up, not hidden behind the "show closed" toggle.
const CLOSED_STATUSES = new Set<string>([
  InitiativeStatus.COMPLETED,
  InitiativeStatus.REJECTED,
  InitiativeStatus.CLOSED,
]);

// Statuses the Operations Committee can force an assignment out of, from
// Keeper.UnassignInitiative. The assignee's own release stops at ASSIGNED: once
// work is submitted they have to see the round out or ask the committee. A
// CHALLENGED initiative is frozen for everyone until the challenge resolves.
const RELEASABLE_STATUSES = new Set<string>([
  InitiativeStatus.ASSIGNED,
  InitiativeStatus.SUBMITTED,
  InitiativeStatus.IN_REVIEW,
]);

// Statuses Keeper.CloseInitiative accepts. CHALLENGED is excluded for the same
// reason: the budget cannot be returned while a jury may still order a payout.
const CLOSABLE_STATUSES = new Set<string>([
  InitiativeStatus.OPEN,
  InitiativeStatus.ASSIGNED,
  InitiativeStatus.SUBMITTED,
  InitiativeStatus.IN_REVIEW,
]);

// When an IN_REVIEW initiative pays out, and how long that is from now.
//
// This is the one point in the lifecycle the chain puts a clock on. The
// EndBlocker completes every IN_REVIEW initiative whose challenge_period_end
// it has reached (x/rep/keeper/abci.go, step 3), so the block is scheduled
// rather than inferred. Every other transition waits on a person: OPEN waits
// for someone to take the work, ASSIGNED for them to submit, SUBMITTED for
// conviction to clear its thresholds, and none of those has a deadline to
// show. The review deadline and a challenge's response deadline are real
// clocks too, but they belong to the panels that know whether they still
// apply — the gate may already be satisfied, the challenge already answered.
//
// Conditional on nobody challenging first, which is what the window is for;
// the wording says so rather than promising a payout.
function CompletionSchedule({
  initiative,
  detail,
}: {
  initiative: Initiative;
  detail?: boolean;
}) {
  const clock = useBlockClock();
  const end = initiative.challenge_period_end;
  if (initiative.status !== InitiativeStatus.IN_REVIEW || !end || end === "0") return null;

  const eta = formatBlockEta(clock, end);
  // Reached but not yet swept: the EndBlocker runs at the end of the block, and
  // a stale clock can sit a poll behind, so "due" covers both.
  const due = clock !== null && !eta;
  const block = `block ${Number(end).toLocaleString()}`;

  if (detail) {
    return (
      <p className="mt-3 rounded-lg border border-indigo-500/20 bg-indigo-500/[0.06] px-3 py-2 text-xs text-indigo-200/90">
        {due ? (
          <>Completing now. The next block pays out the budget and releases every stake.</>
        ) : (
          <>
            Completes {eta ? `${eta}, ` : ""}when the challenge window closes at {block}. That
            block pays out the budget and releases every stake, unless someone challenges the
            work first.
          </>
        )}
      </p>
    );
  }

  return (
    <>
      <span className="text-zinc-700">·</span>
      <span
        className={due ? "text-amber-400" : "text-indigo-300/90"}
        title={
          due
            ? `The challenge window closed at ${block}. The next block completes this initiative and pays out.`
            : `Unchallenged, the chain completes this initiative and pays out at ${block}.`
        }
      >
        {due ? "Completing now" : eta ? `Completes ${eta}` : `Completes at ${block}`}
      </span>
    </>
  );
}

function statusColor(status: string): string {
  switch (status) {
    case InitiativeStatus.OPEN: return "bg-blue-500/15 text-blue-400";
    case InitiativeStatus.ASSIGNED: return "bg-yellow-500/15 text-yellow-400";
    case InitiativeStatus.SUBMITTED: return "bg-purple-500/15 text-purple-400";
    case InitiativeStatus.IN_REVIEW: return "bg-indigo-500/15 text-indigo-400";
    case InitiativeStatus.CHALLENGED: return "bg-red-500/15 text-red-400";
    case InitiativeStatus.COMPLETED: return "bg-emerald-500/15 text-emerald-400";
    case InitiativeStatus.REJECTED: return "bg-red-500/15 text-red-400";
    case InitiativeStatus.CLOSED: return "bg-zinc-500/15 text-zinc-400";
    default: return "bg-zinc-800/50 text-zinc-400";
  }
}

// Average reputation a member brings to an initiative, mirroring
// AssignInitiativeToMember: the mean of their scores on the initiative's tags
// (a missing tag counts as zero), or the mean of all their scores when the
// initiative carries no tags. Used to show who the chain will accept before a
// signature is spent finding out.
function avgReputationFor(member: RepMember, tags: string[]): number {
  const scores = member.reputation_scores || {};
  if (tags.length > 0) {
    const total = tags.reduce((sum, tag) => sum + (parseFloat(scores[tag] || "0") || 0), 0);
    return total / tags.length;
  }
  const values = Object.values(scores);
  if (values.length === 0) return 0;
  return values.reduce((sum, v) => sum + (parseFloat(v) || 0), 0) / values.length;
}

// Cheapest tier first. Order matters: the create form picks the first tier
// whose budget ceiling covers what was typed, which is also the tier with the
// lowest reputation floor that can hold the work.
const TIER_ORDER = [
  InitiativeTier.APPRENTICE,
  InitiativeTier.STANDARD,
  InitiativeTier.EXPERT,
  InitiativeTier.EPIC,
];

// The two chain-enforced halves of a tier, read from rep params.
type TierConfig = {
  /** Average reputation an assignee needs on the initiative's tags. */
  minRep: number;
  /** Largest budget the tier accepts, in micro-DREAM. */
  maxBudgetMicro: bigint;
  /** Treasury SPARK (reserved plus group-sponsored) one initiative of the
   * tier may carry, in uspark (chain v1.1.2). Zero = none. */
  maxSparkMicro: bigint;
};

// Reputation reads as a whole number at these magnitudes (tier floors are
// 0/25/100/250); a member mid-climb keeps one decimal rather than rounding to
// a figure that looks like it clears a floor it doesn't.
function fmtRep(rep: number): string {
  return Number.isInteger(rep) ? rep.toString() : rep.toFixed(1);
}

function tierColor(tier: string): string {
  switch (tier) {
    case InitiativeTier.EPIC: return "bg-amber-500/15 text-amber-400";
    case InitiativeTier.EXPERT: return "bg-purple-500/15 text-purple-400";
    case InitiativeTier.STANDARD: return "bg-blue-500/15 text-blue-400";
    default: return "bg-zinc-500/15 text-zinc-300";
  }
}

function formatDream(amount: string): string {
  if (!amount || amount === "0") return "0";
  const n = BigInt(amount);
  const divisor = BigInt(1000000);
  const whole = n / divisor;
  const frac = n % divisor;
  // Whole DREAM once the amount is large enough that decimals are noise, but
  // never rounded down to a bare "0": integer division rendered a real 0.43
  // DREAM position as "0", which reads as no position at all. Sub-DREAM
  // amounts keep their full micro-DREAM fraction, and amounts in between keep
  // two decimals so a position and the pool it sits in agree.
  if (frac === BigInt(0) || whole >= BigInt(1000)) return whole.toLocaleString();
  const digits = whole > BigInt(0) ? 2 : 6;
  const fracStr = frac.toString().padStart(6, "0").slice(0, digits).replace(/0+$/, "");
  return fracStr ? `${whole.toLocaleString()}.${fracStr}` : whole.toLocaleString();
}

// Same as formatDream but keeps the sub-DREAM fraction. Used where the exact
// micro-DREAM figure matters — the unstake Max value and the position it fills —
// so a Max on a 1,500,000 micro-DREAM position reads "1.5" rather than "1".
function formatDreamExact(amount: string): string {
  if (!amount || amount === "0") return "0";
  const n = BigInt(amount);
  const divisor = BigInt(1000000);
  const whole = n / divisor;
  const frac = n % divisor;
  if (frac === BigInt(0)) return whole.toLocaleString();
  return `${whole.toLocaleString()}.${frac.toString().padStart(6, "0").replace(/0+$/, "")}`;
}

// Conviction figures in the stake panel. Conviction is the square root of
// micro-DREAM, so the numbers are small next to the DREAM amounts beside them
// and rounding to whole units would erase a modest position entirely.
function formatConviction(n: number): string {
  return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

// Micro-DREAM as DREAM, rounded up to two decimals. Used where the figure is
// quoted as an amount that suffices: rounding down would name a number that
// falls just short.
function formatDreamCeil(micro: number): string {
  return (Math.ceil(micro / 10_000) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 });
}

// Exact micro-DREAM from what is in the amount field.
//
// Micro-DREAM is the chain's unit and the field holds decimal DREAM, so the
// conversion is a six-place decimal shift — done on the STRING, because the
// float route silently loses the tail: parseFloat("563.289123") * 1e6 is
// 563289122.9999999, and flooring that stakes one micro-DREAM less than was
// asked for. That one-micro shortfall is what left a dust remainder behind
// every "stake the whole headroom" and every "withdraw the whole position".
//
// Digits past the sixth are truncated rather than rounded: the chain cannot
// represent them, and rounding up would ask for more than the user typed.
// Anything that isn't a plain decimal returns 0, and every caller already
// guards on a positive amount.
function parseDreamToMicro(input: string): bigint {
  const m = /^\s*(\d*)(?:\.(\d*))?\s*$/.exec(input);
  if (!m || (!m[1] && !m[2])) return BigInt(0);
  const whole = m[1] || "0";
  const frac = (m[2] || "").slice(0, 6).padEnd(6, "0");
  return BigInt(whole) * BigInt(1_000_000) + BigInt(frac);
}

// Plain, unlocalized DREAM string for FILLING the amount input, as opposed to
// displaying a figure: no thousands separators (parseDreamToMicro rejects them)
// and the whole micro-DREAM figure, down to the last digit. Both fills need
// that exactness — Max withdraws the position to nothing, and Use stakes the
// conviction headroom to nothing — and a rounded fill leaves a remainder behind
// that takes a second transaction to clear.
function dreamInputExact(micro: bigint): string {
  const divisor = BigInt(1_000_000);
  const whole = micro / divisor;
  const frac = (micro % divisor).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole.toString();
}

// The mirror of formatDreamCeil: rounded DOWN, for a figure quoted as "this
// much of your entry still counts". Rounding up there would name a number that
// overshoots the very cap it is steering the user away from. Amounts under a
// hundredth of a DREAM keep their decimals rather than collapsing to a bare 0.
// This is for DISPLAY only — what the Use button fills is the exact figure, via
// dreamInputExact.
function formatDreamFloor(micro: number): string {
  const m = Math.max(0, Math.floor(micro));
  if (m >= 10_000) {
    return (Math.floor(m / 10_000) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 });
  }
  return (m / 1e6).toLocaleString(undefined, { maximumFractionDigits: 6 });
}

// Conviction the way the chain computes it (x/rep/keeper/stake_conviction.go).
// Three steps, and skipping any of them makes the number wrong:
//   1. each stake matures linearly, reaching full weight after two half-lives;
//   2. a staker's matured total is sqrt-damped ONCE, over their aggregate — so
//      splitting a position across several stakes buys nothing;
//   3. the result is capped at max_conviction_share_per_member of what the
//      initiative requires, so no single member can carry an initiative.
// The chain also applies a reputation multiplier (1 + rep/1000) that would cost
// a per-tag reputation query per staker to reproduce, so it is left out here.
// Dropping a multiplier >= 1 makes every figure below a floor: it never
// overstates a staker's contribution, and it is exact whenever the cap binds —
// which is the case that matters most, since a capped staker can withdraw a
// large slice of their DREAM without moving conviction at all.
type ConvictionParams = {
  halfLifeSeconds: number;
  maxSharePerMember: number;
  // Fraction of the threshold that must come from members unaffiliated with the
  // work. The self-assigned figure applies when the assignee is also the project
  // creator: the two internal roles collapse into one party, so the community
  // alone has to vouch (CanCompleteInitiative).
  externalRatio: number;
  selfAssignedExternalRatio: number;
};

// How often the expanded card re-reads authoritative conviction. Deliberately
// slow: the chain's own refresh cadence for a maturing initiative is the
// maturity window over 8 (tens of minutes at default params), and the client
// interpolates continuously between reads, so a faster poll would buy precision
// the underlying number does not have. What it is really for is picking up
// OTHER members' stakes, which arrive at human speed.
const LIVE_CONVICTION_POLL_MS = 60_000;

// Chain defaults (conviction_half_life_epochs 3 x epoch_blocks 300 x ~6s per
// block; max_conviction_share_per_member 0.35). Used until rep params load, and
// as the fallback on an older node that doesn't return them.
//
// Keep these in step with x/rep DefaultParams. A stale fallback here is not
// cosmetic: the self-assigned ratio sat at 1 long after the chain moved to
// 0.75, so every card rendered before params arrived showed a harsher gate
// than the one the chain actually enforces.
const DEFAULT_CONVICTION_PARAMS: ConvictionParams = {
  halfLifeSeconds: 3 * 300 * 6,
  maxSharePerMember: 0.35,
  externalRatio: 0.5,
  selfAssignedExternalRatio: 0.75,
};

// Weight of one stake at `nowSeconds`: 0 when just placed, 1 once held for two
// half-lives. Mirrors the chain's linear stand-in for exponential decay. Stake
// created_at is a unix timestamp (unlike the block-height *_at fields
// elsewhere), so wall-clock time is the right comparison.
function stakeTimeFactor(createdAt: string, nowSeconds: number, halfLifeSeconds: number): number {
  const created = parseInt(createdAt || "0", 10);
  if (!Number.isFinite(created) || halfLifeSeconds <= 0) return 0;
  return Math.min(1, Math.max(0, nowSeconds - created) / (2 * halfLifeSeconds));
}

// Conviction from an already-matured micro-DREAM aggregate: the sqrt damping
// and the per-member cap, with the maturity walk already done by the caller.
function convictionFromMatured(
  maturedMicro: number,
  requiredConviction: number,
  params: ConvictionParams,
): number {
  const damped = Math.sqrt(Math.max(0, maturedMicro));
  const cap = requiredConviction * params.maxSharePerMember;
  return cap > 0 ? Math.min(damped, cap) : damped;
}

// One staker's conviction contribution to an initiative: sqrt of their matured
// micro-DREAM aggregate, capped at their share ceiling.
function stakerConviction(
  stakes: { amount: string; created_at: string }[],
  requiredConviction: number,
  nowSeconds: number,
  params: ConvictionParams,
): number {
  let raw = 0;
  for (const s of stakes) {
    const amt = Number(s.amount || "0");
    if (!(amt > 0)) continue;
    raw += amt * stakeTimeFactor(s.created_at, nowSeconds, params.halfLifeSeconds);
  }
  return convictionFromMatured(raw, requiredConviction, params);
}

// The position left after withdrawing `amountMicro`, walking stakes in the same
// order handleUnstake drains them (oldest id first, each emptied before the
// next) so a projection describes the transaction the button actually sends.
// A partially drained stake keeps its created_at: the chain reduces it in place
// rather than replacing it, so its maturity carries over.
function stakesAfterWithdrawal(
  mine: RepStake[],
  amountMicro: bigint,
): { amount: string; created_at: string }[] {
  let remaining = amountMicro;
  const left: { amount: string; created_at: string }[] = [];
  for (const s of mine) {
    const amt = BigInt(s.amount || "0");
    if (amt <= BigInt(0)) continue;
    const take = remaining >= amt ? amt : remaining;
    remaining -= take;
    const rest = amt - take;
    if (rest > BigInt(0)) left.push({ amount: rest.toString(), created_at: s.created_at });
  }
  return left;
}

// Sorting happens chain-side: sort_by orders the complete initiative set
// before pagination, so a sorted first page is a true global first page and
// "Load more" continues in the same order. Newest/oldest use plain id order
// (ids are monotonic, so id order is creation order). The chain sorts status
// in enum order (actionable states first, terminal last), tier in enum order
// (Apprentice→Epic, reversed here for "highest first"), and conviction by the
// current/required completion ratio with ratioless initiatives always last.
type InitiativeSort =
  | "newest"
  | "oldest"
  | "status"
  | "reward-desc"
  | "reward-asc"
  | "conviction-desc"
  | "tier-desc";

const INITIATIVE_SORT_LABELS: Record<InitiativeSort, string> = {
  newest: "Newest first",
  oldest: "Oldest first",
  status: "Status",
  "reward-desc": "Reward: high to low",
  "reward-asc": "Reward: low to high",
  "conviction-desc": "Conviction: closest to done",
  "tier-desc": "Tier: highest first",
};

const INITIATIVE_SORT_QUERY: Record<InitiativeSort, { sortBy?: InitiativeSortKey; reverse: boolean }> = {
  newest: { reverse: true },
  oldest: { reverse: false },
  status: { sortBy: "status", reverse: false },
  "reward-desc": { sortBy: "budget", reverse: true },
  "reward-asc": { sortBy: "budget", reverse: false },
  "conviction-desc": { sortBy: "conviction", reverse: true },
  "tier-desc": { sortBy: "tier", reverse: true },
};

// Conviction meter — the primary per-row signal: how much conviction an
// initiative has gathered against the threshold it must clear to complete, as a
// percentage, a current/required figure, and a progress bar. An initiative with
// no required conviction (the permissionless ones) has no threshold to track, so
// it shows a muted note instead.
//
// The bar is the threshold, filled with what counts toward completion: inside
// conviction (from the work's own circle) in a light tint on the left, capped
// at the share external conviction is not required to cover, then external
// conviction solid on the right, then what is missing, with missing external
// conviction outlined in amber. The percentage is the counted share, so an
// initiative whose total is over the threshold but whose external part is
// short reads below 100%. Your own conviction is in the tooltip. Everything is
// conviction, not DREAM.
//
// This deliberately does NOT show DREAM staked against the initiative's budget.
// The two are different quantities (a budget of 80 DREAM against a threshold of
// 1788.85, a sqrt-damped score), and staked/budget saturates: three initiatives
// backed by 120, 180 and 190 DREAM all read "100% of an 80 DREAM budget" while
// their conviction was 66%, 132% and 66%. The DREAM behind an initiative stays
// available in the tooltip and in the expanded row.
//
// Conviction comes off the initiative itself, refreshed every block by the rep
// EndBlocker, so the percentage needs no per-row query and never renders a
// placeholder. Only `yours` depends on the stakes query.
function ConvictionMeter({
  current = 0,
  required = 0,
  yours = 0,
  externalCurrent = 0,
  externalRequired = 0,
  externalRatio = 0,
  selfAssigned = false,
  poolMicro,
  budgetMicro = BigInt(0),
  released = false,
}: {
  current?: number;
  required?: number;
  yours?: number;
  externalCurrent?: number;
  externalRequired?: number;
  /** Share of the threshold that must come from unaffiliated members. */
  externalRatio?: number;
  /** The assignee authored the initiative or created its project, which
   *  raises the share to self_assigned_external_conviction_ratio. */
  selfAssigned?: boolean;
  poolMicro?: bigint;
  budgetMicro?: bigint;
  released?: boolean;
}) {
  const dream = useDreamDenom();
  const fmtConv = (n: number) => Math.round(n).toLocaleString();
  const fmtDream = (n: bigint) => formatDream(n.toString());
  if (released) {
    return (
      <div className="w-full" title="Threshold met, initiative completed and stakes returned">
        <div className="flex items-baseline justify-between gap-2 font-mono text-[11px]">
          <span className="font-semibold text-emerald-400">Complete</span>
          <span className="truncate text-zinc-500">{fmtConv(required)} conviction</span>
        </div>
        <div className="mt-1.5 h-1.5 rounded-full bg-emerald-400/30" />
      </div>
    );
  }
  if (!(required > 0)) {
    return <div className="text-xs text-zinc-600">No conviction threshold</div>;
  }
  // Two gates on one total, both from CanCompleteInitiative: the total must
  // reach the threshold AND at least externalRequired of it must come from
  // members unaffiliated with the work. Inside conviction can therefore only
  // ever cover required - externalRequired of the threshold, so the bar counts
  // it up to there: inside (light, left), outside (solid, right), then what is
  // missing. Inside conviction beyond its share fills nothing, which is why an
  // initiative over 100% in total can still be short.
  const showExternal = externalRequired > 0;
  const insideTotal = Math.max(0, current - Math.max(externalCurrent, 0));
  const insideCap = showExternal ? Math.max(0, required - externalRequired) : required;
  const insideCounted = showExternal ? Math.min(insideTotal, insideCap) : 0;
  const outsideCounted = showExternal
    ? Math.min(Math.max(externalCurrent, 0), required - insideCounted)
    : Math.min(Math.max(current, 0), required);
  const counted = insideCounted + outsideCounted;
  const missing = Math.max(0, required - counted);
  const externalMissing = showExternal ? Math.max(0, externalRequired - externalCurrent) : 0;
  const externalMissingShown = Math.min(externalMissing, missing);
  const otherMissing = Math.max(0, missing - externalMissingShown);
  const insideBeyondShare = Math.max(0, insideTotal - insideCounted);
  const met = missing <= 0 && externalMissing <= 0;
  const pct = (n: number) => (n / required) * 100;

  const fillColor = met ? "bg-emerald-400" : "bg-indigo-400";
  const textColor = met ? "text-emerald-400" : externalMissing > 0 ? "text-amber-400" : "text-indigo-300";
  const backing =
    poolMicro !== undefined
      ? `\nBacked by ${fmtDream(poolMicro)} ${dream}${
          budgetMicro > BigInt(0) ? ` toward a ${fmtDream(budgetMicro)} ${dream} budget` : ""
        }.`
      : "";
  const ratioText = externalRatio > 0 ? `${Math.round(externalRatio * 100)}%` : "part";
  const tooltip = [
    `Counted toward completion: ${fmtConv(counted)} of ${fmtConv(required)} (total staked conviction ${fmtConv(current)}).`,
    showExternal
      ? `External conviction (solid) comes from members unaffiliated with the work: not the assignee, the initiative's author, the project's creator, or members linked to them by invitation. At least ${ratioText} of the threshold (${fmtConv(externalRequired)}) must be external${
          selfAssigned ? ", raised from the usual share because the assignee authored the initiative or runs its project" : ""
        }. External now: ${fmtConv(externalCurrent)}.`
      : "",
    showExternal
      ? `Inside conviction (light) counts for at most the remaining ${fmtConv(insideCap)}. Inside now: ${fmtConv(insideTotal)}${
          insideBeyondShare > 0 ? `, of which ${fmtConv(insideBeyondShare)} is beyond that share and counts for nothing` : ""
        }.`
      : "",
    yours > 0 ? `Yours: ${fmtConv(yours)}.` : "",
  ]
    .filter(Boolean)
    .join("\n") + backing;

  return (
    <div className="w-full" title={tooltip}>
      <div className="flex items-baseline justify-between gap-2 font-mono text-[11px]">
        <span className={`font-semibold ${textColor}`}>{Math.floor(pct(counted))}%</span>
        {/* Unit spelled out. Bare figures next to a "80 DREAM" budget on the
            metadata line above read as DREAM, and a conviction score is a
            different quantity an order of magnitude larger. */}
        <span className="truncate text-zinc-500">
          {fmtConv(counted)} / {fmtConv(required)} conviction
        </span>
      </div>
      <div className="mt-1.5 flex h-1.5 gap-px overflow-hidden rounded-full bg-zinc-700/50">
        {insideCounted > 0 && (
          <div className={`h-full ${fillColor} opacity-40`} style={{ width: `${pct(insideCounted)}%` }} />
        )}
        {outsideCounted > 0 && <div className={`h-full ${fillColor}`} style={{ width: `${pct(outsideCounted)}%` }} />}
        {/* What is missing, the external part marked so it reads as the
            external gate rather than as plain unfilled bar. */}
        {externalMissingShown > 0 && (
          <div
            className="h-full rounded-sm border border-dashed border-amber-400/80 bg-amber-400/10"
            style={{ width: `${pct(externalMissingShown)}%` }}
          />
        )}
        {otherMissing > 0 && <div className="h-full" style={{ width: `${pct(otherMissing)}%` }} />}
      </div>
      {showExternal && !met && (
        <div className={`mt-1 truncate font-mono text-[10px] ${externalMissing > 0 ? "text-amber-400" : "text-zinc-500"}`}>
          {externalMissing > 0
            ? `${fmtConv(externalMissing)} external conviction missing${selfAssigned ? " (self-assigned)" : ""}`
            : `${fmtConv(missing)} conviction missing`}
        </div>
      )}
    </div>
  );
}

// One row of the acceptance-criteria editor. `id` is what a challenger cites
// and what a reviewer's per-criterion verdict answers, so it is authored
// explicitly rather than generated from the question text.
type CriteriaDraft = {
  id: string;
  question: string;
  type: string;
  required: boolean;
  howToVerify: string;
};

const EMPTY_CRITERIA_DRAFT: CriteriaDraft = {
  id: "",
  question: "",
  type: CriteriaType.BINARY,
  required: true,
  howToVerify: "",
};

// Chain-side limits from x/rep/types/accountability_defaults.go. Enforced here
// so the form refuses what ValidateAcceptanceCriteria would reject at creation,
// where the criteria are already immutable.
const MAX_ACCEPTANCE_CRITERIA = 20;
const MAX_CRITERIA_ID_LENGTH = 64;
const MAX_CRITERIA_QUESTION_LENGTH = 512;

// CriteriaType travels as the numeric enum in tx messages and as the string
// form in LCD responses.
function criteriaTypeValue(type: string): number {
  switch (type) {
    case CriteriaType.SCALE:
      return CriteriaTypeValue.SCALE;
    case CriteriaType.TEXT:
      return CriteriaTypeValue.TEXT;
    default:
      return CriteriaTypeValue.BINARY;
  }
}

// Resolves an assignee address to its onchain name, falling back to the
// truncated bech32, for the compact row metadata. Plain text on purpose: the
// row itself is the click target (expand), so this stays non-interactive,
// unlike the expanded <CopyableAddress>. Uses useDisplayName so the row and the
// expanded detail agree on the same name.
function AssigneeName({ address }: { address: string }) {
  const { name } = useDisplayName(address);
  return <>{name || truncateAddress(address)}</>;
}

export default function InitiativeList() {
  const dream = useDreamDenom();
  const sparkDenom = useChainConfig().config.displayDenom;
  const { address, signAndBroadcast } = useWallet();
  const { isMine } = useMyAliases();
  const router = useRouter();
  const searchParams = useSearchParams();
  const isMember = useIsRepMember(address);
  const canCreate = isMember === true;
  const canStake = isMember === true;
  const [initiatives, setInitiatives] = useState<Initiative[]>([]);
  const [initialLoad, setInitialLoad] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nextKey, setNextKey] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  // One shared timer for the whole page drives every time-dependent conviction
  // figure below. See useConvictionClock for why this is not a per-row interval.
  const clockSeconds = useConvictionClock();
  // When this component mounted, for the first render in which the shared
  // clock is still 0. A lazy initializer, since Date.now() must not be read
  // while rendering.
  const [mountSeconds] = useState(() => Math.floor(Date.now() / 1000));
  const [expanded, setExpanded] = useState<string | null>(null);
  // Conviction recomputed on demand, keyed by initiative id.
  //
  // The list read carries the chain's last *stored* recompute, which lags by
  // design — EndBlocker drains a due-time queue under a per-block work budget,
  // so a fresh stake is not in the stored figure yet. Refreshing that for every
  // row would mean a full stake walk per initiative per poll, which is the cost
  // model this UI has to survive at thousands of initiatives. Exactly one card
  // is expanded at a time, so this is one request per poll, whatever the list
  // holds.
  //
  // Recomputes are kept after the card collapses rather than dropped. Falling
  // back to the stored figure made the row's meter jump backwards on collapse
  // (2,100 conviction while open, 82 once shut), which reads as a bug in the
  // chain rather than a lagging cache.
  const [liveConviction, setLiveConviction] = useState<
    Record<string, { total: number; external: number; threshold: number }>
  >({});
  // Bumped by anything that moves conviction from this tab (stake, unstake), to
  // re-read without waiting out the poll interval.
  const [convictionNonce, setConvictionNonce] = useState(0);
  const [tab, setTab] = useState<Tab>("all");
  const [showClosed, setShowClosed] = useState(false);
  const [sort, setSort] = useState<InitiativeSort>("newest");
  const [searchQuery, setSearchQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  useSearchShortcut(searchRef);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [actionError, setActionError] = useState<{ id: string; message: string } | null>(null);
  // Outcome of an action that leaves the row looking the same, such as an
  // offer: the initiative stays OPEN, so the row has to say what happened.
  const [actionNotice, setActionNotice] = useState<{ id: string; message: string } | null>(null);
  // Page-level outcome, for an initiative created with an offer.
  const [listNotice, setListNotice] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Projects back three things: the create-form dropdown, the project name
  // shown on every initiative row, and the project filter. Loaded once on
  // mount rather than lazily with the form so rows never render a bare id.
  const [projects, setProjects] = useState<RepProject[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const projectNameById = useMemo(
    () => new Map(projects.map((p) => [p.id, p.name])),
    [projects],
  );
  // A project's creator, its admins and the Operations Committee may offer an
  // initiative to a member, close it and reserve SPARK for it; anyone else can
  // only take an initiative themselves (msg_server_assign_initiative.go).
  // Nobody can put another member's name on one: naming someone else records
  // an offer the member takes up.
  const projectCreatorById = useMemo(
    () => new Map(projects.map((p) => [p.id, p.creator])),
    [projects],
  );
  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  // The connected member runs the project: its creator or one of its admins
  // (chain v1.1.3). Admins share the creator's powers over its initiatives and
  // are insiders on its work in the same way.
  const runsProject = useCallback(
    (projectId: string) => {
      const p = projectById.get(projectId);
      return !!p && (isMine(p.creator) || (p.admins || []).some((a) => isMine(a)));
    },
    [projectById, isMine],
  );
  // Only an active member runs a project: a zeroed or inactive creator or
  // admin stays an insider on its work but holds none of the power (offer,
  // close). Unknown status keeps the controls and lets the chain decide.
  const inactiveMember = useIsActiveMember(address ?? null) === false;
  const managesProject = useCallback(
    (projectId: string) => !inactiveMember && runsProject(projectId),
    [inactiveMember, runsProject],
  );
  // The Operations Committee an initiative handler accepts is the one of the
  // project's own council (chain v1.1.3), so the check is per project.
  const isOpsFor = useProjectOps(address ?? null);

  // Offer picker: which initiative it's open for, the member the work is
  // offered to, and the member list backing it (loaded on first open).
  const [assignPickerFor, setAssignPickerFor] = useState<string | null>(null);
  const [assignTarget, setAssignTarget] = useState("");
  const [members, setMembers] = useState<RepMember[]>([]);
  // address -> onchain name, "" when the address has none. Kept beside the
  // member records rather than folded into a label so the picker can rebuild
  // labels per initiative (tier eligibility differs between them).
  const [memberNames, setMemberNames] = useState<Record<string, string>>({});
  const [loadingMembers, setLoadingMembers] = useState(false);

  // Submit-work panel: which initiative it's open for, plus the deliverable URI
  // and comments typed into it. This is the step that moves an ASSIGNED
  // initiative to SUBMITTED, where the conviction gates are evaluated.
  const [submitWorkFor, setSubmitWorkFor] = useState<string | null>(null);
  const [deliverableUri, setDeliverableUri] = useState("");
  const [submitComments, setSubmitComments] = useState("");

  // Review panel: which initiative it's open for and the reviewer's comments.
  // Shared by the approve and disapprove verdicts.
  const [reviewFor, setReviewFor] = useState<string | null>(null);
  const [reviewComments, setReviewComments] = useState("");

  // Inline conviction staking: which initiative the stake form is open for and
  // the DREAM amount typed into it. Lets a member back an initiative from its
  // own details card instead of routing through the Staking view. The panel is
  // shared by adding stake ("stake") and withdrawing it ("unstake") — partial
  // unstaking reuses the same amount field rather than a separate all-or-nothing
  // confirmation, since MsgUnstake carries its own amount.
  const [stakePickerFor, setStakePickerFor] = useState<string | null>(null);
  const [stakeMode, setStakeMode] = useState<"stake" | "unstake">("stake");
  const [stakeAmount, setStakeAmount] = useState("");

  // Per-initiative stake info: every stake backing it, plus the `poolTotal`
  // DREAM they add up to. One stakes_by_target read per initiative — that query
  // returns the full repeated shape, unlike the broken stakes_by_staker.
  // Prefetched for every row (not just on expand) so a position reads at a
  // glance, and so the meter can size your segment against the pool.
  // `poolTotal` is DREAM, not conviction, so it only splits the meter
  // proportionally.
  //
  // Stakes are kept whole rather than pre-split into "mine" and a total, because
  // nothing here depends on who is signing: the signer's slice is derived at
  // render time. That keeps the pool — and with it the percentage every reader
  // sees — independent of whether a wallet is connected.
  const [stakeInfo, setStakeInfo] = useState<Record<string, { stakes: RepStake[]; poolTotal: string }>>({});
  // Ids already requested, so the prefetch effect never double-fetches. A ref
  // (not state) keeps it out of the effect's dependency loop.
  const stakeLoadRef = useRef<Set<string>>(new Set());

  // Conviction params drive the withdrawal projection (maturity half-life and
  // the per-member share ceiling). Defaults stand in until this lands, and on
  // an older node that doesn't report them.
  const [convictionParams, setConvictionParams] = useState<ConvictionParams>(DEFAULT_CONVICTION_PARAMS);
  // Hard ceiling on the DREAM one member may stake on a single initiative,
  // enforced by AddStake (ErrInitiativeStakeCap). Distinct from the conviction
  // share cap: that one only bounds how much a stake counts, this one rejects
  // the transaction outright, so the amount field has to respect it.
  const [maxStakePerMemberMicro, setMaxStakePerMemberMicro] = useState<bigint | null>(null);
  // Budget above which completion needs a bonded reviewer's approval, whatever
  // the parent project's policy says (chain commit 32f2cee). The gate keys on
  // how much DREAM a completion CREATES, so it applies to permissionless work
  // too — that is the path with no treasury behind it.
  const [reviewRequiredAboveMicro, setReviewRequiredAboveMicro] = useState<bigint | null>(null);
  // Fraction of the budget a PERMISSIONLESS initiative escrows as a review
  // bounty at creation, charged only above the threshold above. Below the gate
  // it would take DREAM for a review that never happens.
  const [minBountyRate, setMinBountyRate] = useState(0);
  // Tier configs keyed by the InitiativeTier enum string. Both halves are
  // enforced by the chain and both are invisible in the UI otherwise: the
  // reputation floor rejects an assignment (AssignInitiativeToMember) and the
  // budget ceiling rejects the creation (CreateInitiative).
  const [tierConfigs, setTierConfigs] = useState<Record<string, TierConfig>>({});
  useEffect(() => {
    getRepParams()
      .then((res) => {
        const p = (res.params as Record<string, unknown>) || {};
        const halfLifeEpochs = Number(p.conviction_half_life_epochs);
        const epochBlocks = Number(p.epoch_blocks);
        const maxShare = Number(p.max_conviction_share_per_member);
        const extRatio = Number(p.external_conviction_ratio);
        const selfExtRatio = Number(p.self_assigned_external_conviction_ratio);
        const reviewAbove = p.review_required_above_budget;
        if (typeof reviewAbove === "string" && /^\d+$/.test(reviewAbove)) {
          setReviewRequiredAboveMicro(BigInt(reviewAbove));
        }
        const bountyRate = Number(p.permissionless_min_review_bounty_rate);
        if (bountyRate > 0) setMinBountyRate(bountyRate);
        const tierCfg = (key: string): TierConfig => {
          const cfg = p[key] as Record<string, unknown> | undefined;
          const min = Number(cfg?.min_reputation);
          const max = cfg?.max_budget;
          return {
            minRep: Number.isFinite(min) ? min : 0,
            maxBudgetMicro:
              typeof max === "string" && /^\d+$/.test(max) ? BigInt(max) : BigInt(0),
            maxSparkMicro:
              typeof cfg?.max_spark === "string" && /^\d+$/.test(cfg.max_spark)
                ? BigInt(cfg.max_spark)
                : BigInt(0),
          };
        };
        setTierConfigs({
          [InitiativeTier.APPRENTICE]: tierCfg("apprentice_tier"),
          [InitiativeTier.STANDARD]: tierCfg("standard_tier"),
          [InitiativeTier.EXPERT]: tierCfg("expert_tier"),
          [InitiativeTier.EPIC]: tierCfg("epic_tier"),
        });
        const maxStake = p.max_initiative_stake_per_member;
        if (typeof maxStake === "string" && /^\d+$/.test(maxStake)) {
          setMaxStakePerMemberMicro(BigInt(maxStake));
        }
        setConvictionParams({
          // Same arithmetic as the keeper: epochs x blocks x ~6s per block.
          halfLifeSeconds:
            halfLifeEpochs > 0 && epochBlocks > 0
              ? halfLifeEpochs * epochBlocks * 6
              : DEFAULT_CONVICTION_PARAMS.halfLifeSeconds,
          maxSharePerMember:
            maxShare > 0 ? maxShare : DEFAULT_CONVICTION_PARAMS.maxSharePerMember,
          externalRatio: extRatio > 0 ? extRatio : DEFAULT_CONVICTION_PARAMS.externalRatio,
          selfAssignedExternalRatio:
            selfExtRatio > 0 ? selfExtRatio : DEFAULT_CONVICTION_PARAMS.selfAssignedExternalRatio,
        });
      })
      .catch(() => {
        // Keep the defaults — the projection stays approximate, not absent.
      });
  }, []);

  // Project filter. Mirrored into `?project=` so a filtered list is
  // shareable and so Projects can deep-link into its own initiatives.
  const urlProject = searchParams.get("project") || "";
  const [projectFilter, setProjectFilter] = useState(urlProject);
  useEffect(() => deferEffect(() => {
    setProjectFilter(urlProject);
  }), [urlProject]);

  // `?initiative=<id>` opens one initiative directly — that's how the Review
  // queue links to the work it wants a verdict on. The list is paginated, so
  // the id is pushed through the search field (which matches a bare or #-
  // prefixed id) rather than assumed to be on the current page, and closed
  // statuses are unhidden so a completed one still resolves.
  const urlInitiative = searchParams.get("initiative") || "";
  useEffect(() => deferEffect(() => {
    if (!urlInitiative) return;
    setSearchQuery(`#${urlInitiative}`);
    setShowClosed(true);
    setExpanded(urlInitiative);
  }), [urlInitiative]);

  const selectProject = useCallback(
    (id: string) => {
      setProjectFilter(id);
      // Local state drives the render; the URL push is only for
      // shareability/back-forward (a same-pathname push doesn't reliably
      // re-fire useSearchParams).
      router.replace(`/contribute?view=initiatives${id ? `&project=${id}` : ""}`, { scroll: false });
    },
    [router],
  );

  // Create initiative form
  const [formProjectId, setFormProjectId] = useState("");
  const [formTitle, setFormTitle] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formTags, setFormTags] = useState<string[]>([]);
  const { tags: availableTags, loading: loadingTags, refresh: refreshTags } = useTagRegistry();
  const canCreateTags = useCanCreateTags(address);
  // Derived from the budget (see the effect below) until the author picks a
  // tier themselves. Apprentice is the resting default because it is the only
  // tier with a zero reputation floor — on a young chain nobody clears any of
  // the others, and a defaulted tier that nobody can be assigned to produces an
  // initiative that cannot be worked.
  const [formTier, setFormTier] = useState<string>(InitiativeTier.APPRENTICE);
  const [tierTouched, setTierTouched] = useState(false);
  const [formCategory, setFormCategory] = useState<string>(InitiativeCategory.FEATURE);
  const [formBudget, setFormBudget] = useState("");
  // SPARK reserved for the assignee from the project's escrowed SPARK (chain
  // v1.1.2). Budget-backed projects with approved SPARK only.
  const [formSparkReward, setFormSparkReward] = useState("");
  // MsgCreateInitiative.offer_to: reserves the new initiative for one member
  // in the same transaction, so it is never open to others in between.
  // Optional; a name or an address.
  const [formOfferTo, setFormOfferTo] = useState("");
  const offerToResolved = useResolvedAddress(formOfferTo);
  // Acceptance criteria: the definition of done, pre-committed before any work
  // starts and immutable afterwards. Optional, and empty by default — an
  // initiative with none can only ever be challenged free-form, which is what
  // every initiative could do before chain commit 70dce72.
  const [formCriteria, setFormCriteria] = useState<CriteriaDraft[]>([]);

  // Budget as micro-DREAM, for the review-gate notice under the form. Parsed
  // leniently: the field is free text and only compares against the threshold.
  const budgetMicro = useMemo(() => {
    const parsed = parseFloat(formBudget);
    return Number.isFinite(parsed) && parsed > 0
      ? BigInt(Math.floor(parsed * 1e6))
      : BigInt(0);
  }, [formBudget]);
  // Cheapest tier whose ceiling covers the budget. The chain rejects a budget
  // over the tier maximum at creation, and every tier above the cheapest one
  // that fits only raises the reputation floor an assignee has to clear, so the
  // smallest fitting tier is the one that keeps the initiative assignable.
  useEffect(() => deferEffect(() => {
    if (tierTouched) return;
    const derived = TIER_ORDER.find((t) => {
      const cap = tierConfigs[t]?.maxBudgetMicro ?? BigInt(0);
      return cap > BigInt(0) && budgetMicro <= cap;
    });
    if (derived) setFormTier(derived);
  }), [budgetMicro, tierConfigs, tierTouched]);

  // The connected member's own record, for the "you could not take this on
  // yourself" notice under the form.
  const [myMember, setMyMember] = useState<RepMember | null>(null);
  useEffect(() => deferEffect(() => {
    if (!address) {
      setMyMember(null);
      return;
    }
    let cancelled = false;
    loadRepMember(address).then((m) => {
      if (!cancelled) setMyMember(m);
    });
    return () => {
      cancelled = true;
    };
  }), [address]);

  const selectedProjectPermissionless = useMemo(
    () => projects.find((p) => p.id === formProjectId)?.permissionless === true,
    [projects, formProjectId],
  );

  // What the selected project can still put toward a new initiative's
  // spark_reward, and the bound the chain checks at creation (spark_pay.go):
  // unreserved SPARK, the initiative's DREAM share of the project, and the
  // tier's max_spark. Null when the project carries no SPARK.
  const sparkRewardRoom = useMemo(() => {
    const p = projects.find((x) => x.id === formProjectId);
    const big = (v?: string) => (v && /^\d+$/.test(v) ? BigInt(v) : BigInt(0));
    const approved = big(p?.approved_spark);
    if (!p || p.permissionless || approved === BigInt(0)) return null;
    const unreservedRaw = approved - big(p.spent_spark) - big(p.allocated_spark);
    const unreserved = unreservedRaw > BigInt(0) ? unreservedRaw : BigInt(0);
    const approvedBudget = big(p.approved_budget);
    const share = approvedBudget > BigInt(0) ? (budgetMicro * approved) / approvedBudget : BigInt(0);
    const tierCap = tierConfigs[formTier]?.maxSparkMicro ?? BigInt(0);
    const room = [unreserved, share, tierCap].reduce((a, b) => (b < a ? b : a));
    return { unreserved, share, tierCap, room };
  }, [projects, formProjectId, budgetMicro, tierConfigs, formTier]);

  // One page of the list backing the current tab, sorted chain-side.
  //
  // Each tab now has a real chain query behind it: "Available" reads
  // available_initiatives (status OPEN) and "My assignments" reads
  // initiatives_by_assignee, both of which return repeated Initiative lists
  // since the singular-response fix. Against an older node those endpoints
  // still answer with the defective singular shape (no `initiatives` field),
  // so both fall back to the unfiltered list plus the client-side tab filter
  // that also covers the project-filtered path.
  //
  // A project filter can't be combined with a status/assignee filter
  // chain-side, so with one active every tab reads initiatives_by_project and
  // the tab narrows client-side, as before.
  const fetchPage = useCallback(async (tabSel: Tab, filterProject: string, sortSel: InitiativeSort, key?: string) => {
    const { sortBy, reverse } = INITIATIVE_SORT_QUERY[sortSel];
    const page = { limit: "50", reverse, ...(key ? { key } : {}) };
    if (filterProject) {
      const res = await initiativesByProject(filterProject, page, sortBy);
      return { items: res.initiatives || [], pageKey: res.pagination?.next_key || null };
    }
    if (tabSel === "available") {
      const res = await availableInitiatives(page, sortBy);
      if (res.initiatives) {
        return { items: res.initiatives, pageKey: res.pagination?.next_key || null };
      }
    } else if (tabSel === "offered") {
      if (!address) return { items: [], pageKey: null };
      // initiatives_offered_to (chain v1.1.3): OPEN initiatives with a live
      // offer to the member. An older node 404s, and the unfiltered list plus
      // the client-side filter below then finds nothing, as it should.
      try {
        const res = await initiativesOfferedTo(address, page, sortBy);
        if (res.initiatives) {
          return { items: res.initiatives, pageKey: res.pagination?.next_key || null };
        }
      } catch {
        /* fall through */
      }
    } else if (tabSel === "mine") {
      if (!address) return { items: [], pageKey: null };
      const res = await initiativesByAssignee(address, page, sortBy);
      if (res.initiatives) {
        return { items: res.initiatives, pageKey: res.pagination?.next_key || null };
      }
    } else if (tabSel === "authored") {
      if (!address) return { items: [], pageKey: null };
      // initiatives_by_creator lands with the chain release that adds
      // Initiative.creator. An older node 404s here rather than answering with a
      // degenerate shape, so swallow the error and fall through to the
      // unfiltered list — the client-side creator filter below then narrows it,
      // and yields nothing while no initiative carries a creator yet.
      try {
        const res = await initiativesByCreator(address, page, sortBy);
        if (res.initiatives) {
          return { items: res.initiatives, pageKey: res.pagination?.next_key || null };
        }
      } catch {
        /* fall through */
      }
    }
    const res = await listRepInitiatives(page, sortBy);
    return { items: res.initiative || [], pageKey: res.pagination?.next_key || null };
  }, [address]);

  const fetchInitiatives = useCallback(async (tabSel: Tab, filterProject: string, sortSel: InitiativeSort) => {
    try {
      setRefreshing(true);
      setError(null);
      setNextKey(null);
      const { items, pageKey } = await fetchPage(tabSel, filterProject, sortSel);
      setInitiatives(items);
      setNextKey(pageKey);
    } catch (err) {
      if (isMissingEndpoint(err)) {
        setInitiatives([]);
      } else {
        setError(err);
      }
    } finally {
      setRefreshing(false);
      setInitialLoad(false);
    }
  }, [fetchPage]);

  const loadMore = useCallback(async () => {
    if (!nextKey || loadingMore) return;
    try {
      setLoadingMore(true);
      const { items, pageKey } = await fetchPage(tab, projectFilter, sort, nextKey);
      setInitiatives((prev) => [...prev, ...items]);
      setNextKey(pageKey);
    } catch (err) {
      console.error("Load more failed:", err);
    } finally {
      setLoadingMore(false);
    }
  }, [nextKey, loadingMore, tab, projectFilter, sort, fetchPage]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await listRepProjects({ limit: "200" });
        if (!cancelled) setProjects(res.project || []);
      } catch {
        // Non-fatal: rows fall back to "Project #<id>" and the filter is empty.
      } finally {
        if (!cancelled) setLoadingProjects(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, []);

  // Re-read projects after a SPARK reservation moves allocated_spark, so the
  // next reservation's room is computed from fresh accounting.
  const reloadProjects = useCallback(async () => {
    try {
      const res = await listRepProjects({ limit: "200" });
      setProjects(res.project || []);
    } catch {
      /* keep the last list */
    }
  }, []);

  // How many initiatives are reserved for the connected member right now, for
  // the notice above the list. Re-read after anything that can take or make
  // an offer.
  const [offersToMe, setOffersToMe] = useState(0);
  const fetchOffersToMe = useCallback(async () => {
    if (!address) {
      setOffersToMe(0);
      return;
    }
    try {
      const res = await initiativesOfferedTo(address, { limit: "50" });
      setOffersToMe((res.initiatives || []).length);
    } catch {
      setOffersToMe(0);
    }
  }, [address]);
  useEffect(() => deferEffect(() => {
    void fetchOffersToMe();
  }), [fetchOffersToMe]);

  // Members for the offer picker, loaded on first open. Names come from one
  // reverse-resolve per member — cheap at this list's size, and the label
  // degrades to the bare address when an address has no registered name.
  //
  // The once-guard is a ref, not `loadingMembers`: setting that state before
  // the first await re-ran this effect, whose cleanup then cancelled the very
  // fetch it had just started, leaving the picker spinning forever. A ref
  // doesn't re-render, and nothing here cancels — a late setState on an
  // unmounted component is a no-op.
  const membersRequested = useRef(false);
  useEffect(() => {
    if (!assignPickerFor || membersRequested.current) return;
    membersRequested.current = true;
    setLoadingMembers(true);
    (async () => {
      try {
        const res = await listRepMembers({ limit: "100" });
        const list = res.member || [];
        const names = await Promise.all(
          list.map((m) => reverseResolveName(m.address).then((r) => r.name || "").catch(() => "")),
        );
        setMembers(list);
        setMemberNames(Object.fromEntries(list.map((m, i) => [m.address, names[i]])));
      } catch {
        // Let the next open retry rather than stranding an empty picker.
        membersRequested.current = false;
      } finally {
        setLoadingMembers(false);
      }
    })();
  }, [assignPickerFor]);

  // Default the create form to whichever project is being filtered on, else
  // the first one loaded.
  useEffect(() => deferEffect(() => {
    if (projects.length === 0) return;
    setFormProjectId((prev) => prev || projectFilter || projects[0].id);
  }), [projects, projectFilter]);

  useEffect(() => deferEffect(() => {
    fetchInitiatives(tab, projectFilter, sort);
  }), [tab, projectFilter, sort, fetchInitiatives]);

  // Auto-close the form once we learn the user isn't a member.
  useEffect(() => deferEffect(() => {
    if (isMember === false) {
      setShowForm(false);
      setCreateError(null);
    }
  }), [isMember]);

  const handleCreate = async () => {
    if (!address || !formTitle.trim() || !formProjectId) return;
    try {
      setSubmitting(true);
      setCreateError(null);
      const budgetAmount = formBudget ? (BigInt(Math.floor(parseFloat(formBudget) * 1e6))).toString() : "0";
      const sparkReward = sparkRewardRoom ? parseSparkToUspark(formSparkReward.trim()) : null;
      if (formSparkReward.trim() && sparkRewardRoom && sparkReward === null) {
        setCreateError(`Enter a valid ${sparkDenom} amount`);
        return;
      }
      const offerTo = formOfferTo.trim() ? offerToResolved.address : "";
      if (offerTo === null) {
        setCreateError("Enter the name or address of the member to offer this to, or leave the field empty.");
        return;
      }
      setListNotice(null);
      const tagMsgs = buildCreateTagMsgs(address, formTags, availableTags);
      await signAndBroadcast([
        ...tagMsgs,
        {
          typeUrl: RepMsgTypeUrls.CreateInitiative,
          value: {
            creator: address,
            // project_id / tier / category are uint64 on MsgCreateInitiative
            // (tier and category are proto3 enums on Initiative but the msg
            // declares them uint64 for wire compatibility). sparkdreamjs's
            // amino override compares each via `!== BigInt(0)` — passing a
            // JS Number makes the ternary always-truthy (Number !== BigInt is
            // always true under strict equality), so signing a zero category
            // emitted `"category":"0"` while the chain's aminojson omits
            // uint64 zeros, breaking sigverify as "unauthorized". This bit
            // every "Create Initiative" submission because the form's default
            // INITIATIVE_CATEGORY_FEATURE happens to be enum value 0. Wrap in
            // BigInt so the override correctly omits zero and the form keeps
            // working when STANDARD tier (1) is also picked. The enum-string
            // → number routing through *FromJSON still happens first to dodge
            // the prior `BigInt("INITIATIVE_TIER_STANDARD")` SyntaxError.
            projectId: BigInt(parseInt(formProjectId) || 0),
            title: formTitle.trim(),
            description: formDesc.trim(),
            tags: formTags,
            tier: BigInt(initiativeTierFromJSON(formTier)),
            category: BigInt(initiativeCategoryFromJSON(formCategory)),
            budget: budgetAmount,
            // Optional, declared like budget: left out (undefined) the message
            // signs the same bytes as before the field existed.
            ...(sparkReward && sparkReward !== "0" ? { sparkReward } : {}),
            // Optional: the member must be active and qualified for the tier,
            // or the whole message fails and nothing is created.
            ...(offerTo ? { offerTo } : {}),
            // The definition of done, immutable from here on. Chain commit
            // 70dce72 replaced template_id (which resolved against a registry
            // no message could write to) with these per-initiative criteria.
            // Rows with no question are dropped: an empty one fails
            // ValidateAcceptanceCriteria rather than being ignored.
            acceptanceCriteria: formCriteria
              .filter((c) => c.question.trim())
              .map((c, i) => ({
                id: c.id.trim() || `c${i + 1}`,
                question: c.question.trim(),
                type: criteriaTypeValue(c.type),
                required: c.required,
                howToVerify: c.howToVerify.trim(),
                evidence: "",
              })),
          },
        },
      ]);
      if (tagMsgs.length > 0) refreshTags();
      setShowForm(false);
      setFormTitle("");
      setFormDesc("");
      setFormTags([]);
      setFormBudget("");
      setFormSparkReward("");
      setFormOfferTo("");
      setFormCriteria([]);
      setTierTouched(false);
      if (offerTo && offerTo !== address) {
        setListNotice("Initiative created and offer sent. They have 7 days to take it.");
      }
      await fetchInitiatives(tab, projectFilter, sort);
    } catch (err) {
      console.error("Create initiative failed:", err);
      setCreateError(err instanceof Error ? err.message : "Failed to create initiative");
    } finally {
      setSubmitting(false);
    }
  };

  // `assignee` defaults to the signer, who takes the work at once. Naming
  // anyone else is an offer (chain v1.1.3): the initiative stays OPEN with
  // offered_to set, and only that member can take it for the next 7 days, by
  // sending this same message with themself as assignee. Only the project's
  // creator, its admins and the Operations Committee may offer; the picker is
  // hidden otherwise, and the chain rejects it regardless.
  const handleAssign = async (initiativeId: string, assignee?: string) => {
    if (!address) return;
    const target = assignee || address;
    // The chain compares the two addresses as written.
    const offering = target !== address;
    try {
      setActionLoading(`${offering ? "offer" : "assign"}-${initiativeId}`);
      setActionError(null);
      setActionNotice(null);
      await signAndBroadcast([{
        typeUrl: RepMsgTypeUrls.AssignInitiative,
        // initiative_id is uint64; pass BigInt so the override's
        // `!== BigInt(0)` check survives JS strict equality (a Number(0)
        // would sign "initiative_id":"0" against an omit-zero chain).
        value: { creator: address, initiativeId: BigInt(initiativeId), assignee: target },
      }]);
      setAssignPickerFor(null);
      setAssignTarget("");
      if (offering) {
        setActionNotice({ id: initiativeId, message: "Offer sent. They have 7 days to take it." });
      }
      await Promise.all([fetchInitiatives(tab, projectFilter, sort), fetchOffersToMe()]);
    } catch (err) {
      console.error(offering ? "Offer failed:" : "Assign failed:", err);
      setActionError({
        id: initiativeId,
        message: txErrorMessage(err, offering ? "Failed to offer initiative" : "Failed to take initiative"),
      });
    } finally {
      setActionLoading(null);
    }
  };

  // Hands in the deliverable for an initiative you're assigned to. The chain
  // only accepts this from the assignee while the initiative is ASSIGNED, and
  // it doesn't check conviction here: submitting flips the status to SUBMITTED,
  // and the EndBlocker then evaluates the completion gates (total conviction,
  // the external share, no open challenges) every block from that point on.
  //
  // deliverable_uri has no ValidateBasic chain-side, so an empty string would
  // be accepted and leave the initiative in review with nothing to review. The
  // button is disabled until something is typed.
  const handleSubmitWork = async (initiativeId: string) => {
    if (!address || !deliverableUri.trim()) return;
    try {
      setActionLoading(`submit-${initiativeId}`);
      setActionError(null);
      await signAndBroadcast([{
        typeUrl: RepMsgTypeUrls.SubmitInitiativeWork,
        // initiative_id is uint64; BigInt keeps the amino converter's
        // `!== BigInt(0)` omit-zero check honest under JS strict equality.
        value: {
          creator: address,
          initiativeId: BigInt(initiativeId),
          deliverableUri: deliverableUri.trim(),
          comments: submitComments.trim(),
        },
      }]);
      setSubmitWorkFor(null);
      setDeliverableUri("");
      setSubmitComments("");
      await fetchInitiatives(tab, projectFilter, sort);
    } catch (err) {
      console.error("Submit work failed:", err);
      setActionError({ id: initiativeId, message: txErrorMessage(err, "Failed to submit work") });
    } finally {
      setActionLoading(null);
    }
  };

  // Records a staker's endorsement of submitted work, or the Operations
  // Committee's decision to end it.
  //
  // The two verdicts are not symmetric. Approval is advisory: the chain appends
  // the signer to `approvals` and nothing consults that list, so conviction and
  // the bonded reviewers' verdicts remain the gates on payout. Disapproval is
  // committee-only and closes the initiative outright, returning its budget
  // and self-assign bond. The stake-weighted staker veto that used to sit here
  // was retired in chain commit 70dce72: it was held by exactly the people paid
  // on completion, and quality is the bonded reviewer's question now. Stakers
  // still exit by withdrawing stake, which drops conviction back below the bar.
  //
  // MsgApproveInitiative no longer carries criteria_votes at all. Per-criterion
  // verdicts moved to MsgSubmitInitiativeReview and MsgSubmitJurorVote, where
  // somebody is accountable for getting them right.
  const handleReview = async (initiativeId: string, approved: boolean) => {
    if (!address) return;
    const key = approved ? `approve-${initiativeId}` : `disapprove-${initiativeId}`;
    try {
      setActionLoading(key);
      setActionError(null);
      await signAndBroadcast([{
        typeUrl: RepMsgTypeUrls.ApproveInitiative,
        // initiative_id is uint64; BigInt keeps the amino override's
        // `!== BigInt(0)` omit-zero check honest under JS strict equality.
        value: {
          creator: address,
          initiativeId: BigInt(initiativeId),
          approved,
          comments: reviewComments.trim(),
        },
      }]);
      setReviewFor(null);
      setReviewComments("");
      await fetchInitiatives(tab, projectFilter, sort);
    } catch (err) {
      console.error("Review failed:", err);
      setActionError({
        id: initiativeId,
        message: txErrorMessage(err, approved ? "Failed to approve" : "Failed to end initiative"),
      });
    } finally {
      setActionLoading(null);
    }
  };

  // Releases an assignment, returning the initiative to OPEN so someone else
  // can take it on. Authorization mirrors msg_server_unassign_initiative.go:
  // the assignee stepping down, or the Operations Committee freeing work that
  // has stalled. Notably not the project creator, whose lever is Close.
  //
  // This is not a retirement. The keeper clears only what was tied to the
  // holder (assignee, deliverable, approvals, review deadline) and leaves
  // budget, acceptance criteria, conviction and every stake in place, so the
  // demand the community built up survives the change of hands. The row stays
  // in the live list rather than dropping into the closed set.
  const handleRelease = async (initiativeId: string) => {
    if (!address) return;
    try {
      setActionLoading(`release-${initiativeId}`);
      setActionError(null);
      await signAndBroadcast([{
        typeUrl: RepMsgTypeUrls.UnassignInitiative,
        // initiative_id is uint64; pass BigInt so the amino converter's
        // `!== BigInt(0)` omit-zero check survives JS strict equality.
        value: { creator: address, initiativeId: BigInt(initiativeId), reason: "" },
      }]);
      await fetchInitiatives(tab, projectFilter, sort);
    } catch (err) {
      console.error("Release failed:", err);
      setActionError({ id: initiativeId, message: txErrorMessage(err, "Failed to release initiative") });
    } finally {
      setActionLoading(null);
    }
  };

  // Retires an initiative for good. Authorization mirrors
  // msg_server_close_initiative.go: project creator, one of its admins or the
  // Operations Committee — the same standing as offering the work to a
  // member, so the button is gated by canOffer below.
  //
  // Since chain commit 50c6fb6 this no longer requires the initiative to be
  // unassigned: the project side has to be able to stop funding work it no
  // longer wants without the assignee's cooperation. The budget goes back to
  // the project net of review fees already earned, and any self-assign bond is
  // returned. An open challenge blocks it until the challenge resolves.
  const handleClose = async (initiativeId: string) => {
    if (!address) return;
    try {
      setActionLoading(`close-${initiativeId}`);
      setActionError(null);
      await signAndBroadcast([{
        typeUrl: RepMsgTypeUrls.CloseInitiative,
        // initiative_id is uint64; pass BigInt so the amino converter's
        // `!== BigInt(0)` omit-zero check survives JS strict equality.
        value: { creator: address, initiativeId: BigInt(initiativeId), reason: "" },
      }]);
      await fetchInitiatives(tab, projectFilter, sort);
    } catch (err) {
      console.error("Close failed:", err);
      setActionError({ id: initiativeId, message: txErrorMessage(err, "Failed to close initiative") });
    } finally {
      setActionLoading(null);
    }
  };

  // Load stake info for one initiative: every stake on it (the correct repeated
  // shape from stakes_by_target) and the `poolTotal` DREAM they sum to.
  //
  // Pages through to the end rather than reading one 200-stake page: a
  // truncated page silently undercounts the pool, which shows up as a funding
  // percentage that is too low on exactly the most-backed initiatives. The page
  // cap also bounds the walk, so a node that keeps returning a next_key can't
  // spin this forever.
  const loadStakeInfo = useCallback(async (initiativeId: string) => {
    const targetType = stakeTargetTypeFromJSON(StakeTargetType.INITIATIVE);
    const all: RepStake[] = [];
    let key: string | undefined;
    try {
      for (let page = 0; page < 20; page++) {
        const res = await stakesByTarget(targetType, initiativeId, { limit: "200", key });
        all.push(...(res.stakes || []));
        key = res.pagination?.next_key || undefined;
        if (!key) break;
      }
      const poolTotal = all
        .reduce((sum, s) => sum + BigInt(s.amount || "0"), BigInt(0))
        .toString();
      setStakeInfo((prev) => ({ ...prev, [initiativeId]: { stakes: all, poolTotal } }));
    } catch {
      // Drop the id from the guard so a transient failure can be retried on the
      // next render pass, and leave the entry absent so the meter shows its
      // unknown state instead of claiming nothing is staked.
      stakeLoadRef.current.delete(initiativeId);
    }
  }, []);

  // Prefetch stake info for every loaded initiative so a position and a funding
  // percentage show without expanding. No wallet gate: the pool is public and
  // the percentage every reader sees comes from it, so gating this on a
  // connected signer left disconnected visitors reading 0% on every row. Closed
  // initiatives are fetched too — a CLOSED one keeps its stakes, and the
  // expanded row still lists them.
  useEffect(() => {
    for (const ini of initiatives) {
      if (stakeLoadRef.current.has(ini.id)) continue;
      stakeLoadRef.current.add(ini.id);
      loadStakeInfo(ini.id);
    }
  }, [initiatives, loadStakeInfo]);

  // Stake DREAM directly on an initiative to build its conviction, without
  // leaving the Initiatives view. Mirrors StakingPanel's MsgStake for an
  // INITIATIVE target: target_id carries the initiative id and
  // target_identifier stays empty. BigInt on the uint64 id keeps the amino
  // override's `!== BigInt(0)` omit-zero check honest under JS strict equality.
  const handleStake = async (initiativeId: string) => {
    if (!address || !stakeAmount) return;
    const amountMicro = parseDreamToMicro(stakeAmount);
    if (amountMicro <= BigInt(0)) return;
    try {
      setActionLoading(`stake-${initiativeId}`);
      setActionError(null);
      const amount = amountMicro.toString();
      await signAndBroadcast([{
        typeUrl: RepMsgTypeUrls.Stake,
        value: {
          staker: address,
          targetType: stakeTargetTypeFromJSON(StakeTargetType.INITIATIVE),
          targetId: BigInt(initiativeId),
          targetIdentifier: "",
          amount,
        },
      }]);
      setStakePickerFor(null);
      setStakeAmount("");
      await Promise.all([
        loadStakeInfo(initiativeId),
        fetchInitiatives(tab, projectFilter, sort),
      ]);
      // Our own stake moved conviction; don't make the card wait out the poll.
      setConvictionNonce((n) => n + 1);
    } catch (err) {
      console.error("Stake failed:", err);
      setActionError({ id: initiativeId, message: txErrorMessage(err, "Failed to stake") });
    } finally {
      setActionLoading(null);
    }
  };

  // Withdraw some or all of the signer's position on an initiative. MsgUnstake
  // carries an amount (the chain's RemoveStake reduces a stake in place and
  // emits a `stake_reduced` event for the remainder), so a position held across
  // several stakes is withdrawn by walking them in id order: drain each one
  // fully until the requested total is covered, then reduce the last touched
  // stake by just the remainder. Asking for the whole position reproduces the
  // old all-or-nothing path (one MsgUnstake per stake at its full amount).
  // `amount` is a micro-DREAM string, which the chain's math.Int field takes
  // verbatim and the amino converter passes straight through.
  const handleUnstake = async (initiativeId: string) => {
    if (!address) return;
    const mine = (stakeInfo[initiativeId]?.stakes ?? []).filter((s) => isMine(s.staker));
    if (mine.length === 0) return;
    let remaining = parseDreamToMicro(stakeAmount);
    if (remaining <= BigInt(0)) return;
    const msgs = [];
    for (const s of mine) {
      if (remaining <= BigInt(0)) break;
      const stakeAmt = BigInt(s.amount || "0");
      if (stakeAmt <= BigInt(0)) continue;
      const take = remaining >= stakeAmt ? stakeAmt : remaining;
      msgs.push({
        typeUrl: RepMsgTypeUrls.Unstake,
        value: { staker: address, stakeId: BigInt(s.id), amount: take.toString() },
      });
      remaining -= take;
    }
    if (msgs.length === 0) return;
    try {
      setActionLoading(`unstake-${initiativeId}`);
      setActionError(null);
      await signAndBroadcast(msgs);
      setStakePickerFor(null);
      setStakeAmount("");
      await Promise.all([
        loadStakeInfo(initiativeId),
        fetchInitiatives(tab, projectFilter, sort),
      ]);
      // Our own stake moved conviction; don't make the card wait out the poll.
      setConvictionNonce((n) => n + 1);
    } catch (err) {
      console.error("Unstake failed:", err);
      setActionError({ id: initiativeId, message: txErrorMessage(err, "Failed to unstake") });
    } finally {
      setActionLoading(null);
    }
  };

  // Open the shared stake/unstake panel for an initiative. Expands the row so
  // the panel (which lives in the details) is in view, picks the mode, and
  // resets the amount/error so a stale figure from a prior open can't leak in.
  // Poll live conviction for whichever card is open. Three bounds keep this
  // from becoming the thing that melts a page of a thousand initiatives:
  // only the expanded card is ever polled, the poll stops while the tab is
  // hidden, and a slow cadence is enough because the numbers between polls are
  // interpolated locally by the conviction clock rather than fetched.
  useEffect(() => {
    if (!expanded) return;
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;

    const read = async () => {
      try {
        const res = await initiativeConviction(expanded);
        if (cancelled) return;
        setLiveConviction((prev) => ({
          ...prev,
          [expanded]: {
            total: parseFloat(res.total_conviction || "0"),
            external: parseFloat(res.external_conviction || "0"),
            threshold: parseFloat(res.threshold || "0"),
          },
        }));
      } catch {
        // Older nodes don't serve this endpoint. Leave whatever the card is
        // already showing — the stored figures from the list read, or an
        // earlier recompute — rather than blanking a card that was fine.
      }
    };

    const start = () => {
      if (timer !== null) return;
      timer = setInterval(read, LIVE_CONVICTION_POLL_MS);
    };
    const stop = () => {
      if (timer === null) return;
      clearInterval(timer);
      timer = null;
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        stop();
      } else {
        void read();
        start();
      }
    };

    void read();
    if (document.visibilityState !== "hidden") start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [expanded, convictionNonce]);

  const openStakePanel = useCallback((id: string, mode: "stake" | "unstake") => {
    setExpanded(id);
    setStakeMode(mode);
    setStakePickerFor(id);
    setStakeAmount("");
    setActionError(null);
  }, []);
  const closeStakePanel = useCallback(() => {
    setStakePickerFor(null);
    setStakeAmount("");
  }, []);

  const tabs: { key: Tab; label: string }[] = [
    { key: "all", label: "All" },
    { key: "available", label: "Available" },
    { key: "offered", label: "Offered to me" },
    { key: "mine", label: "My assignments" },
    { key: "authored", label: "Authored by me" },
  ];

  // Projects the chain knows about but this UI hasn't loaded a name for
  // (older node, or beyond the 200-project page) still get a usable label.
  const projectLabel = (id: string) => projectNameById.get(id) || `Project #${id}`;
  const filterProjectLabel = projectFilter ? projectLabel(projectFilter) : "";

  // Offering work to a member needs project-creator, project-admin or
  // ops-committee standing. If the parent project wasn't in the loaded page we
  // can't prove creator or admin standing, so fall back to the committee check
  // alone.
  const canOffer = (ini: Initiative) =>
    !!address && (managesProject(ini.project_id) || isOpsFor(projectById.get(ini.project_id)?.council));

  // The shared clock in milliseconds, for telling a live offer from a lapsed
  // one (a lapsed offer is not cleaned up on state).
  const nowMs = (clockSeconds || mountSeconds) * 1000;

  // The tab filters are a safety net over what fetchPage returned: they're
  // no-ops when the tab's own chain endpoint answered (its results already
  // satisfy the predicate), and they do the real narrowing on the
  // project-filtered path and the old-node fallback, where fetchPage serves
  // an unfiltered list. "Available" mirrors the chain's definition in
  // query_available_initiatives.go: status OPEN, exactly the set that can
  // still be assigned.
  const tabInitiatives = useMemo(() => {
    if (tab === "available") return initiatives.filter((i) => i.status === InitiativeStatus.OPEN);
    if (tab === "offered") {
      return address
        ? initiatives.filter((i) => i.status === InitiativeStatus.OPEN && isMine(liveOffer(i, nowMs)))
        : [];
    }
    if (tab === "mine") return address ? initiatives.filter((i) => isMine(i.assignee)) : [];
    // `creator` is absent on initiatives written before the field existed, so
    // this narrows to nothing rather than mislabelling them as anyone's.
    if (tab === "authored") return address ? initiatives.filter((i) => isMine(i.creator)) : [];
    return initiatives;
  }, [initiatives, tab, address, isMine, nowMs]);

  const closedCount = useMemo(
    () => tabInitiatives.filter((i) => CLOSED_STATUSES.has(i.status)).length,
    [tabInitiatives],
  );

  // Order comes from the chain (see fetchPage) — no client-side sort here.
  const visibleInitiatives = useMemo(
    () => (showClosed ? tabInitiatives : tabInitiatives.filter((i) => !CLOSED_STATUSES.has(i.status))),
    [tabInitiatives, showClosed],
  );

  // Free-text search over the loaded page, applied client-side on top of the
  // tab/closed filters. Matches title, description, tags, the numeric id (with
  // or without a leading #), assignee address, project name, and the category/
  // tier labels — the same fields a reader scans a row for.
  const searchedInitiatives = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return visibleInitiatives;
    const bare = q.replace(/^#/, "");
    return visibleInitiatives.filter((i) => {
      if (i.title?.toLowerCase().includes(q)) return true;
      if (i.description?.toLowerCase().includes(q)) return true;
      if (i.id === bare) return true;
      if ((i.tags || []).some((t) => t.toLowerCase().includes(q))) return true;
      if (i.assignee?.toLowerCase().includes(q)) return true;
      if (i.creator?.toLowerCase().includes(q)) return true;
      if (projectLabel(i.project_id).toLowerCase().includes(q)) return true;
      const cat = (INITIATIVE_CATEGORY_LABELS[i.category] || i.category || "").toLowerCase();
      const tier = (INITIATIVE_TIER_LABELS[i.tier] || i.tier || "").toLowerCase();
      return cat.includes(q) || tier.includes(q);
    });
    // projectNameById backs projectLabel; re-run when either changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleInitiatives, searchQuery, projectNameById]);

  // Rail widget: live initiatives ranked by how close their conviction is to the
  // required threshold. Terminal ones (already complete or closed) are excluded
  // so the card shows work still climbing, not finished work sitting at 100%.
  const trendingInitiatives = useMemo(
    () =>
      initiatives
        .filter((i) => !CLOSED_STATUSES.has(i.status) && parseFloat(i.required_conviction || "0") > 0)
        .map((i) => {
          const cur = parseFloat(i.current_conviction || "0");
          const req = parseFloat(i.required_conviction || "0");
          // Unclamped: an initiative past its threshold is further along than
          // one sitting exactly on it, and clamping tied them all at 100%.
          return { i, ratio: Math.max(cur / req, 0) };
        })
        .sort((a, b) => b.ratio - a.ratio)
        .slice(0, 5)
        .map(({ i, ratio }) => ({ id: i.id, title: i.title, metric: `${Math.round(ratio * 100)}%` })),
    [initiatives],
  );

  // Clicking a trending row expands that initiative and scrolls to it. Search is
  // cleared first so a filtered-out target still renders (trending is drawn from
  // the current tab's loaded set, so the row is always present once unfiltered).
  const handleTrendingSelect = useCallback((id: string) => {
    setSearchQuery("");
    setExpanded(id);
    requestAnimationFrame(() => {
      document.getElementById(`initiative-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }, []);

  // "No initiatives yet" would be wrong when the only ones loaded are closed
  // and currently hidden, so the empty state names whichever subset is empty.
  const emptyKind =
    tab === "available" ? "available "
    : tab === "offered" ? "offered "
    : tab === "mine" ? "assigned "
    : tab === "authored" ? "authored "
    : closedCount > 0 && !showClosed ? "active "
    : "";
  const emptyMessage = searchQuery.trim()
    ? `No initiatives match "${searchQuery.trim()}"`
    : projectFilter
    ? `No ${emptyKind}initiatives in ${filterProjectLabel}`
    : tab === "offered"
    ? "No initiatives are offered to you right now"
    : emptyKind
    ? `No ${emptyKind}initiatives`
    : "No initiatives yet";

  if (initialLoad) {
    return (
      <div className="space-y-3">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="h-16 animate-pulse rounded-xl sd-hull-tile" />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <ErrorState error={error} onRetry={() => fetchInitiatives(tab, projectFilter, sort)} />
    );
  }

  return (
    <div className="flex gap-6">
      <div className="min-w-0 flex-1">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h2 className="text-lg font-semibold text-white">Initiatives</h2>
          {refreshing && (
            <div className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-600 border-t-indigo-400" />
          )}
        </div>
        {!showForm && (
          <button
            type="button"
            onClick={() => setShowForm(true)}
            disabled={!address || !canCreate}
            title={
              !address
                ? "Connect a wallet to create an initiative"
                : isMember === false
                ? "Only existing members can create initiatives"
                : "MsgCreateInitiative"
            }
            className="sd-btn sd-btn-primary"
          >
            Create initiative
          </button>
        )}
      </div>

      {address && isMember === false && (
        <p className="mb-3 text-xs text-zinc-500">
          Want to create an initiative? Creating initiatives is open to members. Ask any existing{" "}
          <Link href="/contribute?view=members" className="text-indigo-400 hover:text-indigo-300 underline">
            member
          </Link>
          {" "}to invite you in. We&apos;d love to have you contribute.
        </p>
      )}

      {showForm && canCreate && (
        <div className="mb-4 rounded-xl sd-hull-tile p-4">
          <h3 className="mb-3 text-sm font-semibold text-zinc-200">New initiative</h3>
          <div className="space-y-3">
            {createError && (
              <div className="rounded-lg border border-red-800 bg-red-900/20 px-3 py-2 text-sm text-red-400">
                {createError}
              </div>
            )}
            {loadingProjects ? (
              <div className="flex items-center gap-2 px-1 py-2 text-xs text-zinc-500">
                <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-zinc-600 border-t-indigo-400" />
                Loading projects...
              </div>
            ) : projects.length === 0 ? (
              <div className="rounded-lg border border-zinc-700 bg-zinc-800/30 px-3 py-2 text-sm text-zinc-500">
                No projects available — create a project first
              </div>
            ) : (
              <SearchableSelect
                options={projects.map((p) => ({ value: p.id, label: `${p.name} (#${p.id})` }))}
                value={formProjectId}
                onChange={setFormProjectId}
                placeholder="Search projects..."
                emptyMessage="No matching projects"
              />
            )}
            <input
              type="text"
              placeholder="Title"
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
            />
            <textarea
              placeholder="Description"
              value={formDesc}
              onChange={(e) => setFormDesc(e.target.value)}
              rows={3}
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
            />
            <div className="grid grid-cols-2 gap-3">
              <select
                value={formTier}
                onChange={(e) => {
                  // From here on the budget stops moving the tier — an explicit
                  // choice outranks the derived one.
                  setTierTouched(true);
                  setFormTier(e.target.value);
                }}
                className="sd-select"
              >
                {/* Both chain limits are in the label. The budget ceiling is
                    checked at creation and the reputation floor at assignment,
                    and neither was visible anywhere before the rejection. */}
                {TIER_ORDER.map((val) => {
                  const cfg = tierConfigs[val];
                  const label = INITIATIVE_TIER_LABELS[val] || val;
                  return (
                    <option key={val} value={val}>
                      {cfg
                        ? `${label} · up to ${formatDream(cfg.maxBudgetMicro.toString())} ${dream} · ${fmtRep(cfg.minRep)} rep`
                        : label}
                    </option>
                  );
                })}
              </select>
              <select
                value={formCategory}
                onChange={(e) => setFormCategory(e.target.value)}
                className="sd-select"
              >
                {Object.entries(INITIATIVE_CATEGORY_LABELS).map(([val, label]) => (
                  <option key={val} value={val}>{label}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <TagPicker
                options={availableTags}
                value={formTags}
                onChange={setFormTags}
                placeholder={canCreateTags ? "Select or create tags..." : "Select tags..."}
                loading={loadingTags}
                allowCreate={canCreateTags}
              />
              <input
                type="text"
                placeholder={`Budget (${dream})`}
                value={formBudget}
                onChange={(e) => setFormBudget(e.target.value)}
                className="rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            {/* SPARK for the assignee, reserved from what the council escrowed
                for this project. Only offered when the project holds SPARK;
                the chain bounds it three ways and the tightest one is shown. */}
            {sparkRewardRoom && (
              <div>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder={`${sparkDenom} reward (optional)`}
                  value={formSparkReward}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === "" || /^\d*\.?\d*$/.test(v)) setFormSparkReward(v);
                  }}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
                />
                <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                  Paid to the assignee on completion from the project&apos;s escrowed {sparkDenom}.
                  Up to {formatSpark(sparkRewardRoom.room)} {sparkDenom} for this budget and tier
                  (project unreserved {formatSpark(sparkRewardRoom.unreserved)}, budget share{" "}
                  {formatSpark(sparkRewardRoom.share)}, tier cap {formatSpark(sparkRewardRoom.tierCap)}).
                  More {sparkDenom} raises the conviction the work needs. Through a session key the
                  chain caps this lower; the project creator or an admin can reserve more later.
                </p>
                {(() => {
                  const want = parseSparkToUspark(formSparkReward.trim());
                  if (!want || BigInt(want) <= sparkRewardRoom.room) return null;
                  return (
                    <p className="mt-1 text-xs text-red-400">
                      {formatSpark(want)} {sparkDenom} is above what this initiative may reserve.
                      Creating it will be rejected.
                    </p>
                  );
                })()}
              </div>
            )}

            {/* Reserve the new initiative for one member. Nobody can be made
                the assignee by someone else: the member takes the work
                themself, and until the offer lapses nobody else can. */}
            <div>
              <label htmlFor="initiative-offer-to" className="mb-1.5 block text-xs text-zinc-400">
                Offer to a member (optional)
              </label>
              <AddressInput
                id="initiative-offer-to"
                value={formOfferTo}
                onChange={setFormOfferTo}
                resolved={offerToResolved}
              />
              <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                Reserves the initiative for them for 7 days. Only they can take it during that
                time, and it opens to everyone if they don&apos;t. They must be an active member
                with enough reputation for the tier, or creating it will be rejected.
              </p>
            </div>

            {/* Acceptance criteria. Optional, and worth saying why they are
                worth writing: they are fixed before any work starts, so they
                give a challenger something objective to point at and a reviewer
                a real question to answer instead of a free-form impression. */}
            <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-400">
                  Definition of done
                </h4>
                <button
                  type="button"
                  onClick={() => setFormCriteria((prev) => [...prev, { ...EMPTY_CRITERIA_DRAFT }])}
                  disabled={formCriteria.length >= MAX_ACCEPTANCE_CRITERIA}
                  className="sd-btn sd-btn-secondary"
                >
                  Add criterion
                </button>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                Optional, and fixed once the initiative exists. Each criterion gives a
                challenger a concrete claim to dispute and a reviewer a specific question to
                answer. Up to {MAX_ACCEPTANCE_CRITERIA}.
              </p>
              {formCriteria.map((c, idx) => (
                <div key={idx} className="mt-2 rounded border border-zinc-800 p-2">
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      placeholder={`id (defaults to c${idx + 1})`}
                      value={c.id}
                      maxLength={MAX_CRITERIA_ID_LENGTH}
                      onChange={(e) =>
                        setFormCriteria((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, id: e.target.value } : x)),
                        )
                      }
                      className="w-32 rounded border border-zinc-700 bg-zinc-800/50 px-2 py-1 text-xs text-zinc-200 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
                    />
                    <select
                      value={c.type}
                      onChange={(e) =>
                        setFormCriteria((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, type: e.target.value } : x)),
                        )
                      }
                      className="rounded border border-zinc-700 bg-zinc-800/50 px-2 py-1 text-xs text-zinc-200 focus:border-indigo-500 focus:outline-none"
                    >
                      {Object.entries(CRITERIA_TYPE_LABELS).map(([val, label]) => (
                        <option key={val} value={val}>{label}</option>
                      ))}
                    </select>
                    <label className="flex items-center gap-1.5 text-xs text-zinc-400">
                      <input
                        type="checkbox"
                        checked={c.required}
                        onChange={(e) =>
                          setFormCriteria((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, required: e.target.checked } : x)),
                          )
                        }
                      />
                      Required
                    </label>
                    <button
                      type="button"
                      onClick={() => setFormCriteria((prev) => prev.filter((_, i) => i !== idx))}
                      className="ml-auto text-xs text-zinc-500 transition-colors hover:text-red-400"
                    >
                      Remove
                    </button>
                  </div>
                  <input
                    type="text"
                    placeholder="What has to be true for this to be done?"
                    value={c.question}
                    maxLength={MAX_CRITERIA_QUESTION_LENGTH}
                    onChange={(e) =>
                      setFormCriteria((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, question: e.target.value } : x)),
                      )
                    }
                    className="mt-1.5 w-full rounded border border-zinc-700 bg-zinc-800/50 px-2 py-1 text-xs text-zinc-200 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
                  />
                  <input
                    type="text"
                    placeholder="How to verify it (optional)"
                    value={c.howToVerify}
                    maxLength={MAX_CRITERIA_QUESTION_LENGTH}
                    onChange={(e) =>
                      setFormCriteria((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, howToVerify: e.target.value } : x)),
                      )
                    }
                    className="mt-1.5 w-full rounded border border-zinc-700 bg-zinc-800/50 px-2 py-1 text-xs text-zinc-200 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              ))}
            </div>

            {/* Whether this initiative can actually be worked once it exists.
                Both limits belong to the selected tier and both are only
                reported by the chain after a signature, the budget one at
                creation and the reputation one at assignment. */}
            {(() => {
              const cfg = tierConfigs[formTier];
              if (!cfg) return null;
              const tierLabel = INITIATIVE_TIER_LABELS[formTier] || formTier;
              if (cfg.maxBudgetMicro > BigInt(0) && budgetMicro > cfg.maxBudgetMicro) {
                return (
                  <p className="text-xs leading-relaxed text-red-400">
                    A {formatDream(budgetMicro.toString())} {dream} budget exceeds the{" "}
                    {tierLabel} tier maximum of {formatDream(cfg.maxBudgetMicro.toString())}{" "}
                    {dream}. Creating it will be rejected. Raise the tier or lower the budget.
                  </p>
                );
              }
              // Reputation is only a warning: someone else may clear the floor
              // even when the author does not, and the author may intend that.
              const myRep = myMember ? avgReputationFor(myMember, formTags) : 0;
              if (cfg.minRep > 0 && myRep < cfg.minRep) {
                return (
                  <p className="text-xs leading-relaxed text-amber-400">
                    {tierLabel} tier needs {fmtRep(cfg.minRep)} reputation
                    {formTags.length > 0 ? ` on ${formTags.join(", ")}` : ""} to be assigned.
                    You have {fmtRep(myRep)}, so you will not be able to take this on
                    yourself. It has to go to a member who clears the floor.
                  </p>
                );
              }
              return null;
            })()}

            {/* What creating this will cost beyond the budget itself. Both
                notices key on the same chain-wide threshold. */}
            {reviewRequiredAboveMicro !== null &&
              reviewRequiredAboveMicro > BigInt(0) &&
              budgetMicro > reviewRequiredAboveMicro && (
              <p className="text-xs leading-relaxed text-zinc-500">
                A budget this size needs at least one bonded reviewer&apos;s approval before it
                can complete.
                {selectedProjectPermissionless && minBountyRate > 0 && (
                  <>
                    {" "}
                    Because this project is permissionless, creating it also locks{" "}
                    <span style={{ color: "var(--amber)" }}>
                      {formatDream(
                        ((budgetMicro * BigInt(Math.round(minBountyRate * 1e6))) / BigInt(1e6)).toString(),
                      )}{" "}
                      {dream}
                    </span>{" "}
                    of yours as a review bounty, so the review is paid for by whoever
                    commissions the mint.
                  </>
                )}
              </p>
            )}

            <ContentLicenseNotice what="The initiative's title and description" />
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleCreate}
                disabled={
                  submitting ||
                  !formTitle.trim() ||
                  !formProjectId ||
                  (!!formOfferTo.trim() && !offerToResolved.address)
                }
                className="sd-btn sd-btn-primary"
              >
                {submitting
                  ? "Creating..."
                  : formOfferTo.trim()
                  ? "Create and offer"
                  : "Create initiative"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  setCreateError(null);
                }}
                className="sd-btn sd-btn-secondary"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      <ActionBanner
        message={listNotice}
        tone="success"
        onDismiss={() => setListNotice(null)}
        className="mb-3"
      />

      {/* Work reserved for the connected member. An offer lapses on its own,
          so it is worth saying before they go looking for it. */}
      {address && offersToMe > 0 && tab !== "offered" && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-500/30 bg-indigo-500/[0.07] px-4 py-3 text-sm">
          <span className="text-zinc-300">
            {offersToMe === 1
              ? "An initiative is reserved for you."
              : `${offersToMe} initiatives are reserved for you.`}{" "}
            <span className="text-zinc-500">Each offer lasts 7 days.</span>
          </span>
          <button
            type="button"
            onClick={() => {
              selectProject("");
              setSearchQuery("");
              setTab("offered");
            }}
            className="sd-btn sd-btn-secondary"
          >
            Show offers
          </button>
        </div>
      )}

      {/* Search */}
      <div className="mb-3">
        <SearchField
          ref={searchRef}
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder="Search initiatives by title, tag, #id, or assignee..."
        />
      </div>

      {/* Tabs + project filter */}
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="flex flex-1 gap-1 overflow-x-auto rounded-lg sd-hull-tile p-1">
          {tabs.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`flex-1 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                tab === t.key
                  ? "bg-zinc-800 text-white"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="sm:w-48">
          <SearchableSelect
            options={[
              { value: "", label: "All projects" },
              ...projects.map((p) => ({ value: p.id, label: `${p.name} (#${p.id})` })),
            ]}
            value={projectFilter}
            onChange={selectProject}
            placeholder={loadingProjects ? "Loading projects..." : "Filter by project..."}
            emptyMessage="No matching projects"
          />
        </div>
        <div className="sm:w-40">
          <SearchableSelect
            options={(Object.entries(INITIATIVE_SORT_LABELS) as [InitiativeSort, string][]).map(
              ([val, label]) => ({ value: val, label }),
            )}
            value={sort}
            onChange={(v) => setSort(v as InitiativeSort)}
            searchable={false}
          />
        </div>
      </div>

      {/* Only worth a control once there's something to reveal. The Available
          tab is open-only by definition, so it never has a closed count. */}
      {tab !== "available" && (closedCount > 0 || showClosed) && (
        <div className="mb-3 flex justify-end">
          <button
            type="button"
            onClick={() => setShowClosed((v) => !v)}
            className="text-xs text-zinc-500 underline transition-colors hover:text-zinc-300"
          >
            {showClosed
              ? "Hide closed initiatives"
              : `Show ${closedCount} closed initiative${closedCount === 1 ? "" : "s"}`}
          </button>
        </div>
      )}

      {searchedInitiatives.length === 0 ? (
        <div className="rounded-xl sd-hull-tile p-12 text-center">
          <p className="text-zinc-400">{emptyMessage}</p>
          {searchQuery.trim() && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="mt-3 text-xs text-indigo-400 underline hover:text-indigo-300"
            >
              Clear search
            </button>
          )}
          {projectFilter && (
            <button
              type="button"
              onClick={() => selectProject("")}
              className="mt-3 text-xs text-indigo-400 underline hover:text-indigo-300"
            >
              Clear project filter
            </button>
          )}
          {/* A tab filtered client-side can come up empty while later pages
              still hold matches, so the empty state has to offer the next
              page too. Otherwise the list would be a dead end. */}
          {nextKey && (
            <div>
              <button
                type="button"
                onClick={loadMore}
                disabled={loadingMore}
                className="mt-3 text-xs text-indigo-400 underline hover:text-indigo-300 disabled:opacity-50"
              >
                {loadingMore ? "Loading..." : "Load more initiatives"}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {searchedInitiatives.map((ini) => {
            // Your position on this initiative and the total staked pool, used by
            // the YOU pill, the segmented meter, and the stake/unstake panel.
            // `info` absent means the stakes query hasn't landed; poolMicro stays
            // undefined so the tooltip omits the DREAM backing rather than
            // claiming none. The conviction bar itself doesn't wait on it.
            const info = stakeInfo[ini.id];
            const mineStakes = address ? (info?.stakes ?? []).filter((s) => isMine(s.staker)) : [];
            const yoursMicro = mineStakes.reduce((s, x) => s + BigInt(x.amount || "0"), BigInt(0));
            const poolMicro = info ? BigInt(info.poolTotal) : undefined;
            const hasStake = yoursMicro > BigInt(0);
            const iniCouncil = projectById.get(ini.project_id)?.council;
            const isOpsCommitteeMember = isOpsFor(iniCouncil);
            const opsCommitteeName = projectReviewCommittee(iniCouncil) ?? "Operations Committee";
            // The member this OPEN initiative is reserved for, "" when there
            // is no offer or it has lapsed. Until it lapses only they can
            // take the work (ErrInitiativeReserved for anyone else).
            const reservedFor =
              ini.status === InitiativeStatus.OPEN ? liveOffer(ini, nowMs) : "";
            const offeredToMe = !!reservedFor && isMine(reservedFor);
            // Prefer the on-demand recompute once this card has been opened
            // and the node served it; otherwise the stored figure from the
            // list. The recompute outlives the card being collapsed so the
            // meter reads the same open or shut.
            const live = liveConviction[ini.id] ?? null;
            const curConv = live ? live.total : parseFloat(ini.current_conviction || "0");
            const reqConv =
              live && live.threshold > 0
                ? live.threshold
                : parseFloat(ini.required_conviction || "0");
            // Your DREAM stated as a plain fraction of the pool rather than a
            // percentage. A bare "17% of pool" invited being read as your share
            // of the initiative's progress, which it is not: DREAM share and
            // conviction share diverge under sqrt dampening and the per-member
            // cap (30 of 180 DREAM is 17% of the pool but 25% of the conviction
            // once four members are all capped). The percentage that decides
            // anything is the conviction one, below.
            const poolStr =
              poolMicro !== undefined ? `of ${formatDream(poolMicro.toString())} staked` : "";
            // Adding is for live work only. Withdrawing is not: of the three
            // terminal statuses, only COMPLETED releases anything. CLOSED and
            // REJECTED settle the accrued rewards and then leave the principal
            // locked and the stake record in place (settleInitiativeStakes in
            // x/rep/keeper/initiative.go), and the chain's RemoveStake carries
            // no status gate at all. Gating both buttons on "not terminal" left
            // those rows rendering a YOU pill over DREAM whose owner had no way
            // to reach it.
            const canAddStake = !CLOSED_STATUSES.has(ini.status);
            // Completion unlocks and deletes every stake, so a COMPLETED
            // initiative has an empty pool by design rather than by neglect.
            const stakesReleased = ini.status === InitiativeStatus.COMPLETED;
            const canWithdrawStake = hasStake && !stakesReleased;
            // A withdrawal from terminal work is a plain refund: conviction no
            // longer decides anything, so the panel's projections are noise.
            const terminalWithdrawal = !canAddStake && !stakesReleased;
            // The external-conviction gate the chain checks alongside the total.
            // A self-assigned initiative needs self_assigned_external_conviction_ratio
            // of the threshold from unaffiliated members (0.75 by default)
            // instead of external_conviction_ratio. The chain also treats an
            // assignee sitting on the project's SPARK funder as self-assigned
            // while the initiative carries project SPARK; that case needs the
            // funder group's members and is not detected here.
            const extConv = live ? live.external : parseFloat(ini.external_conviction || "0");
            // IsSelfAssigned counts the initiative's AUTHOR as well as the
            // project's creator and its admins (x/rep/keeper/helpers.go).
            // Testing only the project creator understated the gate by half
            // for an author who took on their own initiative under someone
            // else's project.
            const selfAssigned =
              !!ini.assignee &&
              (ini.assignee === ini.creator ||
                projectCreatorById.get(ini.project_id) === ini.assignee ||
                (projectById.get(ini.project_id)?.admins || []).includes(ini.assignee));
            const extRatio = selfAssigned
              ? convictionParams.selfAssignedExternalRatio
              : convictionParams.externalRatio;
            const extReqConv = reqConv * extRatio;

            // Endorsement standing, mirroring msg_server_approve_initiative.go:
            // an active stake on the initiative or a seat on the Operations
            // Committee, minus the conflict-of-interest exclusion that bars the
            // assignee and the parent project's creator and admins from judging
            // the work.
            // Ending the initiative is committee-only; a staker's button only
            // records the advisory endorsement.
            const inReview =
              ini.status === InitiativeStatus.SUBMITTED ||
              ini.status === InitiativeStatus.IN_REVIEW;
            const isConflicted =
              !!address &&
              (isMine(ini.assignee) || runsProject(ini.project_id));
            const canReview =
              inReview && !!address && !isConflicted && (hasStake || isOpsCommitteeMember);
            const youApproved = (ini.approvals ?? []).some((a) => isMine(a));
            // Shared stake/unstake panel values. Only this row's panel reads
            // them, but they're cheap and keep the JSX below branch-free. In
            // unstake mode the amount is bounded by the signer's position.
            const panelOpen = stakePickerFor === ini.id;
            const isUnstakePanel = panelOpen && stakeMode === "unstake";
            // Exact, from the string. What the panel projects and what the tx
            // sends must be the same micro-DREAM figure, or the "Use" button
            // fills an amount the projection agrees with and the stake falls
            // short of.
            const amtMicro = parseDreamToMicro(stakeAmount);
            const maxDreamStr = formatDreamExact(yoursMicro.toString());
            const overPosition = isUnstakePanel && amtMicro > yoursMicro;
            // AddStake rejects anything that would push a member's total on one
            // initiative past max_initiative_stake_per_member, so catch it here
            // rather than letting the tx fail at broadcast.
            const overStakeCap =
              !isUnstakePanel &&
              maxStakePerMemberMicro !== null &&
              yoursMicro + amtMicro > maxStakePerMemberMicro;
            const stakeHeadroomStr =
              maxStakePerMemberMicro !== null && maxStakePerMemberMicro > yoursMicro
                ? formatDreamExact((maxStakePerMemberMicro - yoursMicro).toString())
                : "0";
            const amountOk = amtMicro > BigInt(0) && !overPosition && !overStakeCap;
            // Conviction after this withdrawal. Conviction is not proportional
            // to DREAM: it is sqrt-damped and capped per member, so the old
            // pool-share estimate (conviction falls by your share of the pool)
            // was wrong by roughly 2x in both directions — worst where a staker
            // sits at the per-member cap, whose conviction doesn't move at all
            // until the withdrawal drops them under it. Recompute your own
            // contribution before and after under the chain's own rules and
            // swap it into the reported total.
            // From the shared clock, so a maturing position climbs on its own
            // instead of freezing until something else re-renders the page.
            // `|| mountSeconds` covers the server/hydration snapshot, which is
            // 0 by design so the two renders agree on a value.
            const nowSeconds = clockSeconds || mountSeconds;
            const yoursConvNow = stakerConviction(mineStakes, reqConv, nowSeconds, convictionParams);
            const yoursConvAfter = stakerConviction(
              stakesAfterWithdrawal(mineStakes, amtMicro),
              reqConv,
              nowSeconds,
              convictionParams,
            );
            const atConvictionCap =
              reqConv > 0 && yoursConvNow >= reqConv * convictionParams.maxSharePerMember - 1e-9;
            // Your slice of the conviction actually gathered — the same fraction
            // the meter draws as your segment, so the panel and the bar agree.
            // Clamped: yoursConvNow is projected client-side from live stake
            // records at the current second, while curConv can be the chain's
            // last stored recompute (and omits the reputation multiplier). The
            // two can disagree enough to put a lone staker "over 100% of the
            // total", which is nonsense on its face. The meter already clamps
            // its segment the same way.
            const convShare =
              curConv > 0 && yoursConvNow > 0 ? Math.min(yoursConvNow / curConv, 1) : 0;
            const postConv = Math.max(0, curConv - yoursConvNow + yoursConvAfter);
            const postConvPct = reqConv > 0 ? Math.round(Math.min(postConv / reqConv, 1) * 100) : 0;
            const remainingMicro = isUnstakePanel && amountOk ? yoursMicro - amtMicro : BigInt(0);
            // Conviction after this addition. A new stake enters at zero weight
            // and matures linearly over two half-lives, so the instant after the
            // tx nothing has moved: the figure worth showing is where the
            // initiative lands once the stake has matured. Existing stakes are
            // counted at full weight too, since they mature on the same clock,
            // and everyone else's conviction is held at its current value. Both
            // of those make the projection a floor rather than a forecast: other
            // members' stakes are also still maturing upward.
            const maturitySeconds = 2 * convictionParams.halfLifeSeconds;
            const yoursConvMature = convictionFromMatured(
              Number(yoursMicro + amtMicro),
              reqConv,
              convictionParams,
            );
            const addPostConv = Math.max(0, curConv - yoursConvNow + yoursConvMature);
            const addPostConvPct =
              reqConv > 0 ? Math.round(Math.min(addPostConv / reqConv, 1) * 100) : 0;
            // The position that first reaches the per-member cap: conviction is
            // the square root of matured micro-DREAM, so the cap in DREAM is the
            // cap squared. The omitted reputation multiplier only shortens that
            // distance, so this is a safe answer to "how much is enough".
            const capPositionMicro = Math.pow(reqConv * convictionParams.maxSharePerMember, 2);
            const addHitsCap =
              reqConv > 0 && yoursConvMature >= reqConv * convictionParams.maxSharePerMember - 1e-9;
            // Overstaking. Conviction is capped per member, so DREAM past
            // `capPositionMicro` buys reward share and no progress at all. Two
            // distinct cases, and only the first was previously caught:
            //   - the entry overshoots the cap, so part of it is surplus;
            //   - the EXISTING position already reaches the cap on its own, so
            //     the whole entry is surplus.
            // The second is the trap. The old check keyed on `yoursConvNow`,
            // which is time-weighted, so a young position destined for the cap
            // reads as far below it and the warning stayed silent exactly when
            // the user was about to waste DREAM. Cap distance is a question
            // about the position, not about how long it has been held.
            const positionCapsAlone = reqConv > 0 && Number(yoursMicro) >= capPositionMicro;
            const capHeadroomMicro = Math.max(0, capPositionMicro - Number(yoursMicro));
            const surplusMicro = Math.max(0, Number(yoursMicro + amtMicro) - capPositionMicro);
            const overstaking = reqConv > 0 && amtMicro > BigInt(0) && surplusMicro > 0;
            // Only project when there is a threshold to project against and an
            // amount that would actually be accepted.
            const showAddProjection = !isUnstakePanel && amountOk && reqConv > 0;
            return (
            <div key={ini.id} id={`initiative-${ini.id}`} className="@container rounded-xl sd-hull-tile">
              {/* Conviction-first row (design 1b): the title leads, the funding
                  meter is the primary right-hand axis, and every open row carries
                  a Stake affordance. The right cluster drops below the title where
                  the pane is narrow (@2xl). Container queries, not viewport ones:
                  the list shares the pane with a fixed sidebar and the rail. */}
              <div
                onClick={() => setExpanded(expanded === ini.id ? null : ini.id)}
                className="flex cursor-pointer flex-col gap-3 rounded-xl px-4 py-3 transition-colors hover:bg-white/[0.02] @2xl:flex-row @2xl:items-center @2xl:gap-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 truncate text-sm font-semibold text-zinc-100">
                      {ini.title}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-zinc-500">#{ini.id}</span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${statusColor(ini.status)}`}>
                      {INITIATIVE_STATUS_LABELS[ini.status] || ini.status}
                    </span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${tierColor(ini.tier)}`}>
                      {INITIATIVE_TIER_LABELS[ini.tier] || ini.tier}
                    </span>
                    {/* Your position, visible without expanding (design 2a). */}
                    {hasStake && (
                      <span
                        title="Your stake on this initiative"
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/[0.13] px-2 py-0.5 font-mono text-[10px] font-semibold text-indigo-300"
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-indigo-400" />
                        YOU {formatDream(yoursMicro.toString())} {dream}
                      </span>
                    )}
                  </div>
                  {/* One compact metadata line — project (links through),
                      category, budget, assignee. Budget and conviction are not
                      repeated in the expanded panel. */}
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500">
                    <Link
                      href={`/contribute?view=projects&project=${ini.project_id}`}
                      title={`View project ${projectLabel(ini.project_id)} (#${ini.project_id})`}
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex min-w-0 max-w-[16rem] items-center gap-1 text-indigo-300/90 transition-colors hover:text-indigo-200"
                    >
                      <svg className="h-3.5 w-3.5 shrink-0 text-indigo-400/70" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12.75V12A2.25 2.25 0 014.5 9.75h15A2.25 2.25 0 0121.75 12v.75m-8.69-6.44l-2.12-2.12a1.5 1.5 0 00-1.061-.44H4.5A2.25 2.25 0 002.25 6v12a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9a2.25 2.25 0 00-2.25-2.25h-5.379a1.5 1.5 0 01-1.06-.44z" />
                      </svg>
                      <span className="truncate">{projectLabel(ini.project_id)}</span>
                    </Link>
                    <span className="text-zinc-700">·</span>
                    <span>{INITIATIVE_CATEGORY_LABELS[ini.category] || ini.category}</span>
                    <span className="text-zinc-700">·</span>
                    <span className="font-mono">{formatDream(ini.budget)} {dream}</span>
                    {ini.spark_reward && ini.spark_reward !== "0" && (
                      <span className="font-mono" title={`${sparkDenom} reserved from the project, paid on completion`}>
                        + {formatSpark(ini.spark_reward)} {sparkDenom}
                      </span>
                    )}
                    {ini.assignee && (
                      <>
                        <span className="text-zinc-700">·</span>
                        <span className="truncate">Assigned <AssigneeName address={ini.assignee} /></span>
                      </>
                    )}
                    {reservedFor && (
                      <>
                        <span className="text-zinc-700">·</span>
                        <span className="truncate" style={{ color: "var(--amber)" }}>
                          {offeredToMe ? (
                            "Reserved for you"
                          ) : (
                            <>Reserved for <AssigneeName address={reservedFor} /></>
                          )}
                        </span>
                      </>
                    )}
                    {/* The next scheduled transition, for the one status that
                        has one. Visible without expanding, because "when does
                        this land" is the question an in-review row raises. */}
                    <CompletionSchedule initiative={ini} />
                  </div>
                </div>

                <div className="flex items-center gap-3 @2xl:shrink-0 @2xl:gap-4">
                  <div className="min-w-0 flex-1 @2xl:w-56 @2xl:flex-none">
                    <ConvictionMeter
                      current={curConv}
                      required={reqConv}
                      yours={yoursConvNow}
                      externalCurrent={extConv}
                      externalRequired={extReqConv}
                      externalRatio={extRatio}
                      selfAssigned={selfAssigned}
                      poolMicro={poolMicro}
                      budgetMicro={BigInt(ini.budget || "0")}
                      released={stakesReleased}
                    />
                  </div>
                  {/* Stake affordance, keyed to your position (design 2a): Stake
                      when you hold none, Add + Unstake when you do. Both open
                      the shared amount panel below — unstaking supports partial
                      withdrawals, so it takes an amount, not a confirmation. */}
                  {(canAddStake || canWithdrawStake) && (
                    <div className="flex shrink-0 items-center gap-2">
                      {canAddStake && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openStakePanel(ini.id, "stake");
                          }}
                          disabled={!canStake}
                          title={
                            !address
                              ? "Connect a wallet to stake"
                              : isMember === false
                              ? "Only existing members can stake"
                              : positionCapsAlone
                              ? `Add to your stake. Your position already reaches the per-member conviction cap, so more ${dream} earns rewards rather than adding progress`
                              : hasStake
                              ? "Add to your stake"
                              : `Stake ${dream} toward this initiative's conviction`
                          }
                          className="rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-3 py-1.5 text-xs font-semibold text-indigo-300 transition-colors hover:bg-indigo-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {hasStake ? "Add" : "Stake"}
                        </button>
                      )}
                      {canWithdrawStake && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openStakePanel(ini.id, "unstake");
                          }}
                          title={
                            terminalWithdrawal
                              ? `This initiative is closed. Withdraw your stake to unlock the ${dream}`
                              : "Withdraw some or all of your stake"
                          }
                          className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-zinc-400 transition-colors hover:bg-white/[0.07] hover:text-zinc-200"
                        >
                          Unstake
                        </button>
                      )}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setExpanded(expanded === ini.id ? null : ini.id);
                    }}
                    aria-label={expanded === ini.id ? "Collapse details" : "Expand details"}
                    className="shrink-0 rounded-md p-1 text-zinc-500 transition-colors hover:text-zinc-300"
                  >
                    <svg
                      className={`h-4 w-4 transition-transform ${expanded === ini.id ? "rotate-180" : ""}`}
                      fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>
                </div>
              </div>

              {/* Add/withdrawal panel, directly under the row's Add/Unstake buttons
                  so the amount field sits next to the control that opened it,
                  rather than at the bottom of the expanded details. */}
              {stakePickerFor === ini.id && (
                <div className="mx-4 mb-3 rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label className="block text-xs text-zinc-400">
                      {isUnstakePanel ? `Withdraw ${dream} from your stake` : `Stake ${dream} toward conviction`}
                    </label>
                    {isUnstakePanel && (
                      <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                        Position {maxDreamStr}
                      </span>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      inputMode="decimal"
                      autoFocus
                      placeholder={`Amount (${dream})`}
                      value={stakeAmount}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v === "" || /^\d*\.?\d*$/.test(v)) setStakeAmount(v);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && amountOk) {
                          if (isUnstakePanel) handleUnstake(ini.id);
                          else handleStake(ini.id);
                        }
                      }}
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
                    />
                    {isUnstakePanel && (
                      <button
                        type="button"
                        onClick={() => setStakeAmount(dreamInputExact(yoursMicro))}
                        disabled={yoursMicro <= BigInt(0)}
                        title="Fill your whole position"
                        className="shrink-0 rounded-lg border border-zinc-700 px-2.5 py-2 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-600 hover:text-white disabled:opacity-50"
                      >
                        Max
                      </button>
                    )}
                  </div>
                  {stakeAmount !== "" && !amountOk && (
                    <p className="mt-1.5 text-xs text-red-400">
                      {overPosition
                        ? `Enter at most ${maxDreamStr} ${dream}`
                        : overStakeCap
                        ? `One member may stake at most ${formatDream(
                            (maxStakePerMemberMicro ?? BigInt(0)).toString(),
                          )} ${dream} on an initiative. You can add ${stakeHeadroomStr} more.`
                        : /[,\s]/.test(stakeAmount.trim())
                        ? // parseFloat used to read "1,000" as 1 and stake a
                          // thousandth of what was meant, silently. Rejecting it
                          // is right; saying why keeps that from reading as a
                          // broken field.
                          "Enter the amount without separators, for example 1000.5"
                        : "Enter a valid amount greater than 0"}
                    </p>
                  )}
                  {showAddProjection && overstaking && (
                    <div className="mt-2 flex items-start gap-2 rounded-lg border border-amber-700/50 bg-amber-900/15 px-2.5 py-2">
                      <svg
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400"
                        fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
                        aria-hidden="true"
                      >
                        <path
                          strokeLinecap="round" strokeLinejoin="round"
                          d="M12 9v3.75m0 3.75h.008M10.34 3.94l-7.6 13.16A1.5 1.5 0 004.04 19.5h15.92a1.5 1.5 0 001.3-2.4L13.66 3.94a1.5 1.5 0 00-2.6 0z"
                        />
                      </svg>
                      <div className="min-w-0 text-xs leading-relaxed text-amber-300">
                        {positionCapsAlone ? (
                          <>
                            <span className="font-semibold">
                              This adds no conviction.
                            </span>{" "}
                            Your {formatDreamExact(yoursMicro.toString())} {dream} already reaches your
                            per-member cap, so the meter won&apos;t move however much you add.
                          </>
                        ) : (
                          <>
                            <span className="font-semibold">
                              Only {formatDreamFloor(capHeadroomMicro)} {dream} of this adds conviction.
                            </span>{" "}
                            The remaining {formatDreamCeil(surplusMicro)} {dream} is past your per-member cap.
                            {capHeadroomMicro >= 10_000 && (
                              /* Fills the headroom to the last micro-DREAM, not
                                 the two-decimal figure in the label. Rounding
                                 the fill to hundredths left up to 0.009999
                                 DREAM of headroom unstaked, so reaching the cap
                                 always took a second top-up stake. The label
                                 stays short; the title carries the exact
                                 figure the field will hold. */
                              <button
                                type="button"
                                onClick={() =>
                                  setStakeAmount(dreamInputExact(BigInt(Math.floor(capHeadroomMicro))))
                                }
                                title={`Fills the exact remaining headroom, ${formatDreamExact(
                                  String(Math.floor(capHeadroomMicro)),
                                )} ${dream}`}
                                className="ml-1.5 rounded border border-amber-700/60 px-1.5 py-0.5 font-medium text-amber-200 transition-colors hover:border-amber-600 hover:bg-amber-900/30"
                              >
                                Use {formatDreamFloor(capHeadroomMicro)}
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  )}
                  <p className="mt-2 text-xs leading-relaxed text-zinc-500">
                    {isUnstakePanel && terminalWithdrawal ? (
                      // Conviction decides nothing on ended work, so projecting
                      // it here would be arithmetic about a threshold that can
                      // no longer be reached. What the staker needs to know is
                      // that the DREAM is theirs and only a withdrawal moves it.
                      <>
                        This initiative has ended, so the stake earns nothing further. Rewards were settled when
                        it closed. Withdrawing returns the principal to your balance.
                        {amountOk && remainingMicro > BigInt(0)
                          ? ` ${formatDreamExact(remainingMicro.toString())} ${dream} stays locked until you withdraw it too.`
                          : ""}
                      </>
                    ) : isUnstakePanel ? (
                      <>
                        {yoursConvAfter >= yoursConvNow ? (
                          <>
                            Conviction stays near{" "}
                            <span className="font-mono text-zinc-300">{postConvPct}%</span>{" "}
                            of what this initiative needs. Your remaining stake still counts for as much, since a
                            member&apos;s conviction is capped at a share of the threshold.
                          </>
                        ) : (
                          <>
                            Conviction drops to roughly{" "}
                            <span className="font-mono text-zinc-300">{postConvPct}%</span> of what this
                            initiative needs.
                          </>
                        )}
                        {amountOk && remainingMicro > BigInt(0)
                          ? ` ${formatDreamExact(remainingMicro.toString())} ${dream} stays staked.`
                          : amountOk
                          ? " Withdrawing everything returns the full amount and you'd stake again from zero."
                          : ""}
                      </>
                    ) : showAddProjection ? (
                      <>
                        {/* Under the amber callout, so this paragraph explains
                            rather than warns. When the position already caps, it
                            must NOT lead with "your conviction rises to 933":
                            that is true and irrelevant, since it rises to 933
                            whether or not this stake happens. */}
                        {positionCapsAlone ? (
                          <>
                            {/* Staking past the cap is allowed and not pointless:
                                completion rewards are proportional to DREAM
                                staked, not to conviction. Saying so is the honest
                                version of leaving Stake enabled. */}
                            One member can contribute at most{" "}
                            <span className="font-mono text-zinc-300">
                              {formatConviction(reqConv * convictionParams.maxSharePerMember)}
                            </span>{" "}
                            of the {formatConviction(reqConv)} conviction this initiative needs, which{" "}
                            {formatDreamCeil(capPositionMicro)} {dream} already reaches. Staking more still raises
                            your share of the rewards paid out on completion. To move the meter, ask another
                            member to stake.
                          </>
                        ) : (
                          <>
                            {/* A projection, not a receipt: staking moves nothing
                                immediately, because the chain weights a stake by
                                how long it has been held. Saying only "conviction
                                rises to X%" would have the staker watch an
                                unchanged meter and assume the tx failed. */}
                            Once it matures, this stake takes your conviction from{" "}
                            <span className="font-mono text-zinc-300">{formatConviction(yoursConvNow)}</span> to{" "}
                            <span className="font-mono text-zinc-300">{formatConviction(yoursConvMature)}</span>,
                            putting this initiative at roughly{" "}
                            <span className="font-mono text-zinc-300">{addPostConvPct}%</span> of the{" "}
                            {formatConviction(reqConv)} conviction it needs. A new stake starts at zero weight and
                            reaches full weight over {formatDurationApprox(maturitySeconds)}, so the meter
                            won&apos;t move the moment you stake.
                            {addHitsCap && !overstaking
                              ? ` That is the most one member can contribute, and ${formatDreamCeil(capPositionMicro)} ${dream} staked here is exactly what reaches it.`
                              : ""}
                          </>
                        )}
                      </>
                    ) : positionCapsAlone ? (
                      <>
                        Your position already reaches the per-member cap of{" "}
                        {formatConviction(reqConv * convictionParams.maxSharePerMember)}{" "}
                        conviction, the most one member can contribute here. More {dream} raises your share of the
                        completion rewards rather than this initiative&apos;s progress. To raise the conviction, ask another member to stake.
                      </>
                    ) : (
                      <>
                        Your stake counts toward the{" "}
                        {parseFloat(ini.required_conviction || "0").toFixed(2)} conviction this initiative needs.
                        You can unstake or claim rewards later from the Staking view.
                      </>
                    )}
                  </p>
                  <div className="mt-2.5 flex gap-2">
                    <button
                      type="button"
                      onClick={() => (isUnstakePanel ? handleUnstake(ini.id) : handleStake(ini.id))}
                      disabled={
                        !amountOk ||
                        actionLoading === (isUnstakePanel ? `unstake-${ini.id}` : `stake-${ini.id}`)
                      }
                      className="sd-btn sd-btn-primary"
                    >
                      {actionLoading === (isUnstakePanel ? `unstake-${ini.id}` : `stake-${ini.id}`)
                        ? isUnstakePanel
                          ? "Unstaking..."
                          : "Staking..."
                        : isUnstakePanel
                        ? "Unstake"
                        : "Stake"}
                    </button>
                    <button
                      type="button"
                      onClick={closeStakePanel}
                      className="sd-btn sd-btn-secondary"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {actionError?.id === ini.id && (
                <p className="mx-4 mb-2 text-xs text-red-400">{actionError.message}</p>
              )}
              {actionNotice?.id === ini.id && (
                <p className="mx-4 mb-2 text-xs text-emerald-400">{actionNotice.message}</p>
              )}

              {expanded === ini.id && (
                <div className="border-t border-zinc-800 px-4 py-3 text-sm">
                  {/* Description + metadata on the left, your position card on the
                      right (design 2a). ID/budget/conviction live in the row. */}
                  <div className="grid grid-cols-1 gap-6 @2xl:grid-cols-[minmax(0,1fr)_17rem]">
                    <div className="min-w-0">
                      {ini.description && <p className="mb-3 text-zinc-400">{ini.description}</p>}

                      {(ini.creator || ini.assignee || (ini.self_assign_bond && ini.self_assign_bond !== "0") || ini.deliverable_uri) && (
                        <dl className="flex flex-wrap gap-x-8 gap-y-2">
                          {/* Authorship is only on state for initiatives created
                              after the creator field shipped; older ones simply
                              omit the term rather than showing a blank. */}
                          {ini.creator && (
                            <div className="min-w-0">
                              <dt className="text-xs text-zinc-500">Author</dt>
                              <dd className="text-zinc-300">
                                <CopyableAddress address={ini.creator} prefixLen={10} suffixLen={6} resolveName />
                              </dd>
                            </div>
                          )}
                          {ini.assignee && (
                            <div className="min-w-0">
                              <dt className="text-xs text-zinc-500">Assignee</dt>
                              <dd className="text-zinc-300">
                                <CopyableAddress address={ini.assignee} prefixLen={10} suffixLen={6} resolveName />
                              </dd>
                            </div>
                          )}
                          {ini.self_assign_bond && ini.self_assign_bond !== "0" && (
                            <div>
                              <dt className="text-xs text-zinc-500">Self-assign bond</dt>
                              <dd style={{ color: "var(--amber)" }}>{formatDream(ini.self_assign_bond)} {dream}</dd>
                            </div>
                          )}
                          {ini.deliverable_uri && (
                            <div className="min-w-0 max-w-xs">
                              <dt className="text-xs text-zinc-500">Deliverable</dt>
                              <dd className="truncate text-zinc-300">{ini.deliverable_uri}</dd>
                            </div>
                          )}
                          {/* Staker endorsements. Kept separate from the
                              reviewer verdicts below, because they are a
                              different claim: this one says members who backed
                              the work like the result, and nothing reads it. */}
                          {inReview && (ini.approvals?.length ?? 0) > 0 && (
                            <div className="min-w-0">
                              <dt className="text-xs text-zinc-500">Endorsements</dt>
                              <dd className="text-emerald-400">
                                {ini.approvals.length} staker
                                {ini.approvals.length === 1 ? "" : "s"}
                              </dd>
                            </div>
                          )}
                        </dl>
                      )}

                      {ini.tags?.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {ini.tags.map((tag) => (
                            <span key={tag} className="rounded-full bg-zinc-800 px-2 py-0.5 text-xs text-zinc-400">{tag}</span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* YOUR POSITION (design 2a): your exposure, share of the
                        pool, and the same Add / Unstake affordances as the row.
                        Add and Unstake both open the shared amount panel below. */}
                    <div>
                      <div className="rounded-xl border border-indigo-500/20 bg-zinc-950/40 p-4">
                        <div className="font-mono text-[10px] font-semibold tracking-wider text-indigo-400">
                          YOUR POSITION
                        </div>
                        {!address ? (
                          <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                            Connect a wallet to stake on this initiative.
                          </p>
                        ) : hasStake ? (
                          <>
                            <div className="mt-2 flex items-baseline gap-1.5">
                              <span className="font-mono text-2xl font-semibold text-zinc-100">
                                {formatDream(yoursMicro.toString())}
                              </span>
                              <span className="text-xs text-zinc-500">{dream} {poolStr}</span>
                            </div>
                            <div className="mt-2.5 flex flex-col gap-1 font-mono text-[10.5px] text-zinc-500">
                              <span>{mineStakes.length} stake{mineStakes.length === 1 ? "" : "s"}</span>
                              {/* What the position is actually worth to the
                                  completion gate. Worth stating separately from
                                  the DREAM figure above: the two diverge once
                                  sqrt dampening and the per-member cap bite, and
                                  at the cap more DREAM buys no more conviction. */}
                              {reqConv > 0 && (
                                <span>
                                  {Math.round(yoursConvNow).toLocaleString()} conviction ·{" "}
                                  {Math.round(convShare * 100)}% of the total
                                  {atConvictionCap
                                    ? " · at the per-member cap"
                                    : positionCapsAlone
                                    ? " · reaches the per-member cap once matured"
                                    : ""}
                                </span>
                              )}
                              <span>
                                {terminalWithdrawal
                                  ? `This initiative has ended. Closing does not return staked ${dream}, so withdraw to unlock it.`
                                  : "Withdraw any amount, up to the full position."}
                              </span>
                            </div>
                            {(canAddStake || canWithdrawStake) && (
                              <div className="mt-3 flex gap-2">
                                {canAddStake && (
                                  <button
                                    type="button"
                                    onClick={() => openStakePanel(ini.id, "stake")}
                                    disabled={!canStake}
                                    className="flex-1 rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-3 py-2 text-xs font-semibold text-indigo-300 transition-colors hover:bg-indigo-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                                  >
                                    Add stake
                                  </button>
                                )}
                                {canWithdrawStake && (
                                  <button
                                    type="button"
                                    onClick={() => openStakePanel(ini.id, "unstake")}
                                    className={`rounded-lg border border-white/10 px-3 py-2 text-xs font-medium text-zinc-400 transition-colors hover:bg-white/[0.07] hover:text-zinc-200 ${
                                      canAddStake ? "" : "flex-1"
                                    }`}
                                  >
                                    Unstake
                                  </button>
                                )}
                              </div>
                            )}
                          </>
                        ) : (
                          <>
                            <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                              You haven&apos;t staked here. Backing an initiative signals it should be built and is
                              refundable until it&apos;s accepted.
                            </p>
                            {canAddStake && (
                              <button
                                type="button"
                                onClick={() => openStakePanel(ini.id, "stake")}
                                disabled={!canStake}
                                title={isMember === false ? "Only existing members can stake" : undefined}
                                className="sd-btn sd-btn-primary mt-3 w-full justify-center"
                              >
                                Stake {dream}
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* The same schedule the row summarises, spelled out: what
                      the block actually does when it arrives. */}
                  <CompletionSchedule initiative={ini} detail />

                  {/* DREAM members escrow for the assignee, paid only on
                      completion. Distinct from the review bounty below, which
                      pays reviewers per verdict. */}
                  <InitiativeBountyPanel
                    initiative={ini}
                    projectCreator={projectCreatorById.get(ini.project_id)}
                    projectAdmins={projectById.get(ini.project_id)?.admins}
                    onChanged={() => { void fetchInitiatives(tab, projectFilter, sort); }}
                  />

                  {/* SPARK for the assignee: reserved from the project's
                      escrowed SPARK, or sponsored by members and groups
                      (chain v1.1.2). Paid with the DREAM reward. */}
                  <InitiativeSparkPanel
                    initiative={ini}
                    project={projectById.get(ini.project_id)}
                    isOpsCommitteeMember={isOpsCommitteeMember}
                    onChanged={() => {
                      void fetchInitiatives(tab, projectFilter, sort);
                      void reloadProjects();
                    }}
                  />

                  {/* The bonded-reviewer gate: verdicts filed on the deliverable,
                      the bounty bidding for reviewer attention, and the actions a
                      reviewer or the Operations Committee can take. Full width
                      below the two columns, and mounted only while the card is
                      open, since it owns four reads of its own. */}
                  <InitiativeReviewPanel
                    initiative={ini}
                    projectCreator={projectCreatorById.get(ini.project_id)}
                    projectAdmins={projectById.get(ini.project_id)?.admins}
                    isOpsCommitteeMember={isOpsCommitteeMember}
                    onChanged={() => { void fetchInitiatives(tab, projectFilter, sort); }}
                  />

                  {/* Swarm threads about this initiative. The project's
                      creator and admins, the initiative's creator and its
                      assignee pin. */}
                  <Discussions
                    className="mt-4"
                    subject={`rep/initiative/${ini.id}`}
                    managers={[
                      projectCreatorById.get(ini.project_id),
                      ...(projectById.get(ini.project_id)?.admins ?? []),
                      ini.creator,
                      ini.assignee,
                    ]}
                  />

                  {/* Disputes over the same deliverable, directly under the
                      verdicts on it: a challenge is what a reader does when
                      they think the reviewers got it wrong. */}
                  <InitiativeChallengePanel
                    initiative={ini}
                    onChanged={() => { void fetchInitiatives(tab, projectFilter, sort); }}
                  />

                  {/* A live offer: who the work is reserved for and until
                      when. Declining needs no message, the offer just lapses. */}
                  {reservedFor && (
                    <div
                      className="mt-3 rounded-lg border px-3 py-2 text-xs leading-relaxed text-zinc-300"
                      style={{ borderColor: "color-mix(in srgb, var(--amber) 35%, transparent)" }}
                    >
                      <span style={{ color: "var(--amber)" }}>
                        Reserved for{" "}
                        {offeredToMe ? "you" : <CopyableAddress address={reservedFor} resolveName />}{" "}
                        until {formatTime(ini.offer_expires_at || "")}.
                      </span>{" "}
                      {offeredToMe
                        ? "This work was offered to you. Take it before then, or let the offer lapse if you don't want it."
                        : "Only they can take it until then. If they don't, it opens to everyone again."}
                    </div>
                  )}

                  {/* Actions */}
                  {(ini.status === InitiativeStatus.OPEN ||
                    (ini.status === InitiativeStatus.ASSIGNED && isMine(ini.assignee)) ||
                    canReview) && (
                  <div className="mt-3 flex flex-wrap gap-2 border-t border-zinc-800 pt-3">
                    {ini.status === InitiativeStatus.OPEN && (
                      <button
                        type="button"
                        onClick={() => handleAssign(ini.id)}
                        disabled={
                          actionLoading === `assign-${ini.id}` ||
                          !canCreate ||
                          (!!reservedFor && !offeredToMe)
                        }
                        title={
                          isMember === false
                            ? "Only existing members can take initiatives"
                            : reservedFor && !offeredToMe
                            ? `Reserved for another member until ${formatTime(ini.offer_expires_at || "")}. Only they can take it while the offer is live.`
                            : undefined
                        }
                        className="sd-btn sd-btn-primary"
                      >
                        {actionLoading === `assign-${ini.id}`
                          ? "Taking..."
                          : offeredToMe
                          ? "Take this work"
                          : "Assign to me"}
                      </button>
                    )}
                    {ini.status === InitiativeStatus.OPEN && canOffer(ini) && assignPickerFor !== ini.id && (
                      <button
                        type="button"
                        onClick={() => {
                          setAssignPickerFor(ini.id);
                          setAssignTarget("");
                          setActionError(null);
                        }}
                        title={
                          managesProject(ini.project_id)
                            ? "You run this project"
                            : opsCommitteeName
                        }
                        className="sd-btn sd-btn-secondary"
                      >
                        {reservedFor ? "Offer to another member..." : "Offer to member..."}
                      </button>
                    )}
                    {ini.status === InitiativeStatus.ASSIGNED &&
                      isMine(ini.assignee) &&
                      submitWorkFor !== ini.id && (
                      <button
                        type="button"
                        onClick={() => {
                          setSubmitWorkFor(ini.id);
                          setDeliverableUri("");
                          setSubmitComments("");
                          setActionError(null);
                        }}
                        className="sd-btn sd-btn-primary"
                      >
                        Submit work
                      </button>
                    )}
                    {/* Release hands the work back rather than ending it: the
                        initiative returns to OPEN with its conviction and
                        stakes intact. Shown to the assignee while the work is
                        still theirs to step down from. Once submitted, only the
                        committee can pull it, so the assignee's button stops at
                        ASSIGNED and the committee's covers the rest. */}
                    {isMine(ini.assignee) && ini.status === InitiativeStatus.ASSIGNED && (
                      <button
                        type="button"
                        onClick={() => handleRelease(ini.id)}
                        disabled={actionLoading === `release-${ini.id}`}
                        title="Returns the initiative to open. Its stakes and conviction stay."
                        className="rounded-lg border border-amber-700 px-3 py-1.5 text-xs font-medium text-amber-400 transition-colors hover:bg-amber-900/20 disabled:opacity-50"
                      >
                        {actionLoading === `release-${ini.id}` ? "Releasing..." : "Release assignment"}
                      </button>
                    )}
                    {isOpsCommitteeMember &&
                      ini.assignee &&
                      !isMine(ini.assignee) &&
                      RELEASABLE_STATUSES.has(ini.status) && (
                      <button
                        type="button"
                        onClick={() => handleRelease(ini.id)}
                        disabled={actionLoading === `release-${ini.id}`}
                        title={`${opsCommitteeName}: free stalled work without retiring it`}
                        className="rounded-lg border border-amber-700 px-3 py-1.5 text-xs font-medium text-amber-400 transition-colors hover:bg-amber-900/20 disabled:opacity-50"
                      >
                        {actionLoading === `release-${ini.id}` ? "Releasing..." : "Release assignment"}
                      </button>
                    )}
                    {/* Close retires the item and returns its budget to the
                        project. Project creator, admins and ops committee only. Since
                        chain commit 50c6fb6 it no longer waits for the
                        initiative to be unassigned, so the project side can
                        stop funding work already in flight. A challenge blocks
                        it until that resolves. */}
                    {CLOSABLE_STATUSES.has(ini.status) && canOffer(ini) && (
                      <button
                        type="button"
                        onClick={() => handleClose(ini.id)}
                        disabled={actionLoading === `close-${ini.id}`}
                        title={
                          managesProject(ini.project_id)
                            ? "You run this project. The budget returns to it, net of review fees."
                            : opsCommitteeName
                        }
                        className="rounded-lg border border-red-700 px-3 py-1.5 text-xs font-medium text-red-400 transition-colors hover:bg-red-900/20 disabled:opacity-50"
                      >
                        {actionLoading === `close-${ini.id}` ? "Closing..." : "Close initiative"}
                      </button>
                    )}
                    {/* Staking is initiated from the row's Stake button, which
                        opens the panel directly under the row — no separate
                        action button here. */}
                  </div>
                  )}

                    {canReview && reviewFor !== ini.id && (
                      <button
                        type="button"
                        onClick={() => {
                          setReviewFor(ini.id);
                          setReviewComments("");
                          setActionError(null);
                        }}
                        className="sd-btn sd-btn-secondary"
                      >
                        {isOpsCommitteeMember ? "Endorse or end..." : "Endorse work"}
                      </button>
                    )}

                    {reviewFor === ini.id && (
                    <div className="mt-3 w-full rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
                      <label className="mb-1.5 block text-xs text-zinc-400">Review comments</label>
                      <textarea
                        placeholder="What you checked, and what you found (optional)"
                        value={reviewComments}
                        onChange={(e) => setReviewComments(e.target.value)}
                        rows={2}
                        className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
                      />

                      {/* Be explicit about what each button does. The two are
                          not symmetric, and neither is the quality judgement:
                          that belongs to the bonded reviewers below. */}
                      <div className="mt-2 space-y-1 text-xs leading-relaxed text-zinc-500">
                        <p>
                          Approving records your endorsement on the initiative. It does not
                          change whether the work completes. Conviction and the reviewer
                          verdicts decide that.
                        </p>
                        {/* Ending the initiative is committee-only. The
                            stake-weighted staker veto was retired: it was held by
                            the people paid on completion, and withdrawing stake is
                            the exit that actually works. */}
                        {isOpsCommitteeMember ? (
                          <p className="text-red-400">
                            You are on the Operations Committee, so ending this initiative
                            closes it immediately and returns its budget to the project, net
                            of review fees already earned. The assignee keeps their
                            self-assign bond.
                          </p>
                        ) : (
                          <p>
                            Only the Operations Committee can end submitted work. If you no
                            longer back this initiative, withdraw your stake instead:
                            conviction is recomputed from live stakes, so it drops back below
                            the completion bar within about one refresh.
                          </p>
                        )}
                      </div>

                      <div className="mt-2.5 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleReview(ini.id, true)}
                          disabled={actionLoading === `approve-${ini.id}` || youApproved}
                          title={youApproved ? "You have already approved this initiative" : undefined}
                          className="sd-btn sd-btn-primary"
                        >
                          {actionLoading === `approve-${ini.id}`
                            ? "Approving..."
                            : youApproved
                              ? "Approved"
                              : "Approve"}
                        </button>
                        {isOpsCommitteeMember && (
                          <button
                            type="button"
                            onClick={() => handleReview(ini.id, false)}
                            disabled={actionLoading === `disapprove-${ini.id}`}
                            className="rounded-lg border border-red-700 px-3 py-1.5 text-xs font-medium text-red-400 transition-colors hover:bg-red-900/20 disabled:opacity-50"
                          >
                            {actionLoading === `disapprove-${ini.id}`
                              ? "Ending..."
                              : "End initiative"}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setReviewFor(null);
                            setReviewComments("");
                          }}
                          className="sd-btn sd-btn-secondary"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {submitWorkFor === ini.id && (
                    /* w-full so this wraps onto its own line inside the flex
                       actions row rather than shrinking to its content width. */
                    <div className="mt-3 w-full rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
                      <label className="mb-1.5 block text-xs text-zinc-400">Deliverable link</label>
                      <input
                        type="text"
                        placeholder="https://github.com/... or ipfs://..."
                        value={deliverableUri}
                        onChange={(e) => setDeliverableUri(e.target.value)}
                        className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
                      />
                      <textarea
                        placeholder="Comments (optional)"
                        value={submitComments}
                        onChange={(e) => setSubmitComments(e.target.value)}
                        rows={2}
                        className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
                      />
                      {/* Submitting itself has no conviction requirement. Say so,
                          then state whichever gate is still outstanding, so a
                          member doesn't hold work back waiting for a bar that
                          only matters once the initiative is in review. */}
                      {/* State where the initiative actually stands, not just
                          the bar it has to clear. The previous copy named only
                          the threshold, which reads as "none of this has been
                          gathered" on an initiative that already has stakes on
                          it. Both figures are the live ones while this card is
                          open. */}
                      <p className="mt-2 text-xs leading-relaxed text-zinc-500">
                        {curConv >= reqConv && extConv >= extReqConv
                          ? "Conviction has already cleared both gates. Once submitted, this enters the review and challenge window, then completes and pays out."
                          : `Submitting doesn't require conviction. ${
                              curConv >= reqConv
                                ? `This one is over the ${Math.round(reqConv).toLocaleString()} total bar`
                                : `It waits in review until conviction reaches ${Math.round(reqConv).toLocaleString()}, currently ${Math.round(curConv).toLocaleString()}`
                            }${
                              extConv >= extReqConv
                                ? "."
                                : `, and until ${Math.round(extReqConv).toLocaleString()} of it comes from members unaffiliated with the work, currently ${Math.round(extConv).toLocaleString()}.${
                                    selfAssigned
                                      ? ` Because you took on your own initiative, that unaffiliated share is ${Math.round(convictionParams.selfAssignedExternalRatio * 100)}% of the threshold rather than ${Math.round(convictionParams.externalRatio * 100)}%, and your own stake does not count toward it.`
                                      : ""
                                  }`
                            }`}
                      </p>
                      <ContentLicenseNotice what="Your work submission" />
                      <div className="mt-2.5 flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleSubmitWork(ini.id)}
                          disabled={!deliverableUri.trim() || actionLoading === `submit-${ini.id}`}
                          className="sd-btn sd-btn-primary"
                        >
                          {actionLoading === `submit-${ini.id}` ? "Submitting..." : "Submit work"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSubmitWorkFor(null);
                            setDeliverableUri("");
                            setSubmitComments("");
                          }}
                          className="sd-btn sd-btn-secondary"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {assignPickerFor === ini.id && (() => {
                    // Labels are built here rather than at fetch time because
                    // eligibility is per initiative: the tier sets the floor and
                    // the tags decide which of a member's scores count.
                    const minRep = tierConfigs[ini.tier]?.minRep ?? 0;
                    const candidates = members.filter((m) => m.address !== address);
                    const options = candidates.map((m) => {
                      const name = memberNames[m.address];
                      const short = truncateAddress(m.address);
                      const rep = avgReputationFor(m, ini.tags || []);
                      const qualifies = rep >= minRep;
                      // The name goes first so typing a name finds the member;
                      // the address stays in the label so it is searchable too,
                      // and so two members sharing a name are still telling apart.
                      return {
                        value: m.address,
                        label: `${name ? `${name} · ${short}` : short} · ${fmtRep(rep)} rep${
                          qualifies ? "" : ` (needs ${fmtRep(minRep)})`
                        }`,
                      };
                    });
                    const eligible = candidates.filter(
                      (m) => avgReputationFor(m, ini.tags || []) >= minRep,
                    ).length;
                    return (
                    <div className="mt-3 rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
                      <label className="mb-1.5 block text-xs text-zinc-400">Offer to member</label>
                      {loadingMembers ? (
                        <div className="flex items-center gap-2 py-1 text-xs text-zinc-500">
                          <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-zinc-600 border-t-indigo-400" />
                          Loading members...
                        </div>
                      ) : (
                        <SearchableSelect
                          options={options}
                          value={assignTarget}
                          onChange={setAssignTarget}
                          placeholder="Search members..."
                          emptyMessage="No matching members"
                        />
                      )}
                      {/* State the outcome up front. The chain checks the
                          member at offer time and again when they take the
                          work, and "insufficient reputation for tier" arrives
                          as a raw dec-string error after signing. */}
                      <p className="mt-2 text-xs text-zinc-500">
                        {!loadingMembers && candidates.length > 0 && eligible === 0 ? (
                          <span className="text-amber-400">
                            No other member has the {fmtRep(minRep)}{" "}
                            reputation this initiative&apos;s{" "}
                            {INITIATIVE_TIER_LABELS[ini.tier] || ini.tier} tier requires
                            {(ini.tags || []).length > 0 ? ` on ${ini.tags.join(", ")}` : ""}.
                            Offering it to any of them will be rejected.
                          </span>
                        ) : (
                          <>
                            The member needs enough reputation for this initiative&apos;s{" "}
                            {INITIATIVE_TIER_LABELS[ini.tier] || ini.tier} tier and room under the
                            active-initiative cap, or the chain will reject the offer.
                          </>
                        )}
                      </p>
                      <p className="mt-1 text-xs text-zinc-500">
                        This does not assign the work. It reserves the initiative for them for 7
                        days, and they take it themselves.
                        {reservedFor ? " Sending a new offer replaces the current one." : ""}
                      </p>
                      <div className="mt-2.5 flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleAssign(ini.id, assignTarget)}
                          disabled={!assignTarget || actionLoading === `offer-${ini.id}`}
                          className="sd-btn sd-btn-primary"
                        >
                          {actionLoading === `offer-${ini.id}` ? "Sending offer..." : "Send offer"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAssignPickerFor(null);
                            setAssignTarget("");
                          }}
                          className="sd-btn sd-btn-secondary"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                    );
                  })()}
                </div>
              )}
            </div>
            );
          })}
          {nextKey && (
            <button
              onClick={loadMore}
              disabled={loadingMore}
              className="mt-3 w-full rounded-lg border border-zinc-800 py-2 text-xs text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200 disabled:opacity-50"
            >
              {loadingMore ? "Loading..." : "Load more"}
            </button>
          )}
        </div>
      )}
      </div>

      {/* Right rail: initiatives closest to their required conviction. */}
      <aside className="hidden w-72 shrink-0 xl:block">
        <div className="sticky top-24 space-y-4">
          <TrendingRailCard
            items={trendingInitiatives}
            emptyText="No conviction climbing yet."
            onSelect={handleTrendingSelect}
          />
        </div>
      </aside>
    </div>
  );
}
