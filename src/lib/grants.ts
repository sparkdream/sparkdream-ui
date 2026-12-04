// Helpers for x/session grants (recurring payments, spending allowances,
// scheduled transfers, session keys, sign-in grants). Time math mirrors the chain's keeper so
// the UI can say "claimable now" without a dry-run.

import type { Coin, Grant, GrantStatus, GrantType, Session, SessionParams } from "@/types/session";
import { formatSpark } from "./utils";

export const GRANT_TYPE_LABEL: Record<GrantType, string> = {
  GRANT_TYPE_UNSPECIFIED: "Grant",
  GRANT_TYPE_SESSION_KEY: "Session key",
  GRANT_TYPE_RECURRING_PULL: "Recurring payment",
  GRANT_TYPE_SPENDING_ALLOWANCE: "Spending allowance",
  GRANT_TYPE_SCHEDULED_ONESHOT: "Scheduled transfer",
  GRANT_TYPE_SIGN_IN: "Sign-in",
};

export const GRANT_STATUS_LABEL: Record<GrantStatus, string> = {
  GRANT_STATUS_UNSPECIFIED: "Unknown",
  GRANT_STATUS_ACTIVE: "Active",
  GRANT_STATUS_PAUSED_INSUFFICIENT_FUNDS: "Paused",
  GRANT_STATUS_DECLINED: "Declined",
  GRANT_STATUS_REVOKED: "Revoked",
  GRANT_STATUS_COMPLETED: "Completed",
  GRANT_STATUS_FIRED: "Sent",
  GRANT_STATUS_PENDING: "Awaiting acceptance",
};

/** Active or paused: the grant can still move funds and can be revoked or declined. */
export function isLive(g: Grant): boolean {
  return g.status === "GRANT_STATUS_ACTIVE" || g.status === "GRANT_STATUS_PAUSED_INSUFFICIENT_FUNDS";
}

/** A session key or sign-in waiting for the grantee to accept it (chain v1.0.57). */
export function isPending(g: Grant): boolean {
  return g.status === "GRANT_STATUS_PENDING";
}

/** Grant types the grantee must accept unless they already allowed the granter. */
export function needsConsent(type: GrantType): boolean {
  return type === "GRANT_TYPE_SESSION_KEY" || type === "GRANT_TYPE_SIGN_IN";
}

/**
 * Chain x/session NarrowSessionMsgTypes (v1.0.57, SES-103): a key naming 1 or
 * 2 of these, without self-revoke, may live up to
 * narrow_session_max_expiration. They are the unattended-daemon messages that
 * move no SPARK. Any other type keeps max_expiration however few are named.
 */
export const NARROW_SESSION_MSG_TYPES: ReadonlySet<string> = new Set([
  "/sparkdream.service.v1.MsgSubmitCheckpoint",
  "/sparkdream.federation.v1.MsgSubmitFederatedContent",
  "/sparkdream.federation.v1.MsgAttestOutbound",
  "/sparkdream.federation.v1.MsgVerifyContent",
]);
export const NARROW_SESSION_MAX_MSG_TYPES = 2;

const CHECKPOINT = "/sparkdream.service.v1.MsgSubmitCheckpoint";

/**
 * Chain x/session NarrowSessionProfiles: the message sets of unattended
 * workers. A key naming only types of one profile, however many, without
 * self-revoke, may also live up to narrow_session_max_expiration. Mixing two
 * profiles, or a profile type with any other type, keeps max_expiration.
 */
export const NARROW_SESSION_PROFILES: readonly { label: string; types: ReadonlySet<string> }[] = [
  {
    // Storage operator worker (chain v1.1.2).
    label: "storage operator worker",
    types: new Set([
      "/sparkdream.storage.v1.MsgClaimRequest",
      "/sparkdream.storage.v1.MsgExtendClaim",
      "/sparkdream.storage.v1.MsgCompleteRequest",
      "/sparkdream.storage.v1.MsgDeclineRequest",
      CHECKPOINT,
    ]),
  },
  {
    // Storage scanner worker (added after chain v1.1.2; older chains give it max_expiration).
    label: "storage scanner worker",
    types: new Set(["/sparkdream.storage.v1.MsgFlagRemoved", CHECKPOINT]),
  },
];

/** Mirrors x/session IsNarrowSession. */
export function isNarrowSession(msgTypes: string[], allowSelfRevoke: boolean): boolean {
  if (allowSelfRevoke || msgTypes.length === 0) return false;
  if (msgTypes.length <= NARROW_SESSION_MAX_MSG_TYPES && msgTypes.every((t) => NARROW_SESSION_MSG_TYPES.has(t))) return true;
  return NARROW_SESSION_PROFILES.some((p) => msgTypes.every((t) => p.types.has(t)));
}

/** Compiled PendingGrantTTL on the networks: a pending grant waits at most a day. */
export const PENDING_GRANT_TTL_SECONDS = 86_400;

/** Unix seconds by which a pending grant must be accepted: min(created + TTL, expires). */
export function pendingDeadline(g: Grant): number {
  const created = tsSec(g.created_at);
  const expires = tsSec(g.expires_at);
  const byTtl = created + PENDING_GRANT_TTL_SECONDS;
  return expires > 0 ? Math.min(byTtl, expires) : byTtl;
}

export function int(s: string | undefined): number {
  const n = parseInt(s || "0", 10);
  return Number.isFinite(n) ? n : 0;
}

function big(s: string | undefined): bigint {
  try {
    return BigInt(s || "0");
  } catch {
    return BigInt(0);
  }
}

export function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

/** Unix seconds of an RFC 3339 timestamp. */
export function tsSec(rfc3339: string | undefined): number {
  if (!rfc3339) return 0;
  const t = new Date(rfc3339).getTime();
  return Number.isFinite(t) ? Math.floor(t / 1000) : 0;
}

/**
 * Display a Coin. The bond denom renders in its display unit; anything else
 * (only reachable if gov adds allowed_denoms) falls back to base units.
 */
export function formatCoin(coin: Coin | undefined, bondDenom: string, displayDenom: string): string {
  // An unset non-nullable Coin comes back as {denom: "", amount: "0"}.
  if (!coin || !coin.denom || coin.denom === bondDenom) return `${formatSpark(coin?.amount ?? "0")} ${displayDenom}`;
  return `${coin.amount} ${coin.denom}`;
}

const DAY = 86_400;

/** "day", "week", "30 days", "6 hours" — the unit in "every …". */
export function formatPeriod(seconds: number): string {
  if (seconds === DAY) return "day";
  if (seconds === 7 * DAY) return "week";
  if (seconds % DAY === 0) return `${seconds / DAY} days`;
  if (seconds === 3600) return "hour";
  if (seconds % 3600 === 0) return `${seconds / 3600} hours`;
  return `${Math.round(seconds / 60)} minutes`;
}

// ── Recurring payments ─────────────────────────────────────────────

/** Payments the schedule allows in total: claim k opens at start + k·period and must not pass expires_at. */
export function recurringTotalPeriods(g: Grant): number {
  const rp = g.recurring_pull;
  const period = int(rp?.period_seconds);
  if (!rp || period <= 0) return 0;
  return Math.max(0, Math.floor((tsSec(g.expires_at) - int(rp.start_time)) / period));
}

/** Unix seconds at which the next payment becomes claimable. */
export function recurringNextClaimAt(g: Grant): number {
  const rp = g.recurring_pull;
  return int(rp?.last_claim_advance) + int(rp?.period_seconds);
}

/** Payments claimable right now (catch-up included). */
export function recurringClaimable(g: Grant, now = nowSec()): number {
  const rp = g.recurring_pull;
  const period = int(rp?.period_seconds);
  if (!rp || period <= 0 || !isLive(g)) return 0;
  const last = int(rp.last_claim_advance);
  const expires = tsSec(g.expires_at);
  const due = Math.floor((now - last) / period);
  const left = Math.floor((expires - last) / period);
  return Math.max(0, Math.min(due, left));
}

/** Most claims one tx should batch without tripping the per-day ceiling. */
export const MAX_CLAIMS_PER_TX = 10;

export function recurringBatchSize(g: Grant, now = nowSec()): number {
  const rp = g.recurring_pull;
  const amount = big(rp?.amount_per_period?.amount);
  const perDay = big(rp?.max_per_epoch);
  const byCeiling = amount > BigInt(0) ? Number(perDay / amount) : 0;
  return Math.max(0, Math.min(recurringClaimable(g, now), byCeiling || 1, MAX_CLAIMS_PER_TX));
}

// ── Spending allowances ────────────────────────────────────────────

/** Base units still spendable in the current window, plus when the window resets. */
export function allowanceRemaining(g: Grant, now = nowSec()): { remaining: bigint; resetsAt: number | null } {
  const sa = g.spending_allowance;
  const cap = big(sa?.max_per_period?.amount);
  const period = int(sa?.period_seconds);
  const start = int(sa?.current_period_start);
  // The window only resets lazily on the next pull; until then a stale window
  // means the full cap is available.
  if (!sa || start === 0 || now >= start + period) return { remaining: cap, resetsAt: null };
  const spent = big(sa.spent_in_current_period?.amount);
  return { remaining: cap > spent ? cap - spent : BigInt(0), resetsAt: start + period };
}

// ── Scheduled transfers ────────────────────────────────────────────

/** The SPARK deposit escrowed for a transfer oneshot: max(creation fee, min deposit), in base units. */
export function oneshotTransferDeposit(params: SessionParams | null): bigint {
  const fee = big(params?.oneshot_creation_fee);
  const min = big(params?.min_oneshot_deposit);
  return fee > min ? fee : min;
}

// ── Sign-in grants ─────────────────────────────────────────────────

/**
 * The hostname a sign-in grant names, from what someone pastes: a URL, a
 * handle's domain or a bare host. Lowercased, with any scheme, path, port or
 * trailing dot removed; "" when nothing usable is left.
 */
export function signInService(input: string): string {
  let s = input.trim().toLowerCase();
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  s = s.replace(/^[^/]*@/, ""); // a handle: user@host or @user@host
  s = s.split(/[/?#]/)[0].replace(/:\d+$/, "").replace(/\.$/, "");
  return s;
}

/** The chain's rule (x/session ValidSignInService): a lowercase DNS hostname of two or more labels. */
export function validSignInService(s: string): boolean {
  if (!s || s.length > 253) return false;
  const labels = s.split(".");
  return labels.length >= 2 && labels.every((l) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(l));
}

// ── Session keys ───────────────────────────────────────────────────

/** Project a SESSION_KEY grant onto the legacy Session shape session mode uses. */
export function grantToSession(g: Grant): Session {
  const sk = g.session_key ?? {};
  return {
    granter: g.granter,
    grantee: g.grantee,
    allowed_msg_types: sk.allowed_msg_types ?? [],
    spend_limit: sk.spend_limit ?? { denom: "", amount: "0" },
    spent: sk.spent ?? { denom: "", amount: "0" },
    expiration: g.expires_at,
    created_at: g.created_at,
    last_used_at: sk.last_used_at ?? "",
    exec_count: sk.exec_count ?? "0",
    max_exec_count: sk.max_exec_count ?? "0",
  };
}

/** "/sparkdream.blog.v1.MsgCreatePost" → "CreatePost (blog)" */
export function msgTypeLabel(typeUrl: string): string {
  const parts = typeUrl.split(".");
  const msg = parts[parts.length - 1].replace(/^Msg/, "");
  return `${msg} (${parts[1] || ""})`;
}

/** Parse a params Duration ("604800s" or {seconds}) to seconds. */
export function durationSeconds(raw: unknown): number {
  if (typeof raw === "string") {
    const m = raw.match(/^(\d+(?:\.\d+)?)s$/);
    return m ? parseFloat(m[1]) : parseFloat(raw) || 0;
  }
  if (typeof raw === "object" && raw !== null) {
    return Number((raw as { seconds?: string | number }).seconds || 0);
  }
  return Number(raw) || 0;
}
