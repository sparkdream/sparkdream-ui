"use client";

import { useEffect, useState, useCallback } from "react";
import { useWallet } from "@/contexts/WalletContext";
import { getAllBankBalances, getRepParams, getRequiredInvitationStake, invitationsByInviter, listRepInvitations } from "@/lib/api";
import { buildCreateTagMsgs, useCanCreateTags, useTagRegistry } from "@/lib/tags";
import TagPicker from "@/components/contribute/TagPicker";
import { RepMsgTypeUrls } from "@/lib/tx";
import { formatDecPercent, formatTime } from "@/lib/utils";
import { formatDream } from "@/lib/reveal-fmt";
import CopyableAddress from "@/components/CopyableAddress";
import { useIsRepMember } from "@/hooks/useIsRepMember";
import type { Invitation, RequiredInvitationStakeResponse } from "@/types/rep";
import {
  INVITATION_STAKE_SETTLEMENT_LABELS,
  INVITATION_STATUS_LABELS,
  InvitationStakeSettlement,
  InvitationStatus,
  TRUST_LEVEL_LABELS,
} from "@/types/rep";
import ErrorState from "@/components/ErrorState";
import { isMissingEndpoint } from "@/lib/errors";
import { useDreamDenom } from "@/hooks/useDreamDenom";
import { useChainConfig } from "@/contexts/ChainConfigContext";
import { useContentLicense } from "@/hooks/useContentLicense";
import Link from "next/link";
import RecoveryCodeSetup from "@/components/identity/RecoveryCodeSetup";
import GiftDreamForm from "@/components/contribute/GiftDreamForm";
import ActionBanner from "@/components/ActionBanner";
import { useTxAction } from "@/hooks/useTxAction";
import { deferEffect } from "@/lib/deferEffect";

function statusColor(status: string): string {
  switch (status) {
    case InvitationStatus.ACCEPTED: return "bg-emerald-500/15 text-emerald-400";
    case InvitationStatus.PENDING: return "bg-yellow-500/15 text-yellow-400";
    case InvitationStatus.EXPIRED: return "bg-zinc-500/15 text-zinc-400";
    default: return "bg-zinc-800/50 text-zinc-400";
  }
}

interface InvitationPanelProps {
  defaultShowForm?: boolean;
}

export default function InvitationPanel({ defaultShowForm = false }: InvitationPanelProps) {
  const dream = useDreamDenom();
  const { config } = useChainConfig();
  const { address, signAndBroadcast, sessionActive } = useWallet();
  const isMember = useIsRepMember(address);
  const canInvite = isMember === true;
  const [sentInvitations, setSentInvitations] = useState<Invitation[]>([]);
  const [pendingForMe, setPendingForMe] = useState<Invitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [sentNextKey, setSentNextKey] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [showForm, setShowForm] = useState(defaultShowForm);
  const [submitting, setSubmitting] = useState(false);
  // Joining is agreeing to publish under CC0; the chain refuses an
  // acceptance without the license field, so Accept waits for the checkbox.
  const contentLicense = useContentLicense();
  const [agreedToLicense, setAgreedToLicense] = useState(false);
  // Optional recovery commitment carried by the acceptance. It is the only
  // one that takes effect at once (there is nothing to steal yet); later ones
  // wait out recovery_change_delay. On by default, as the chain intends.
  const [withRecovery, setWithRecovery] = useState(true);
  const [recoveryCommitment, setRecoveryCommitment] = useState<Uint8Array | null>(null);
  const onRecoveryReady = useCallback((c: Uint8Array | null) => setRecoveryCommitment(c), []);
  const recoveryReady = !withRecovery || !!recoveryCommitment;

  // Auto-close the invite form once we learn the user isn't a member,
  // even if it was opened by `defaultShowForm`.
  useEffect(() => deferEffect(() => {
    if (isMember === false) setShowForm(false);
  }), [isMember]);

  // Invite form
  const [formInvitee, setFormInvitee] = useState("");
  const [formStake, setFormStake] = useState("");
  const [formTags, setFormTags] = useState<string[]>([]);
  // Fee money sent with the invitation. A brand-new address has no account
  // on the chain and cannot pay the fee to accept, so the inviter is asked to
  // cover it in the same transaction. A bank send cannot go through a session
  // key, so the option is hidden in session mode.
  const [sendFeeMoney, setSendFeeMoney] = useState(true);
  const [feeMoney, setFeeMoney] = useState("1");
  const [inviteeBalance, setInviteeBalance] = useState<bigint | null>(null);
  const [giftOpenFor, setGiftOpenFor] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [repParams, setRepParams] = useState<Record<string, unknown> | null>(null);
  const inviteTx = useTxAction();
  const acceptTx = useTxAction();
  const actionLoading = acceptTx.pending;

  useEffect(() => {
    if (!canInvite) return;
    let cancelled = false;
    getRepParams()
      .then((res) => {
        if (!cancelled) setRepParams(res.params);
      })
      .catch(() => {
        // The gift form still works without params; the chain enforces the cap.
      });
    return () => {
      cancelled = true;
    };
  }, [canInvite]);
  const [requiredStake, setRequiredStake] = useState<RequiredInvitationStakeResponse | null>(null);
  const { tags: availableTags, loading: loadingTags, refresh: refreshTags } = useTagRegistry();
  const canCreateTags = useCanCreateTags(address);

  useEffect(() => deferEffect(() => {
    if (!address || !canInvite) {
      setRequiredStake(null);
      return;
    }
    let cancelled = false;
    getRequiredInvitationStake(address)
      .then((res) => {
        if (!cancelled) setRequiredStake(res);
      })
      .catch(() => {
        if (!cancelled) setRequiredStake(null);
      });
    return () => {
      cancelled = true;
    };
  }), [address, canInvite]);

  // Look up what the invitee already holds, and only default the fee money
  // on when they hold nothing.
  const inviteeForLookup = formInvitee.trim();
  useEffect(() => deferEffect(() => {
    setInviteeBalance(null);
    if (!new RegExp(`^${config.bech32Prefix}1[a-z0-9]{38,58}$`).test(inviteeForLookup)) return;
    let cancelled = false;
    getAllBankBalances(inviteeForLookup)
      .then((res) => {
        if (cancelled) return;
        const held = BigInt(res.balances.find((b) => b.denom === config.denom)?.amount ?? "0");
        setInviteeBalance(held);
        setSendFeeMoney(held === BigInt(0));
      })
      .catch(() => {
        // Unknown balance: leave the option as the inviter set it.
      });
    return () => {
      cancelled = true;
    };
  }), [inviteeForLookup, config.bech32Prefix, config.denom]);

  // Pre-fill stake with the chain minimum when the form is opened with an
  // empty field. Don't overwrite once the user has typed something.
  useEffect(() => deferEffect(() => {
    if (showForm && requiredStake && formStake === "") {
      setFormStake(formatDream(requiredStake.required_stake));
    }
  }), [showForm, requiredStake, formStake]);

  const fetchInvitations = useCallback(async () => {
    if (!address) return;
    try {
      setLoading(true);
      setError(null);

      // Fetch invitations sent by this user (server-side filtered + paginated)
      const sentRes = await invitationsByInviter(address, { limit: "50" }).catch(() => ({
        invitation: [] as Invitation[],
        pagination: { next_key: null, total: "0" },
      }));
      setSentInvitations(sentRes.invitation || []);
      setSentNextKey(sentRes.pagination?.next_key || null);

      // Paginate through all invitations to find pending ones for this address.
      // No by-invitee query exists on-chain, so scan the full list (cap at 500).
      const pending: Invitation[] = [];
      let pageKey: string | undefined;
      for (let page = 0; page < 5; page++) {
        const res = await listRepInvitations({ limit: "100", key: pageKey }).catch(() => ({
          invitation: [] as Invitation[],
          pagination: { next_key: null, total: "0" },
        }));
        const items = res.invitation || [];
        for (const inv of items) {
          if (inv.invitee_address === address && inv.status === InvitationStatus.PENDING) {
            pending.push(inv);
          }
        }
        const nk = res.pagination?.next_key;
        if (!nk || items.length === 0) break;
        pageKey = nk;
      }
      setPendingForMe(pending);
    } catch (err) {
      if (isMissingEndpoint(err)) {
        setSentInvitations([]);
        setPendingForMe([]);
      } else {
        setError(err);
      }
    } finally {
      setLoading(false);
    }
  }, [address]);

  const loadMoreSent = useCallback(async () => {
    if (!address || !sentNextKey || loadingMore) return;
    try {
      setLoadingMore(true);
      const res = await invitationsByInviter(address, { limit: "50", key: sentNextKey });
      setSentInvitations((prev) => [...prev, ...(res.invitation || [])]);
      setSentNextKey(res.pagination?.next_key || null);
    } catch (err) {
      console.error("Load more failed:", err);
    } finally {
      setLoadingMore(false);
    }
  }, [address, sentNextKey, loadingMore]);

  useEffect(() => deferEffect(() => {
    fetchInvitations();
  }), [fetchInvitations]);

  const handleInvite = async () => {
    if (!address || !formInvitee.trim() || !formStake || parseFloat(formStake) <= 0 || isNaN(parseFloat(formStake))) return;
    const invitee = formInvitee.trim();
    const feeMoneyMicro =
      sendFeeMoney && !sessionActive && parseFloat(feeMoney) > 0
        ? BigInt(Math.floor(parseFloat(feeMoney) * 1e6))
        : BigInt(0);
    setSubmitting(true);
    setNotice(null);
    const sent = await inviteTx.run(
      "invite",
      async () => {
        const stakeAmount = (BigInt(Math.floor(parseFloat(formStake) * 1e6))).toString();
        const tagMsgs = canCreateTags ? buildCreateTagMsgs(address, formTags, availableTags) : [];
        await signAndBroadcast([
          ...tagMsgs,
          {
            typeUrl: RepMsgTypeUrls.InviteMember,
            value: {
              inviter: address,
              inviteeAddress: invitee,
              stakedDream: stakeAmount,
              vouchedTags: formTags,
            },
          },
          ...(feeMoneyMicro > BigInt(0)
            ? [{
                typeUrl: "/cosmos.bank.v1beta1.MsgSend",
                value: {
                  fromAddress: address,
                  toAddress: invitee,
                  amount: [{ denom: config.denom, amount: feeMoneyMicro.toString() }],
                },
              }]
            : []),
        ]);
        if (tagMsgs.length > 0) refreshTags();
      },
      (raw) => `Invitation not sent: ${raw}`,
    );
    setSubmitting(false);
    if (!sent) return;
    setNotice(
      feeMoneyMicro > BigInt(0)
        ? `Invitation sent with ${feeMoney} ${config.displayDenom} for fees.`
        : "Invitation sent.",
    );
    setShowForm(false);
    setFormInvitee("");
    setFormStake("");
    setFormTags([]);
    await fetchInvitations();
  };

  const handleGiftSent = (amountMicro: bigint) => {
    setGiftOpenFor(null);
    setNotice(`Gift of ${formatDream(amountMicro.toString())} ${dream} sent.`);
  };

  const handleAccept = async (invitationId: string) => {
    if (!address || !agreedToLicense || !recoveryReady) return;
    const accepted = await acceptTx.run(
      `accept-${invitationId}`,
      async () => {
        await signAndBroadcast([{
          typeUrl: RepMsgTypeUrls.AcceptInvitation,
          // invitation_id is uint64; pass BigInt so the override's
          // `!== BigInt(0)` zero-omit branch fires under JS strict equality.
          // accepted_content_license is the signed agreement to publish under
          // CC0 (x/rep refuses anything but the chain's license).
          // recovery_commitment is SHA-256(domain || code); the code itself never leaves the browser.
          value: {
            invitee: address,
            invitationId: BigInt(invitationId),
            acceptedContentLicense: contentLicense.license,
            recoveryCommitment: withRecovery && recoveryCommitment ? recoveryCommitment : new Uint8Array(),
          },
        }]);
      },
      (raw) => `Invitation not accepted: ${raw}`,
    );
    if (accepted) await fetchInvitations();
  };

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
      <ErrorState error={error} onRetry={fetchInvitations} />
    );
  }

  return (
    <div className="space-y-6">
      {/* Pending invitations for me */}
      {pendingForMe.length > 0 && (
        <div>
          <h2 className="mb-3 text-lg font-semibold text-white">Pending invitations</h2>
          <div className="mb-3 rounded-xl sd-hull-tile p-4">
            <h3 className="mb-2 text-sm font-semibold text-zinc-200">
              Joining means everything you publish is public domain
            </h3>
            <blockquote className="sd-license-dedication">{contentLicense.dedication}</blockquote>
            <label className="mt-3 flex cursor-pointer items-start gap-2 text-sm text-zinc-300">
              <input
                type="checkbox"
                checked={agreedToLicense}
                onChange={(e) => setAgreedToLicense(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                I agree to dedicate everything I publish on this chain to the public domain under{" "}
                <a href={contentLicense.url} target="_blank" rel="noopener noreferrer" className="underline">
                  CC0 1.0
                </a>
                . My wallet signs this agreement ({contentLicense.license}) as part of accepting.{" "}
                <Link href="/license" className="underline">
                  Why?
                </Link>
              </span>
            </label>
          </div>
          {address && (
            <div className="mb-3 rounded-xl sd-hull-tile p-4">
              <label className="flex cursor-pointer items-start gap-2 text-sm text-zinc-300">
                <input
                  type="checkbox"
                  checked={withRecovery}
                  onChange={(e) => setWithRecovery(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  Set up a recovery code now (recommended). If you lose this wallet, the code moves your membership to a
                  new address. Set up now, it works right away; added later, it waits a delay first.
                </span>
              </label>
              {withRecovery && (
                <div className="mt-3">
                  <RecoveryCodeSetup member={address} onReady={onRecoveryReady} />
                </div>
              )}
            </div>
          )}
          <ActionBanner message={acceptTx.error} onDismiss={acceptTx.clearError} className="mb-3" />
          <div className="space-y-2">
            {pendingForMe.map((inv) => (
              <div key={inv.id} className="flex items-center justify-between rounded-xl border border-yellow-800/50 bg-yellow-900/10 px-4 py-3">
                <div>
                  <p className="text-sm text-zinc-200">
                    Invited by <CopyableAddress className="font-mono text-xs" address={inv.inviter} />
                  </p>
                  {inv.vouched_tags?.length > 0 && (
                    <p className="mt-0.5 text-xs text-zinc-500">
                      Tags: {inv.vouched_tags.join(", ")}
                    </p>
                  )}
                </div>
                <button
                  onClick={() => handleAccept(inv.id)}
                  disabled={!agreedToLicense || !recoveryReady || actionLoading === `accept-${inv.id}`}
                  title={
                    !agreedToLicense
                      ? "Agree to publish under CC0 first"
                      : !recoveryReady
                        ? "Save your recovery code first, or untick the recovery option"
                        : undefined
                  }
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-500 disabled:opacity-50"
                >
                  {actionLoading === `accept-${inv.id}` ? "Accepting..." : "Accept and agree"}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Invite form & sent invitations */}
      <div>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white">Send invitations</h2>
          {canInvite && !showForm && (
            <button
              type="button"
              onClick={() => setShowForm(true)}
              className="sd-btn sd-btn-primary"
            >
              Invite member
            </button>
          )}
        </div>

        <ActionBanner message={inviteTx.error} onDismiss={inviteTx.clearError} className="mb-3" />
        <ActionBanner message={notice} tone="success" onDismiss={() => setNotice(null)} className="mb-3" />

        {isMember === false && (
          <p className="mb-3 text-xs text-zinc-500">
            Only existing members can send invitations. Accept a pending invitation above to join; joining
            means agreeing that everything you publish here is public domain (CC0).
          </p>
        )}

        {showForm && canInvite && (
          <div className="mb-4 rounded-xl sd-hull-tile p-4">
            <h3 className="mb-3 text-sm font-semibold text-zinc-200">New invitation</h3>
            <div className="space-y-3">
              <input
                type="text"
                placeholder="Invitee address (sprkdrm1...)"
                value={formInvitee}
                onChange={(e) => setFormInvitee(e.target.value)}
                className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder={`Stake amount (${dream})`}
                  value={formStake}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === "" || /^\d*\.?\d*$/.test(v)) setFormStake(v);
                  }}
                  className="rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
                />
                <TagPicker
                  options={availableTags}
                  value={formTags}
                  onChange={setFormTags}
                  placeholder={canCreateTags ? "Select or create vouched tags..." : "Select vouched tags..."}
                  loading={loadingTags}
                  allowCreate={canCreateTags}
                />
              </div>
              {!sessionActive && (
                <div className="rounded-lg border border-zinc-800 px-3 py-2">
                  <label className="flex cursor-pointer items-center gap-2 text-sm text-zinc-300">
                    <input
                      type="checkbox"
                      checked={sendFeeMoney}
                      onChange={(e) => setSendFeeMoney(e.target.checked)}
                    />
                    <span>Send</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      aria-label={`${config.displayDenom} to send for fees`}
                      value={feeMoney}
                      disabled={!sendFeeMoney}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v === "" || /^\d*\.?\d*$/.test(v)) setFeeMoney(v);
                      }}
                      className="w-20 rounded-lg border border-zinc-700 bg-zinc-800/50 px-2 py-1 text-sm text-zinc-200 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
                    />
                    <span>{config.displayDenom} with the invitation to cover their fees</span>
                  </label>
                  <p className="mt-1 text-xs text-zinc-600">
                    {inviteeBalance === null
                      ? `A new address holds no ${config.displayDenom} and cannot pay the fee to accept until it receives some.`
                      : inviteeBalance === BigInt(0)
                        ? `This address holds no ${config.displayDenom}. It cannot pay the fee to accept until it receives some.`
                        : `This address already holds ${formatDream(inviteeBalance.toString())} ${config.displayDenom}, so it can pay its own fees.`}
                  </p>
                </div>
              )}
              <p className="text-xs text-zinc-600">
                Your stake is collateral, not a transfer to the invitee. It stays locked after they accept. You get it all back when they reach Provisional trust, and lose it all if they are zeroed during the accountability period. If the period ends with neither,{" "}
                {typeof repParams?.invitation_stake_burn_rate === "string"
                  ? `${formatDecPercent(repParams.invitation_stake_burn_rate)} is burned`
                  : "a share is burned"}{" "}
                and the rest is returned.
              </p>
              {requiredStake && (() => {
                const mult = parseFloat(requiredStake.cost_multiplier);
                const multStr = isFinite(mult) ? mult.toFixed(2).replace(/\.?0+$/, "") : requiredStake.cost_multiplier;
                const trustLabel = TRUST_LEVEL_LABELS[requiredStake.trust_level] ?? requiredStake.trust_level;
                const totalCredits = requiredStake.credits_used + requiredStake.credits_remaining;
                return (
                  <p className="text-xs text-zinc-600">
                    Chain minimum for your next invitation: <span className="text-zinc-300">{formatDream(requiredStake.required_stake)} {dream}</span>.
                    {" "}Computed on-chain as base {formatDream(requiredStake.base_stake)} {dream} × {multStr}^{requiredStake.credits_used}, where {multStr} is the cost multiplier and {requiredStake.credits_used} is how many invitation credits you have used this season.
                    {" "}You have {requiredStake.credits_remaining} of {totalCredits} credits left at {trustLabel} trust. Each successive invite costs more to deter sybil farming.
                  </p>
                );
              })()}
              <p className="text-xs text-zinc-600">
                A new member starts with no {dream}. A gift cannot be sent with the invitation: once they accept, use the Gift {dream} button on their row below.
              </p>
              <p className="text-xs text-zinc-600">
                {canCreateTags
                  ? `New tags burn a small ${dream} fee per tag and are added to the shared registry.`
                  : "Tag creation requires Established trust. Pick from existing tags only."}
              </p>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleInvite}
                  disabled={submitting || !formInvitee.trim() || !formStake || parseFloat(formStake) <= 0 || isNaN(parseFloat(formStake))}
                  className="sd-btn sd-btn-primary"
                >
                  {submitting ? "Sending..." : "Send invitation"}
                </button>
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="sd-btn sd-btn-secondary"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        {sentInvitations.length === 0 ? (
          <div className="rounded-xl sd-hull-tile p-12 text-center">
            <p className="text-zinc-400">No invitations sent</p>
            <p className="mt-1 text-xs text-zinc-500">
              Invite new members to the reputation system by staking {dream}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {sentInvitations.map((inv) => {
              const accepted = inv.status === InvitationStatus.ACCEPTED;
              return (
              <div key={inv.id} className="rounded-xl sd-hull-tile px-4 py-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <CopyableAddress className="font-mono text-sm text-zinc-300" address={inv.invitee_address} />
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusColor(inv.status)}`}>
                        {INVITATION_STATUS_LABELS[inv.status] || inv.status}
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-zinc-500">
                      {inv.created_at && <span>{formatTime(inv.created_at)}</span>}
                      {inv.vouched_tags?.length > 0 && <span>Tags: {inv.vouched_tags.join(", ")}</span>}
                      {/* Held invitation stake (chain v1.1.2): locked from
                          acceptance until the invitee proves out, is zeroed,
                          or the accountability window closes. */}
                      {accepted && inv.stake_held && (
                        <span className="text-zinc-400">
                          {formatDream(inv.staked_dream)} {dream} stake held until they reach Provisional trust
                          {inv.accountability_end_epoch && inv.accountability_end_epoch !== "0"
                            ? ` or epoch ${inv.accountability_end_epoch} ends`
                            : ""}
                        </span>
                      )}
                      {inv.stake_settlement &&
                        inv.stake_settlement !== InvitationStakeSettlement.UNSPECIFIED &&
                        INVITATION_STAKE_SETTLEMENT_LABELS[inv.stake_settlement] && (
                          <span
                            className={
                              inv.stake_settlement === InvitationStakeSettlement.PROVEN
                                ? "text-emerald-400"
                                : inv.stake_settlement === InvitationStakeSettlement.LAPSED
                                  ? "text-zinc-400"
                                  : "text-red-400"
                            }
                          >
                            {INVITATION_STAKE_SETTLEMENT_LABELS[inv.stake_settlement]}
                          </span>
                        )}
                    </div>
                  </div>
                  {accepted && giftOpenFor !== inv.id && (
                    <button
                      type="button"
                      onClick={() => setGiftOpenFor(inv.id)}
                      className="sd-btn sd-btn-secondary shrink-0"
                    >
                      Gift {dream}
                    </button>
                  )}
                </div>
                {accepted && giftOpenFor === inv.id && (
                  <GiftDreamForm
                    recipient={inv.invitee_address}
                    params={repParams}
                    onSent={handleGiftSent}
                    onCancel={() => setGiftOpenFor(null)}
                  />
                )}
              </div>
              );
            })}
            {sentNextKey && (
              <button
                onClick={loadMoreSent}
                disabled={loadingMore}
                className="mt-3 w-full rounded-lg border border-zinc-800 py-2 text-xs text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200 disabled:opacity-50"
              >
                {loadingMore ? "Loading..." : "Load more"}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
