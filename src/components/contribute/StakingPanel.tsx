"use client";

import { useEffect, useState, useCallback } from "react";
import { useWallet } from "@/contexts/WalletContext";
import {
  stakesByStaker,
  pendingStakeRewards,
  listRepInitiatives,
  listRepProjects,
  listRepMembers,
  listPosts,
  listPublicCollections,
  collectTags,
} from "@/lib/api";
import { RepMsgTypeUrls } from "@/lib/tx";
import { truncateAddress } from "@/lib/utils";
import { lookupDisplayName } from "@/hooks/useAuthorNames";
import { useIsRepMember } from "@/hooks/useIsRepMember";
import type { RepStake } from "@/types/rep";
import { STAKE_TARGET_LABELS, StakeTargetType } from "@/types/rep";
import { stakeTargetTypeFromJSON } from "@sparkdreamnft/sparkdreamjs/sparkdream/rep/v1/stake";
import SearchableSelect from "@/components/contribute/SearchableSelect";
import CopyableAddress from "@/components/CopyableAddress";
import ErrorState from "@/components/ErrorState";
import { isMissingEndpoint, txErrorMessage } from "@/lib/errors";
import { formatMicroDream, microToInput, toMicro } from "@/lib/stakeAmount";
import { useStakeableDream } from "@/hooks/useStakeableDream";
import FundFromStake, { resolveFunding } from "@/components/FundFromStake";
import { FUNDING_TARGET_TYPES, isMature, nowSeconds, partialUnstakeMsg, spellDuration } from "@/lib/stakeFunding";
import { useSessionPermits } from "@/hooks/useSessionPermits";
import { REWARD_BEARING_TYPES, stakeEarnings } from "@/lib/stakeEarnings";
import { useDreamDenom } from "@/hooks/useDreamDenom";

interface TargetOption {
  value: string;
  label: string;
}

const formatDream = formatMicroDream;

// What the New stake form offers. Author bonds are left out: the chain only
// attaches them at posting time and refuses them through MsgStake
// (ErrAuthorBondViaMsg). Spark (FORUM_CONTENT) is left out too: a spark is
// backed from the spark itself (Stake, in its thread), where the reader sees
// what they are staking on; this form has no spark picker.
const FORM_TARGET_TYPES = [
  StakeTargetType.INITIATIVE,
  StakeTargetType.PROJECT,
  StakeTargetType.MEMBER,
  StakeTargetType.TAG,
  StakeTargetType.BLOG_CONTENT,
  StakeTargetType.COLLECTION_CONTENT,
];

// Target types that populate target_id (numeric) via dropdown
const ID_DROPDOWN_TYPES = new Set<string>([
  StakeTargetType.INITIATIVE,
  StakeTargetType.PROJECT,
  StakeTargetType.BLOG_CONTENT,
  StakeTargetType.COLLECTION_CONTENT,
]);

// Target types that populate target_identifier (string) via dropdown
const IDENTIFIER_DROPDOWN_TYPES = new Set<string>([
  StakeTargetType.MEMBER,
  StakeTargetType.TAG,
]);

export default function StakingPanel() {
  const dream = useDreamDenom();
  const { address, signAndBroadcast } = useWallet();
  const isMember = useIsRepMember(address);
  const canStake = isMember === true;
  const [stakes, setStakes] = useState<RepStake[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nextKey, setNextKey] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // New stake form
  const [formTargetType, setFormTargetType] = useState<string>(StakeTargetType.INITIATIVE);
  const [formTargetId, setFormTargetId] = useState("");
  const [formTargetIdentifier, setFormTargetIdentifier] = useState("");
  const [formAmount, setFormAmount] = useState("");
  const [stakeError, setStakeError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<{ id: string; message: string } | null>(null);
  // Micro-DREAM that can be staked now (null until loaded); see useStakeableDream.
  const { stakeable, refresh: refreshStakeable } = useStakeableDream(address);
  const available = stakeable?.available ?? null;
  // Set by the Max button, cleared by typing: stake whatever is available at
  // submit time instead of the figure that was on screen when it was pressed.
  const [stakeMax, setStakeMax] = useState(false);
  // Source stake for a shortfall (see FundFromStake); null = best candidate.
  const [fundId, setFundId] = useState<string | null>(null);
  // Partial unstake: the open row and its amount (DREAM, decimal string).
  const [unstakeOpen, setUnstakeOpen] = useState<string | null>(null);
  const [unstakeAmount, setUnstakeAmount] = useState("");
  const [nowSec] = useState(() => Math.floor(Date.now() / 1000));
  const permits = useSessionPermits();
  const minDuration = Number(stakeable?.params.min_stake_duration_seconds ?? 0) || 0;

  const fetchAvailable = useCallback(
    async (): Promise<bigint | null> => (await refreshStakeable())?.available ?? null,
    [refreshStakeable]
  );

  // Target options for dropdown
  const [targetOptions, setTargetOptions] = useState<TargetOption[]>([]);
  const [loadingTargets, setLoadingTargets] = useState(false);

  const fetchStakes = useCallback(async () => {
    if (!address) return;
    try {
      setLoading(true);
      setError(null);
      const res = await stakesByStaker(address, { limit: "50" });
      setStakes(res.stakes || []);
      setNextKey(res.pagination?.next_key || null);
    } catch (err) {
      if (isMissingEndpoint(err)) {
        setStakes([]);
      } else {
        setError(err);
      }
    } finally {
      setLoading(false);
    }
  }, [address]);

  const loadMoreStakes = useCallback(async () => {
    if (!address || !nextKey || loadingMore) return;
    try {
      setLoadingMore(true);
      const res = await stakesByStaker(address, { limit: "50", key: nextKey });
      setStakes((prev) => [...prev, ...(res.stakes || [])]);
      setNextKey(res.pagination?.next_key || null);
    } catch (err) {
      console.error("Load more failed:", err);
    } finally {
      setLoadingMore(false);
    }
  }, [address, nextKey, loadingMore]);

  // Deferred by a microtask: fetchStakes sets state as it starts, and an
  // effect body must not do that synchronously
  // (react-hooks/set-state-in-effect).
  useEffect(() => {
    let live = true;
    void Promise.resolve().then(() => {
      if (live) fetchStakes();
    });
    return () => {
      live = false;
    };
  }, [fetchStakes]);

  // Unclaimed rewards per stake (micro-DREAM), for the stakes that earn any.
  // Re-read whenever the list is, so a claim or compound shows at once.
  const [pendingRewards, setPendingRewards] = useState<Record<string, bigint>>({});
  useEffect(() => {
    let live = true;
    for (const s of stakes) {
      if (!REWARD_BEARING_TYPES.has(s.target_type)) continue;
      pendingStakeRewards(s.id)
        .then((r) => {
          if (live) setPendingRewards((prev) => ({ ...prev, [s.id]: BigInt(r.pending_rewards || "0") }));
        })
        .catch(() => {});
    }
    return () => {
      live = false;
    };
  }, [stakes]);

  // Auto-close the form once we learn the user isn't a member. Done at
  // render time as isMember changes, not in an effect.
  const [trackedIsMember, setTrackedIsMember] = useState(isMember);
  if (isMember !== trackedIsMember) {
    setTrackedIsMember(isMember);
    if (isMember === false) setShowForm(false);
  }

  // Fetch valid target options when target type changes or form opens
  useEffect(() => {
    if (!showForm) return;

    const targetType = formTargetType;
    let cancelled = false;

    async function loadOptions() {
      setLoadingTargets(true);
      setTargetOptions([]);
      setFormTargetId("");
      setFormTargetIdentifier("");

      try {
        let options: TargetOption[] = [];

        if (targetType === StakeTargetType.INITIATIVE) {
          const res = await listRepInitiatives({ limit: "100" });
          options = (res.initiative || []).map((i) => ({
            value: i.id,
            label: `#${i.id} · ${i.title}`,
          }));
        } else if (targetType === StakeTargetType.PROJECT) {
          const res = await listRepProjects({ limit: "100" });
          options = (res.project || []).map((p) => ({
            value: p.id,
            label: `#${p.id} · ${p.name}`,
          }));
        } else if (targetType === StakeTargetType.COLLECTION_CONTENT) {
          const res = await listPublicCollections({ limit: "100" });
          options = (res.collections || []).map((c) => ({
            value: c.id,
            label: `#${c.id} · ${c.name}`,
          }));
        } else if (targetType === StakeTargetType.BLOG_CONTENT) {
          const res = await listPosts({ limit: "100" });
          options = (res.post || []).map((p) => ({
            value: p.id,
            label: `#${p.id} · ${p.title}`,
          }));
        } else if (targetType === StakeTargetType.MEMBER) {
          const res = await listRepMembers({ limit: "100" });
          options = (res.member || []).map((m) => ({
            value: m.address,
            label: truncateAddress(m.address, 14, 6),
          }));
        } else if (targetType === StakeTargetType.TAG) {
          const tags = await collectTags();
          options = tags.map((t) => ({ value: t, label: t }));
        }

        if (!cancelled) {
          setTargetOptions(options);
          if (options.length > 0) {
            if (ID_DROPDOWN_TYPES.has(targetType)) {
              setFormTargetId(options[0].value);
            } else if (IDENTIFIER_DROPDOWN_TYPES.has(targetType)) {
              setFormTargetIdentifier(options[0].value);
            }
          }
          // Members list by address at first; each name is filled in as it
          // resolves, keeping the address beside it to tell namesakes apart.
          if (targetType === StakeTargetType.MEMBER) {
            for (const { value: addr, label } of options) {
              lookupDisplayName(addr).then((name) => {
                if (cancelled || !name) return;
                setTargetOptions((prev) =>
                  prev.map((o) => (o.value === addr ? { ...o, label: `${name} · ${label}` } : o))
                );
              });
            }
          }
        }
      } catch {
        if (!cancelled) setTargetOptions([]);
      } finally {
        if (!cancelled) setLoadingTargets(false);
      }
    }

    if (ID_DROPDOWN_TYPES.has(targetType) || IDENTIFIER_DROPDOWN_TYPES.has(targetType)) {
      loadOptions();
    } else {
      // In a microtask, not synchronously in the effect body.
      void Promise.resolve().then(() => {
        if (cancelled) return;
        setTargetOptions([]);
        setLoadingTargets(false);
      });
    }

    return () => { cancelled = true; };
  }, [formTargetType, showForm]);

  const handleStake = async () => {
    if (!address || !formAmount) return;
    try {
      setSubmitting(true);
      setStakeError(null);
      let micro = toMicro(formAmount);
      // Re-read the balance: the figure on screen may predate an epoch
      // boundary or a lock taken elsewhere.
      const fresh = await fetchAvailable();
      if (fresh !== null && stakeMax) {
        micro = fresh;
        setFormAmount(microToInput(fresh));
      }
      if (micro === null || micro <= BigInt(0)) return;
      const amount = micro.toString();
      // Whatever the free DREAM can't cover comes from the chosen stake, in
      // this same tx, sized against the balance just re-read.
      const free = fresh ?? available;
      const fundMsgs = [];
      if (free !== null && micro > free) {
        const { source } = resolveFunding({
          stakes: fundingStakes,
          shortfall: micro - free,
          minDurationSeconds: minDuration,
          nowSec: nowSeconds(),
          exclude: formDestination,
          selectedId: fundId,
        });
        if (!source) return; // the inline message under the field explains it
        fundMsgs.push(partialUnstakeMsg(address, source, micro - free));
      }
      await signAndBroadcast([...fundMsgs, {
        typeUrl: RepMsgTypeUrls.Stake,
        value: {
          staker: address,
          // StakeTargetType is a proto3 int32 enum; the form holds the
          // enum-string key for the <select>. Convert to int before
          // broadcast so the proto encoder doesn't NaN-coerce it to 0 and
          // amino sigverify doesn't fail on the string-vs-int mismatch.
          targetType: stakeTargetTypeFromJSON(formTargetType),
          // target_id is uint64. For identifier-based targets (MEMBER, TAG,
          // FORUM_*_BOND, COLLECTION_*_BOND) formTargetId stays empty and
          // target_id legitimately defaults to 0. The amino override checks
          // `message.targetId !== BigInt(0)` and Number(0) !== 0n is always
          // true under JS strict equality, so the prior Number-typed default
          // signed `"target_id":"0"` while the chain omits the uint64 zero —
          // every identifier-target Stake hit "unauthorized" sigverify. Wrap
          // in BigInt so the zero-omit branch actually fires.
          targetId: formTargetId ? BigInt(formTargetId) : BigInt(0),
          targetIdentifier: formTargetIdentifier,
          amount,
        },
      }]);
      setShowForm(false);
      setFormTargetId("");
      setFormTargetIdentifier("");
      setFormAmount("");
      setStakeMax(false);
      setFundId(null);
      await Promise.all([fetchStakes(), fetchAvailable()]);
    } catch (err) {
      console.error("Stake failed:", err);
      setStakeError(txErrorMessage(err, "Failed to stake"));
    } finally {
      setSubmitting(false);
    }
  };

  const handleClaim = async (stakeId: string) => {
    if (!address) return;
    try {
      setActionLoading(`claim-${stakeId}`);
      setActionError(null);
      await signAndBroadcast([{
        typeUrl: RepMsgTypeUrls.ClaimStakingRewards,
        // stake_id is uint64; pass BigInt so the override's `!== BigInt(0)`
        // check works correctly under strict equality (Number-vs-BigInt is
        // always inequal, which signs "0" for any zero-valued numeric).
        value: { staker: address, stakeId: BigInt(stakeId) },
      }]);
      await Promise.all([fetchStakes(), fetchAvailable()]);
    } catch (err) {
      console.error("Claim failed:", err);
      setActionError({ id: stakeId, message: txErrorMessage(err, "Failed to claim") });
    } finally {
      setActionLoading(null);
    }
  };

  const handleCompound = async (stakeId: string) => {
    if (!address) return;
    try {
      setActionLoading(`compound-${stakeId}`);
      setActionError(null);
      await signAndBroadcast([{
        typeUrl: RepMsgTypeUrls.CompoundStakingRewards,
        value: { staker: address, stakeId: BigInt(stakeId) },
      }]);
      await Promise.all([fetchStakes(), fetchAvailable()]);
    } catch (err) {
      console.error("Compound failed:", err);
      setActionError({ id: stakeId, message: txErrorMessage(err, "Failed to compound") });
    } finally {
      setActionLoading(null);
    }
  };

  const handleUnstake = async (stakeId: string, amount: string) => {
    if (!address) return;
    try {
      setActionLoading(`unstake-${stakeId}`);
      setActionError(null);
      await signAndBroadcast([{
        typeUrl: RepMsgTypeUrls.Unstake,
        value: { staker: address, stakeId: BigInt(stakeId), amount },
      }]);
      setUnstakeOpen(null);
      await Promise.all([fetchStakes(), fetchAvailable()]);
    } catch (err) {
      console.error("Unstake failed:", err);
      setActionError({ id: stakeId, message: txErrorMessage(err, "Failed to unstake") });
    } finally {
      setActionLoading(null);
    }
  };

  const amountMicro = formAmount ? toMicro(formAmount) : null;
  const amountInvalid = formAmount !== "" && (amountMicro === null || amountMicro <= BigInt(0));
  const overAvailable = !stakeMax && available !== null && amountMicro !== null && amountMicro > available;
  const formDestination = {
    targetType: formTargetType,
    targetId: formTargetId,
    targetIdentifier: formTargetIdentifier,
  };
  const fundingStakes = permits(RepMsgTypeUrls.Unstake)
    ? stakes.filter((st) => FUNDING_TARGET_TYPES.has(st.target_type))
    : null;
  const formShortfall =
    overAvailable && amountMicro !== null && available !== null ? amountMicro - available : BigInt(0);
  const formFunded =
    overAvailable &&
    resolveFunding({
      stakes: fundingStakes,
      shortfall: formShortfall,
      minDurationSeconds: minDuration,
      nowSec,
      exclude: formDestination,
      selectedId: fundId,
    }).source !== null;

  const showIdDropdown = ID_DROPDOWN_TYPES.has(formTargetType);
  const showIdentifierDropdown = IDENTIFIER_DROPDOWN_TYPES.has(formTargetType);

  if (loading) {
    return (
      <div className="space-y-3">
        <div className="h-20 animate-pulse rounded-xl sd-hull-tile" />
        <div className="h-20 animate-pulse rounded-xl sd-hull-tile" />
      </div>
    );
  }

  if (error) {
    return (
      <ErrorState error={error} onRetry={fetchStakes} />
    );
  }

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-white">Staking</h2>
        {canStake && !showForm && (
          <button
            type="button"
            onClick={() => {
              setShowForm(true);
              // The balance decays and other panels lock DREAM, so re-read it.
              fetchAvailable();
            }}
            className="sd-btn sd-btn-primary"
          >
            New stake
          </button>
        )}
      </div>

      {isMember === false && (
        <p className="mb-3 text-xs text-zinc-500">
          Only existing members can stake. Accept an invitation to join the system first.
        </p>
      )}

      {showForm && canStake && (
        <div className="mb-4 rounded-xl sd-hull-tile p-4">
          <h3 className="mb-3 text-sm font-semibold text-zinc-200">Stake {dream}</h3>
          <div className="space-y-3">
            <select
              value={formTargetType}
              onChange={(e) => setFormTargetType(e.target.value)}
              className="sd-select w-full"
            >
              {FORM_TARGET_TYPES.map((val) => (
                <option key={val} value={val}>{STAKE_TARGET_LABELS[val]}</option>
              ))}
            </select>
            <p className="text-xs text-zinc-500">
              {stakeEarnings(formTargetType, stakeable?.params, dream)}
            </p>

            {/* Searchable dropdown for ID-based targets */}
            {showIdDropdown && (
              loadingTargets ? (
                <div className="flex items-center gap-2 px-1 py-2 text-xs text-zinc-500">
                  <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-zinc-600 border-t-indigo-400" />
                  Loading {STAKE_TARGET_LABELS[formTargetType]?.toLowerCase()}s...
                </div>
              ) : targetOptions.length === 0 ? (
                <div className="rounded-lg border border-zinc-700 bg-zinc-800/30 px-3 py-2 text-sm text-zinc-500">
                  No {STAKE_TARGET_LABELS[formTargetType]?.toLowerCase()}s available
                </div>
              ) : (
                <SearchableSelect
                  options={targetOptions}
                  value={formTargetId}
                  onChange={setFormTargetId}
                  placeholder={`Search ${STAKE_TARGET_LABELS[formTargetType]?.toLowerCase()}s...`}
                  emptyMessage="No matches"
                />
              )
            )}

            {/* Searchable dropdown for identifier-based targets (member, tag) */}
            {showIdentifierDropdown && (
              loadingTargets ? (
                <div className="flex items-center gap-2 px-1 py-2 text-xs text-zinc-500">
                  <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-zinc-600 border-t-indigo-400" />
                  Loading {STAKE_TARGET_LABELS[formTargetType]?.toLowerCase()}s...
                </div>
              ) : targetOptions.length === 0 ? (
                <div className="rounded-lg border border-zinc-700 bg-zinc-800/30 px-3 py-2 text-sm text-zinc-500">
                  No {STAKE_TARGET_LABELS[formTargetType]?.toLowerCase()}s available
                </div>
              ) : (
                <SearchableSelect
                  options={targetOptions}
                  value={formTargetIdentifier}
                  onChange={setFormTargetIdentifier}
                  placeholder={`Search ${STAKE_TARGET_LABELS[formTargetType]?.toLowerCase()}s...`}
                  emptyMessage="No matches"
                />
              )
            )}

            <input
              type="text"
              inputMode="decimal"
              placeholder={`Amount (${dream})`}
              value={formAmount}
              onChange={(e) => {
                const v = e.target.value;
                if (v === "" || /^\d*\.?\d*$/.test(v)) {
                  setFormAmount(v);
                  setStakeMax(false);
                  setStakeError(null);
                }
              }}
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
            />
            {available !== null && (
              <div className="flex items-center justify-between gap-3 text-xs text-zinc-500">
                <span>
                  Available: {formatDream(available.toString())} {dream}
                </span>
                {available > BigInt(0) && (
                  <button
                    type="button"
                    onClick={() => {
                      setFormAmount(microToInput(available));
                      setStakeMax(true);
                      setStakeError(null);
                    }}
                    className="text-indigo-400 transition-colors hover:text-indigo-300"
                  >
                    Max
                  </button>
                )}
              </div>
            )}
            {amountInvalid && (
              <p className="text-xs text-red-400">Enter a valid amount greater than 0</p>
            )}
            {formFunded && available !== null && (
              <FundFromStake
                stakes={fundingStakes}
                shortfall={formShortfall}
                minDurationSeconds={minDuration}
                nowSec={nowSec}
                exclude={formDestination}
                selectedId={fundId}
                onSelect={setFundId}
                free={available}
                dream={dream}
              />
            )}
            {overAvailable && !formFunded && (
              <p className="text-xs text-red-400">
                That is more than your available {dream}
                {fundingStakes
                  ? ", and none of your member, tag or project stakes is large enough to cover the rest."
                  : "."}
              </p>
            )}
            {stakeError && (
              <div className="rounded-lg border border-red-800 bg-red-900/20 px-3 py-2 text-sm text-red-400">
                {stakeError}
              </div>
            )}
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleStake}
                disabled={submitting || !formAmount || amountInvalid || (overAvailable && !formFunded)}
                className="sd-btn sd-btn-primary"
              >
                {submitting ? "Staking..." : "Stake"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  setStakeError(null);
                }}
                className="sd-btn sd-btn-secondary"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {stakes.length === 0 ? (
        <div className="rounded-xl sd-hull-tile p-12 text-center">
          <p className="text-zinc-400">No active stakes</p>
          <p className="mt-1 text-xs text-zinc-500">
            Stake {dream} on initiatives, projects, members, or tags to earn rewards
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            To back a Swarm spark, use Stake on the spark itself.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {stakes.map((s) => (
            <div key={s.id} className="rounded-xl sd-hull-tile px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-indigo-500/10 px-2 py-0.5 text-xs font-medium text-indigo-400">
                      {STAKE_TARGET_LABELS[s.target_type] || s.target_type}
                    </span>
                    <span className="text-sm text-zinc-300">
                      {s.target_type === StakeTargetType.MEMBER && s.target_identifier ? (
                        <CopyableAddress address={s.target_identifier} resolveName />
                      ) : (
                        s.target_identifier || `#${s.target_id}`
                      )}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-zinc-500">
                    Staked: {formatDream(s.amount)} {dream}
                    {pendingRewards[s.id] !== undefined && (
                      <>
                        {" · "}Unclaimed: {formatDream(pendingRewards[s.id].toString())} {dream}
                      </>
                    )}
                  </p>
                  <p className="mt-1 text-xs text-zinc-500">
                    {stakeEarnings(s.target_type, stakeable?.params, dream, true)}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  {REWARD_BEARING_TYPES.has(s.target_type) && (
                  <>
                  <button
                    onClick={() => handleClaim(s.id)}
                    disabled={actionLoading === `claim-${s.id}`}
                    className="rounded-lg border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 transition-colors hover:border-zinc-600 hover:text-white disabled:opacity-50"
                  >
                    {actionLoading === `claim-${s.id}` ? "..." : "Claim"}
                  </button>
                  <button
                    onClick={() => handleCompound(s.id)}
                    disabled={actionLoading === `compound-${s.id}`}
                    className="rounded-lg border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 transition-colors hover:border-zinc-600 hover:text-white disabled:opacity-50"
                  >
                    {actionLoading === `compound-${s.id}` ? "..." : "Compound"}
                  </button>
                  </>
                  )}
                  <button
                    onClick={() => {
                      if (unstakeOpen === s.id) {
                        setUnstakeOpen(null);
                      } else {
                        setUnstakeOpen(s.id);
                        setUnstakeAmount(microToInput(BigInt(s.amount || "0")));
                        setActionError(null);
                      }
                    }}
                    disabled={actionLoading === `unstake-${s.id}`}
                    className="rounded-lg border border-red-800 px-2.5 py-1 text-xs text-red-400 transition-colors hover:bg-red-900/20 disabled:opacity-50"
                  >
                    {unstakeOpen === s.id ? "Cancel" : "Unstake"}
                  </button>
                </div>
              </div>
              {unstakeOpen === s.id &&
                (() => {
                  const held = BigInt(s.amount || "0");
                  const want = toMicro(unstakeAmount);
                  const invalid = want === null || want <= BigInt(0);
                  const tooMuch = want !== null && want > held;
                  const forfeits =
                    REWARD_BEARING_TYPES.has(s.target_type) && !isMature(s, minDuration, nowSec);
                  return (
                    <div className="mt-3 space-y-2 border-t border-zinc-800 pt-3 text-xs text-zinc-500">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={unstakeAmount}
                          onChange={(e) => {
                            const v = e.target.value;
                            if (v === "" || /^\d*\.?\d*$/.test(v)) setUnstakeAmount(v);
                          }}
                          aria-label={`Amount to unstake (${dream})`}
                          className="w-36 rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-1.5 text-sm text-zinc-200 focus:border-indigo-500 focus:outline-none"
                        />
                        <span>of {formatDream(s.amount)} {dream}</span>
                        <button
                          type="button"
                          onClick={() => setUnstakeAmount(microToInput(held))}
                          className="text-indigo-400 transition-colors hover:text-indigo-300"
                        >
                          All
                        </button>
                        <button
                          type="button"
                          onClick={() => want !== null && handleUnstake(s.id, want.toString())}
                          disabled={invalid || tooMuch || actionLoading === `unstake-${s.id}`}
                          className="ml-auto rounded-lg border border-red-800 px-2.5 py-1 text-xs text-red-400 transition-colors hover:bg-red-900/20 disabled:opacity-50"
                        >
                          {actionLoading === `unstake-${s.id}` ? "..." : "Unstake"}
                        </button>
                      </div>
                      {tooMuch && <p className="text-red-400">That is more than this stake holds.</p>}
                      {!invalid && !tooMuch && want !== null && want < held && (
                        <p>
                          {formatDream((held - want).toString())} {dream} stays staked here.
                        </p>
                      )}
                      {forfeits && (
                        <p className="text-amber-400">
                          This stake is under {spellDuration(minDuration)} old, so unstaking any of it
                          now forfeits the rewards it has earned.
                        </p>
                      )}
                    </div>
                  );
                })()}
              {actionError?.id === s.id && (
                <p className="mt-2 text-xs text-red-400">{actionError.message}</p>
              )}
            </div>
          ))}
          {nextKey && (
            <button
              onClick={loadMoreStakes}
              disabled={loadingMore}
              className="mt-3 w-full rounded-lg border border-zinc-800 py-2 text-xs text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200 disabled:opacity-50"
            >
              {loadingMore ? "Loading..." : "Load more"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
