// Reads of past chain state, for views of things that have already concluded.
//
// x/gov keeps a concluded proposal's messages and final vote counts, but not
// what they were measured against: the stake bonded when voting ended, the
// tallying params in force, or the module params a MsgUpdateParams replaced.
// Comparing an old proposal with today's values gives answers that drift
// further from the truth with every block.
//
// There are two sources, tried in this order:
//
//  1. The chain's own GovTallyRecord (x/commons), written in the block that
//     tallies a proposal. Permanent, but only for proposals tallied after the
//     upgrade that introduced it.
//  2. The node's past state. A node still holds the state of every height it
//     has not pruned, so for older proposals these helpers find the block the
//     proposal was tallied in and read the state just before it.
//
// The second can fail for an ordinary reason: the node pruned that height.
// Callers must show that the figure is not available, never fall back to
// present-day values under the same label.

import {
  getBlockTime,
  getGovTallyRecord,
  getLatestBlockHeight,
  lcdGetAtHeight,
} from "./api";
import { cachedFetch } from "./queryCache";
import type {
  GovParams,
  GovTallyRecord,
  GetGovParamsResponse,
} from "@/types/gov";
import type { StakingPoolResponse } from "@/types/staking";

/** Past state never changes, so a successful read is good for the session. */
const FOREVER = { ttl: 86_400_000 };

/**
 * An RFC 3339 timestamp as nanoseconds since the epoch. Block and proposal
 * times carry nanoseconds, and `Date` keeps only milliseconds, which is enough
 * to put two times in the wrong order. Returns null for an unparseable or
 * zero-value time.
 */
export function timeNanos(iso: string): bigint | null {
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?Z$/.exec(iso || "");
  if (!m) return null;
  const ms = Date.parse(`${m[1]}Z`);
  if (Number.isNaN(ms) || ms <= 0) return null;
  const frac = BigInt((m[2] || "").padEnd(9, "0") || "0");
  return BigInt(ms) * BigInt(1_000_000) + frac;
}

/**
 * The first block whose time is at or after `target`, searched between block
 * 1 and `latest`. `timeOf` resolves a height to its block time, or null when
 * the node no longer has that block.
 *
 * Block times are close to evenly spaced, so the search guesses by
 * interpolation and bisects every third step to bound the worst case. A block
 * the node cannot produce is treated as "before the target", which is right
 * for a pruned tail. The result is only returned once both sides of the
 * boundary have been read, so a lookup that failed for some other reason
 * cannot steer the search to a wrong height: it throws instead.
 */
export async function findBlockAtOrAfter(
  target: bigint,
  latest: number,
  timeOf: (height: number) => Promise<bigint | null>
): Promise<number> {
  const latestTime = await timeOf(latest);
  if (latestTime === null) throw new Error("latest block time unavailable");
  if (latestTime < target) throw new Error("time is past the chain head");

  let lo: { h: number; t: bigint | null } = { h: 0, t: null };
  let hi: { h: number; t: bigint } = { h: latest, t: latestTime };

  for (let step = 0; hi.h - lo.h > 1; step++) {
    let guess = lo.h + Math.floor((hi.h - lo.h) / 2);
    if (lo.t !== null && step % 3 !== 2 && hi.t > lo.t) {
      const span = Number(hi.t - lo.t);
      const offset = Number(target - lo.t);
      guess = lo.h + Math.round((offset / span) * (hi.h - lo.h));
    }
    guess = Math.min(Math.max(guess, lo.h + 1), hi.h - 1);

    const t = await timeOf(guess);
    if (t !== null && t >= target) hi = { h: guess, t };
    else lo = { h: guess, t };
  }

  // lo.h === 0 means the very first block is the answer; otherwise the block
  // below has to have been read and found earlier than the target.
  if (lo.h > 0 && lo.t === null) throw new Error("block history unavailable");
  return hi.h;
}

/**
 * Height of the block in which gov tallied a proposal whose voting ended at
 * `votingEndTime`: the first block at or after that time. Rejects when the
 * node cannot place it.
 */
export function tallyHeight(votingEndTime: string): Promise<number> {
  return cachedFetch(
    `history|tallyHeight|${votingEndTime}`,
    async () => {
      const target = timeNanos(votingEndTime);
      if (target === null) throw new Error("no voting end time");
      const latest = Number(await getLatestBlockHeight());
      return findBlockAtOrAfter(target, latest, async (h) =>
        timeNanos(await getBlockTime(String(h)))
      );
    },
    FOREVER
  );
}

/**
 * An LCD path as it read just before the proposal was tallied and executed,
 * i.e. once the block before its tally block was committed.
 */
export async function stateBeforeTally<T>(
  path: string,
  votingEndTime: string
): Promise<T> {
  const height = await tallyHeight(votingEndTime);
  if (height < 2) throw new Error("no state before the first block");
  return cachedFetch(
    `history|state|${height - 1}|${path}`,
    () => lcdGetAtHeight<T>(path, height - 1),
    FOREVER
  );
}

export interface TallyBasis {
  /** Stake bonded when voting ended: what quorum was a share of. */
  bondedTokens: bigint;
  /** Quorum, threshold and veto threshold in force at that point. */
  params: Pick<GovParams, "quorum" | "threshold" | "veto_threshold">;
}

/**
 * The chain's record for a concluded proposal, or null when it has none. A
 * failed lookup also reads as null, so the caller goes on to the node's past
 * state; it is not cached, and the next view asks again.
 */
function tallyRecord(proposalId: string): Promise<GovTallyRecord | null> {
  return cachedFetch(
    `history|tallyRecord|${proposalId}`,
    () => getGovTallyRecord(proposalId),
    FOREVER
  ).catch(() => null);
}

/**
 * What a concluded proposal's votes were measured against: from the chain's
 * record when it has one, otherwise from the state of the block before the
 * tally (which does not reflect stake that moved inside the tally block).
 * Rejects when neither is available.
 */
export async function tallyBasis(
  proposalId: string,
  votingEndTime: string
): Promise<TallyBasis> {
  const record = await tallyRecord(proposalId);
  if (record) {
    return {
      bondedTokens: BigInt(record.bonded_tokens),
      params: {
        quorum: record.quorum,
        threshold: record.threshold,
        veto_threshold: record.veto_threshold,
      },
    };
  }
  return tallyBasisFromState(votingEndTime);
}

/**
 * The params a module held just before a concluded proposal could execute:
 * what the parameter update at `messageIndex` replaced. From the chain's
 * record when it covers that message, otherwise from the module's params
 * query at the block before the tally. Rejects when neither is available.
 */
export async function paramsBeforeTally(q: {
  proposalId: string;
  /** Position of the update in the proposal's messages. */
  messageIndex: number;
  /** The update's type URL, which the record's entry must match. */
  typeUrl: string;
  /** LCD path and response key of the module's params query. */
  paramPath: string;
  responseKey: string;
  votingEndTime: string;
}): Promise<Record<string, unknown>> {
  const record = await tallyRecord(q.proposalId);
  const entry = record?.replaced_params?.find(
    (r) =>
      (r.message_index ?? 0) === q.messageIndex &&
      r.previous?.["@type"] === q.typeUrl
  );
  if (entry) return entry.previous.params ?? {};

  const res = await stateBeforeTally<Record<string, unknown>>(
    q.paramPath,
    q.votingEndTime
  );
  return (res[q.responseKey] as Record<string, unknown>) || {};
}

async function tallyBasisFromState(votingEndTime: string): Promise<TallyBasis> {
  const [pool, params] = await Promise.all([
    stateBeforeTally<StakingPoolResponse>(
      "/cosmos/staking/v1beta1/pool",
      votingEndTime
    ),
    stateBeforeTally<GetGovParamsResponse>(
      "/cosmos/gov/v1/params/tallying",
      votingEndTime
    ),
  ]);
  return { bondedTokens: BigInt(pool.pool.bonded_tokens), params: params.params };
}
