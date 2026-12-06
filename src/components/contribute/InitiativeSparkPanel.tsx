"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useWallet } from "@/contexts/WalletContext";
import { useChainConfig } from "@/contexts/ChainConfigContext";
import { getRepParams, initiativeSponsorship } from "@/lib/api";
import { RepMsgTypeUrls, RepNonDelegableMsgTypeUrls } from "@/lib/tx";
import { formatSpark, parseSparkToUspark } from "@/lib/utils";
import { describeTxError, isMissingEndpoint } from "@/lib/errors";
import BlockEta from "@/components/BlockEta";
import type { Initiative, InitiativeSponsorshipResponse, RepProject } from "@/types/rep";
import { InitiativeStatus } from "@/types/rep";
import { useMyAliases } from "@/hooks/useMyAliases";
import { useIsActiveMember } from "@/hooks/useIsActiveMember";
import { deferEffect } from "@/lib/deferEffect";

interface Props {
  initiative: Initiative;
  /** The parent project: its SPARK escrow backs spark_reward, and its creator
   * may reserve more of it. Undefined while projects are still loading. */
  project?: RepProject;
  /** Operations Committee members may reserve project SPARK too. */
  isOpsCommitteeMember: boolean;
  /** Re-reads the initiative list after a change. */
  onChanged: () => void;
}

interface SparkParams {
  minSponsorship: bigint;
  maxContributions: number;
  /** The tier's max_spark: treasury SPARK (reserved plus group-sponsored) cap. */
  tierMaxSpark: bigint;
}

const ZERO = BigInt(0);

function toBig(v: unknown): bigint {
  if (typeof v === "string" && /^\d+$/.test(v)) return BigInt(v);
  if (typeof v === "number" && Number.isInteger(v) && v >= 0) return BigInt(v);
  return ZERO;
}

const TIER_PARAM_KEY: Record<string, string> = {
  INITIATIVE_TIER_APPRENTICE: "apprentice_tier",
  INITIATIVE_TIER_STANDARD: "standard_tier",
  INITIATIVE_TIER_EXPERT: "expert_tier",
  INITIATIVE_TIER_EPIC: "epic_tier",
};

function parseParams(p: Record<string, unknown>, tier: string): SparkParams {
  const tierCfg = p[TIER_PARAM_KEY[tier] ?? ""] as Record<string, unknown> | undefined;
  return {
    minSponsorship: toBig(p.min_initiative_sponsorship),
    maxContributions: Number(p.max_initiative_bounty_contributions ?? 0),
    tierMaxSpark: toBig(tierCfg?.max_spark),
  };
}

function errorMessage(err: unknown, fallback: string): string {
  const raw = describeTxError(err);
  return raw.trim() ? raw : fallback;
}

function minBig(...xs: bigint[]): bigint {
  return xs.reduce((a, b) => (b < a ? b : a));
}

const LIVE = new Set<string>([InitiativeStatus.OPEN, InitiativeStatus.ASSIGNED]);

/**
 * SPARK pay on an initiative (chain v1.1.2). Two sources, both escrowed before
 * the work is done and paid to the assignee in full, untaxed, at the point the
 * DREAM reward is paid:
 *
 *  - spark_reward, reserved from what the approving council escrowed for a
 *    budget-backed project. The project creator or an Operations Committee
 *    member adds to it with MsgReserveInitiativeSpark, which the chain refuses
 *    through a session key.
 *  - a sponsorship, SPARK an unaffiliated member (or a group, by proposal)
 *    escrows against the initiative. Refunded on close or rejection, and
 *    reclaimable while the initiative is still unassigned.
 *
 * SPARK is never minted. Renders nothing on a node without the sponsorship
 * query, and nothing on an initiative with no SPARK that can no longer take any.
 */
export default function InitiativeSparkPanel({ initiative, project, isOpsCommitteeMember, onChanged }: Props) {
  const { config } = useChainConfig();
  const spark = config.displayDenom;
  const { address, signAndBroadcast } = useWallet();
  const { isMine } = useMyAliases();

  const [sponsorship, setSponsorship] = useState<InitiativeSponsorshipResponse | null>(null);
  const [params, setParams] = useState<SparkParams | null>(null);
  const [supported, setSupported] = useState(true);
  const [loading, setLoading] = useState(true);
  const [amount, setAmount] = useState("");
  const [reserveAmount, setReserveAmount] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const id = initiative.id;
  const tier = initiative.tier;

  const load = useCallback(async () => {
    setLoading(true);
    const [sRes, pRes] = await Promise.allSettled([initiativeSponsorship(id), getRepParams()]);
    if (sRes.status === "fulfilled") {
      setSponsorship(sRes.value);
    } else {
      setSponsorship(null);
      if (isMissingEndpoint(sRes.reason)) setSupported(false);
    }
    setParams(
      pRes.status === "fulfilled"
        ? parseParams((pRes.value.params as Record<string, unknown>) || {}, tier)
        : null,
    );
    setLoading(false);
  }, [id, tier]);

  useEffect(() => deferEffect(() => {
    load();
  }), [load]);

  const refresh = async () => {
    await load();
    onChanged();
  };

  const reserved = toBig(initiative.spark_reward);
  const sponsored = toBig(sponsorship?.sponsorship?.amount);
  const treasurySponsored = toBig(sponsorship?.sponsorship?.treasury_amount);
  const total = reserved + sponsored;
  const contributions = sponsorship?.sponsorship?.contributions ?? [];
  const individualCount = contributions.filter((c) => !c.group).length;
  const mine = (sponsorship?.reclaim_status ?? []).filter((c) => isMine(c.sponsor));
  const myTotal = mine.reduce((sum, c) => sum + toBig(c.amount), ZERO);
  const myReclaimable = mine.filter((c) => c.reclaimable).reduce((sum, c) => sum + toBig(c.amount), ZERO);
  const nextMaturity = mine
    .filter((c) => !c.reclaimable)
    .map((c) => c.reclaimable_at_height)
    .sort((a, b) => Number(a) - Number(b))[0];

  const isOpen = initiative.status === InitiativeStatus.OPEN;
  const live = LIVE.has(initiative.status);

  // Sponsorship: members only from this panel (a group sponsors through an
  // executed proposal). The chain bars everyone affiliated with the work.
  const sponsorshipDisabled = params !== null && params.minSponsorship === ZERO;
  const affiliated =
    !!address &&
    [initiative.assignee, initiative.creator, project?.creator, ...(project?.admins || [])].some((a) => isMine(a));
  const alreadySponsoring = mine.length > 0;
  const slotsFull =
    params !== null &&
    params.maxContributions > 0 &&
    individualCount >= params.maxContributions &&
    !alreadySponsoring;

  // Reserving project SPARK: project creator, an admin or Operations Committee, on a
  // budget-backed project that holds escrowed SPARK. Three chain bounds
  // (spark_pay.go ReserveInitiativeSpark): the project's unreserved SPARK, the
  // initiative's DREAM share of the project, and the tier's max_spark.
  const approvedSpark = toBig(project?.approved_spark);
  // The creator and admins reserve only while they are active members; the
  // Operations Committee path does not depend on it.
  const inactiveMember = useIsActiveMember(address) === false;
  const canReserveRole =
    !!address &&
    !!project &&
    ((!inactiveMember && (isMine(project.creator) || (project.admins || []).some((a) => isMine(a)))) || isOpsCommitteeMember);
  let reserveRoom: bigint | null = null;
  if (project && approvedSpark > ZERO && params) {
    const unreserved = approvedSpark - toBig(project.spent_spark) - toBig(project.allocated_spark);
    const approvedBudget = toBig(project.approved_budget);
    const budget = toBig(initiative.budget);
    // spark_reward * approved_budget <= budget * approved_spark
    const shareCeiling = approvedBudget > ZERO ? (budget * approvedSpark) / approvedBudget : ZERO;
    const shareRoom = shareCeiling > reserved ? shareCeiling - reserved : ZERO;
    const tierUsed = reserved + treasurySponsored;
    const tierRoom = params.tierMaxSpark > tierUsed ? params.tierMaxSpark - tierUsed : ZERO;
    reserveRoom = minBig(unreserved > ZERO ? unreserved : ZERO, shareRoom, tierRoom);
  }
  const showReserve = canReserveRole && live && reserveRoom !== null;

  const handleSponsor = async () => {
    if (!address) return;
    const micro = parseSparkToUspark(amount.trim());
    if (!micro || micro === "0") {
      setActionError(`Enter a ${spark} amount above zero`);
      return;
    }
    if (params && BigInt(micro) < params.minSponsorship) {
      setActionError(`The smallest sponsorship is ${formatSpark(params.minSponsorship)} ${spark}`);
      return;
    }
    try {
      setBusy("sponsor");
      setActionError(null);
      await signAndBroadcast([
        {
          typeUrl: RepMsgTypeUrls.SponsorInitiative,
          value: { sponsor: address, initiativeId: BigInt(id), amount: micro },
        },
      ]);
      setAmount("");
      await refresh();
    } catch (err) {
      console.error("Sponsor initiative failed:", err);
      setActionError(errorMessage(err, "Failed to sponsor the initiative"));
    } finally {
      setBusy(null);
    }
  };

  const handleReclaim = async () => {
    if (!address) return;
    try {
      setBusy("reclaim");
      setActionError(null);
      await signAndBroadcast([
        {
          typeUrl: RepMsgTypeUrls.ReclaimSponsorship,
          value: { sponsor: address, initiativeId: BigInt(id) },
        },
      ]);
      await refresh();
    } catch (err) {
      console.error("Reclaim sponsorship failed:", err);
      setActionError(errorMessage(err, "Failed to reclaim the sponsorship"));
    } finally {
      setBusy(null);
    }
  };

  const handleReserve = async () => {
    if (!address) return;
    const micro = parseSparkToUspark(reserveAmount.trim());
    if (!micro || micro === "0") {
      setActionError(`Enter a ${spark} amount above zero`);
      return;
    }
    if (reserveRoom !== null && BigInt(micro) > reserveRoom) {
      setActionError(`Only ${formatSpark(reserveRoom)} ${spark} more can be reserved for this initiative`);
      return;
    }
    try {
      setBusy("reserve");
      setActionError(null);
      await signAndBroadcast([
        {
          typeUrl: RepNonDelegableMsgTypeUrls.ReserveInitiativeSpark,
          value: { creator: address, initiativeId: BigInt(id), amount: micro },
        },
      ]);
      setReserveAmount("");
      await refresh();
    } catch (err) {
      console.error("Reserve initiative SPARK failed:", err);
      setActionError(errorMessage(err, "Failed to reserve project SPARK"));
    } finally {
      setBusy(null);
    }
  };

  if (!supported && reserved === ZERO) return null;
  if (loading && !sponsorship && reserved === ZERO) return null;
  // Nothing carried and nothing more can be added: say nothing.
  if (total === ZERO && (!live || (sponsorshipDisabled && !showReserve))) return null;

  const canSponsor = !!address && live && supported && !sponsorshipDisabled && !affiliated && !slotsFull;

  return (
    <div className="mt-3 rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-400">{spark} pay</h4>
        <span className="text-xs text-zinc-200">
          {formatSpark(total)} {spark}
        </span>
        {reserved > ZERO && (
          <span className="text-xs text-zinc-500">
            {formatSpark(reserved)} from the project
          </span>
        )}
        {sponsored > ZERO && (
          <span className="text-xs text-zinc-500">
            {formatSpark(sponsored)} from {contributions.length}{" "}
            {contributions.length === 1 ? "sponsor" : "sponsors"}
          </span>
        )}
      </div>
      <p className="mt-1 text-xs leading-relaxed text-zinc-500">
        Paid to the assignee in full, with no transfer tax, if the initiative completes. If it
        closes or is rejected, reserved {spark} goes back to the project and every sponsor is
        refunded. {spark} carried here also raises the conviction the work needs.
      </p>

      {mine.length > 0 && (
        <p className="mt-2 text-xs text-zinc-400">
          You are sponsoring{" "}
          <span className="text-zinc-200">
            {formatSpark(myTotal)} {spark}
          </span>
          .
        </p>
      )}

      {address && live && supported && !sponsorshipDisabled && (
        <div className="mt-2">
          {affiliated ? (
            <p className="text-xs text-zinc-500">
              The assignee, the initiative creator, and the project&apos;s creator and admins can&apos;t
              sponsor this initiative.
            </p>
          ) : slotsFull ? (
            <p className="text-xs text-zinc-500">This initiative has reached its limit of sponsors.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder={spark}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-28 rounded-lg border border-zinc-700 bg-zinc-800/50 px-2 py-1 text-xs text-zinc-200 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleSponsor}
                  disabled={!canSponsor || busy === "sponsor" || !amount.trim()}
                  className="sd-btn sd-btn-secondary"
                >
                  {busy === "sponsor" ? "Sponsoring..." : alreadySponsoring ? "Add" : "Sponsor"}
                </button>
              </div>
              <p className="mt-1 text-xs text-zinc-500">
                Your own {spark}, held in escrow.
                {params && params.minSponsorship > ZERO && (
                  <> Minimum {formatSpark(params.minSponsorship)} {spark}.</>
                )}
                {" "}A council or committee you sit on can{" "}
                <Link
                  href={`/governance?view=community-proposals&action=sponsor-initiative&initiative_id=${id}`}
                  className="text-indigo-400 underline hover:text-indigo-300"
                >
                  propose sponsoring it
                </Link>{" "}
                from its treasury.
              </p>
            </>
          )}
        </div>
      )}

      {mine.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleReclaim}
            disabled={busy === "reclaim" || myReclaimable === ZERO}
            className="sd-btn sd-btn-secondary"
          >
            {busy === "reclaim"
              ? "Reclaiming..."
              : `Reclaim ${formatSpark(myReclaimable > ZERO ? myReclaimable : myTotal)} ${spark}`}
          </button>
          {myReclaimable === ZERO && (
            <span className="text-xs text-zinc-500">
              {!isOpen ? (
                "Reclaim reopens only if the initiative returns to open."
              ) : nextMaturity ? (
                <>
                  Reclaimable from block {nextMaturity} (
                  <BlockEta height={nextMaturity} fallback="timing unknown" />
                  ).
                </>
              ) : null}
            </span>
          )}
        </div>
      )}

      {showReserve && (
        <div className="mt-3 border-t border-zinc-800 pt-2">
          <p className="text-xs text-zinc-400">Reserve project {spark}</p>
          {reserveRoom === ZERO ? (
            <p className="mt-1 text-xs text-zinc-500">
              Nothing more can be reserved: the project&apos;s unreserved {spark}, this
              initiative&apos;s share of the project budget or the tier cap is used up.
            </p>
          ) : (
            <>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder={spark}
                  value={reserveAmount}
                  onChange={(e) => setReserveAmount(e.target.value)}
                  className="w-28 rounded-lg border border-zinc-700 bg-zinc-800/50 px-2 py-1 text-xs text-zinc-200 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleReserve}
                  disabled={busy === "reserve" || !reserveAmount.trim()}
                  className="sd-btn sd-btn-secondary"
                >
                  {busy === "reserve" ? "Reserving..." : "Reserve"}
                </button>
              </div>
              <p className="mt-1 text-xs text-zinc-500">
                Up to {formatSpark(reserveRoom ?? ZERO)} {spark} more. Signed with your main key:
                the chain refuses this through a session key.
              </p>
            </>
          )}
        </div>
      )}

      {actionError && <p className="mt-2 text-xs text-red-400">{actionError}</p>}
    </div>
  );
}
