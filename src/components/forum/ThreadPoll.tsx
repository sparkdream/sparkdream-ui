"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { getForumPoll, getForumPollVote, getForumPollVotes } from "@/lib/api";
import { useWallet } from "@/contexts/WalletContext";
import { useTrustRank } from "@/hooks/useTrustRank";
import { useTxAction } from "@/hooks/useTxAction";
import { SHIELD_PHASE_LABELS, useAnonymousSubmit } from "@/hooks/useShieldIdentity";
import { useMyAliases } from "@/hooks/useMyAliases";
import { ForumMsgTypeUrls } from "@/lib/tx";
import { deferEffect } from "@/lib/deferEffect";
import { formatTime, timeRemaining } from "@/lib/utils";
import ActionBanner from "@/components/ActionBanner";
import NameOrAddress from "@/components/NameOrAddress";
import { ForumPollStatus } from "@/types/forum";
import type { ForumPoll, ForumPollVote } from "@/types/forum";

// Audience names for Poll.min_trust_level (x/rep TrustLevel 0-4).
export const POLL_AUDIENCE_LABELS = [
  "All members",
  "Provisional and above",
  "Established and above",
  "Trusted and above",
  "Core members",
];

interface ThreadPollProps {
  /** The thread root, which is also the poll's key. */
  postId: string;
  /** False while the root is hidden or deleted: the chain refuses votes. */
  rootActive: boolean;
  /** Bumped by the parent to re-read the poll. */
  refreshKey?: number;
  /** Tells the parent whether the thread carries a poll and its state, since
   * an open or voted poll closes the thread to edits. */
  onPoll?: (poll: ForumPoll | null) => void;
  className?: string;
}

/**
 * The member poll attached to a thread (chain x-forum-spec §18): a
 * non-binding, single-choice question. One member, one vote, final. Open
 * polls record who voted for what; secret polls are voted through x/shield
 * and keep tallies only. Renders nothing for a thread without a poll.
 */
export default function ThreadPoll({ postId, rootActive, refreshKey = 0, onPoll, className = "" }: ThreadPollProps) {
  const { address, signAndBroadcast } = useWallet();
  const { isMine } = useMyAliases();
  const rank = useTrustRank(address);
  const tx = useTxAction();
  const { submit: submitAnonymously, phase: anonPhase, shield } = useAnonymousSubmit();
  const canActAnonymously = shield.status === "ready" || shield.status === "locked";

  const [poll, setPoll] = useState<ForumPoll | null>(null);
  const [myVote, setMyVote] = useState<ForumPollVote | null>(null);
  // null until the member's vote lookup has answered, so vote buttons are not
  // offered to someone who already voted.
  const [voteChecked, setVoteChecked] = useState(false);
  const [votes, setVotes] = useState<ForumPollVote[] | null>(null);
  const [showVotes, setShowVotes] = useState(false);
  const [votedSecretly, setVotedSecretly] = useState(false);
  // Ticks so the countdown advances and voting closes on screen at the deadline.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);

  const load = useCallback(async () => {
    // A thread without a poll answers NotFound.
    const p = await getForumPoll(postId).then((r) => r.poll).catch(() => null);
    // The LCD can answer with a zero-value poll; a real one always has options.
    const found = p && (p.options?.length ?? 0) > 0 ? p : null;
    setPoll(found);
    onPoll?.(found);
    if (!found || found.secret_ballot || !address) {
      setMyVote(null);
      setVoteChecked(true);
      return;
    }
    // Resolved through the member's key migrations; NotFound = not voted.
    const v = await getForumPollVote(postId, address).then((r) => r.vote).catch(() => null);
    setMyVote(v && v.voter ? v : null);
    setVoteChecked(true);
  }, [postId, address, onPoll]);

  useEffect(() => deferEffect(() => { load(); }), [load, refreshKey]);

  useEffect(() => deferEffect(() => {
    if (!showVotes || !poll || poll.secret_ballot) return;
    let live = true;
    getForumPollVotes(postId, { limit: "200" })
      .then((r) => { if (live) setVotes(r.votes || []); })
      .catch(() => { if (live) setVotes([]); });
    return () => { live = false; };
  }), [showVotes, poll, postId]);

  if (!poll) return null;

  const options = poll.options || [];
  const tallies = options.map((_, i) => Number(poll.tallies?.[i] ?? 0));
  const total = Number(poll.total_votes ?? tallies.reduce((a, b) => a + b, 0));
  const minLevel = poll.min_trust_level ?? 0;
  const isOpen = poll.status === ForumPollStatus.OPEN && Number(poll.deadline) * 1000 >= now;
  const isCreator = isMine(poll.creator);
  // rank is -1 for a non-member and null while loading.
  const inAudience = rank !== null && rank >= minLevel;
  const votable = isOpen && rootActive;
  const canVote =
    votable &&
    inAudience &&
    (poll.secret_ballot ? canActAnonymously && !votedSecretly : voteChecked && !myVote);
  const remaining = isOpen ? timeRemaining(poll.deadline, now) : null;
  const myOption = myVote ? Number(myVote.option ?? 0) : null;

  const vote = (option: number) =>
    tx.run(
      `vote-${option}`,
      async () => {
        if (poll.secret_ballot) {
          // The proof must name exactly the poll's level: proving a higher
          // one would tell everyone more than the poll asks, so the chain
          // refuses any other value.
          await submitAnonymously(
            ForumMsgTypeUrls.VotePoll,
            (shieldAddress) => ({ voter: shieldAddress, postId: BigInt(postId), option: BigInt(option) }),
            minLevel,
          );
          setVotedSecretly(true);
        } else {
          await signAndBroadcast([
            {
              typeUrl: ForumMsgTypeUrls.VotePoll,
              value: { voter: address, postId: BigInt(postId), option: BigInt(option) },
            },
          ]);
        }
        await load();
      },
      (raw) => `Vote failed: ${raw}`,
    );

  const cancel = () =>
    tx.run(
      "cancel",
      async () => {
        await signAndBroadcast([
          { typeUrl: ForumMsgTypeUrls.CancelPoll, value: { creator: address, postId: BigInt(postId) } },
        ]);
        await load();
      },
      (raw) => `Cancelling the poll failed: ${raw}`,
    );

  return (
    <section className={`rounded-xl border border-indigo-800/40 bg-indigo-950/20 p-4 ${className}`}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-zinc-100">Poll</span>
        {isOpen ? (
          <span className="rounded bg-blue-900/30 px-2 py-0.5 text-xs text-blue-400">Open</span>
        ) : poll.status === ForumPollStatus.CANCELLED ? (
          <span className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-500">Cancelled</span>
        ) : (
          <span className="rounded bg-emerald-900/30 px-2 py-0.5 text-xs text-emerald-400">Closed</span>
        )}
        {poll.secret_ballot && (
          <span className="rounded bg-violet-900/30 px-1.5 py-0.5 text-[10px] font-medium text-violet-300">
            Secret ballot
          </span>
        )}
        <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
          {POLL_AUDIENCE_LABELS[minLevel] ?? `Trust level ${minLevel}+`}
        </span>
        {remaining && <span className="text-xs font-medium text-blue-400">{remaining}</span>}
      </div>

      <div className="space-y-2">
        {options.map((opt, i) => {
          const pct = total > 0 ? (tallies[i] / total) * 100 : 0;
          const mine = myOption === i;
          return (
            <div key={i}>
              <div className="mb-1 flex items-center justify-between gap-3 text-xs">
                <span className={mine ? "font-medium text-indigo-300" : "text-zinc-300"}>
                  {/* Options come back empty while the root is hidden. */}
                  {opt || <span className="italic text-zinc-500">Option {i + 1}</span>}
                  {mine && <span className="ml-1.5 text-[10px] text-indigo-400">your vote</span>}
                </span>
                <span className="shrink-0 text-zinc-500">
                  {tallies[i]} {total > 0 && <span className="text-zinc-600">({pct.toFixed(0)}%)</span>}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-800">
                  <div className="h-full bg-indigo-500 transition-all" style={{ width: `${pct}%` }} />
                </div>
                {canVote && (
                  <button
                    type="button"
                    onClick={() => vote(i)}
                    disabled={tx.busy}
                    className="shrink-0 rounded-lg border border-indigo-700/50 px-2.5 py-0.5 text-xs text-indigo-300 transition-colors hover:border-indigo-500 hover:bg-indigo-900/20 disabled:opacity-50"
                  >
                    {tx.pending === `vote-${i}` ? "Voting..." : "Vote"}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-500">
        <span>
          {total} {total === 1 ? "vote" : "votes"}
        </span>
        <span>
          Opened by <NameOrAddress address={poll.creator} />
        </span>
        {isOpen ? (
          <span>Closes {formatTime(poll.deadline)}</span>
        ) : poll.closed_at && poll.closed_at !== "0" ? (
          <span>
            {poll.status === ForumPollStatus.CANCELLED ? "Cancelled" : "Closed"} {formatTime(poll.closed_at)}
          </span>
        ) : null}
        {!poll.secret_ballot && total > 0 && (
          <button type="button" onClick={() => setShowVotes(!showVotes)} className="text-zinc-500 hover:text-zinc-300">
            {showVotes ? "Hide votes" : "Show votes"}
          </button>
        )}
      </div>

      <p className="mt-2 text-xs text-zinc-600">
        Non-binding. One member, one vote, and a vote is final.
        {poll.secret_ballot
          ? " Only the tallies are recorded, never who voted."
          : " Votes are public."}
      </p>

      {showVotes && votes && votes.length > 0 && (
        <div className="mt-3 space-y-1 border-t border-zinc-800 pt-3">
          {votes.map((v) => (
            <div key={v.voter} className="flex items-center gap-2 text-xs">
              <NameOrAddress address={v.voter} className="text-zinc-300" />
              <span className="text-zinc-500">{options[Number(v.option ?? 0)] || "?"}</span>
            </div>
          ))}
        </div>
      )}

      {isOpen && !rootActive && (
        <p className="mt-3 text-xs text-zinc-500">
          Voting is paused while this spark is hidden. The deadline does not move.
        </p>
      )}
      {votable && !!address && rank !== null && !inAudience && (
        <p className="mt-3 text-xs text-zinc-500">
          {rank < 0
            ? "Only members vote on polls."
            : `This poll is for ${(POLL_AUDIENCE_LABELS[minLevel] ?? "a higher trust level").toLowerCase()}.`}
        </p>
      )}
      {votable && inAudience && poll.secret_ballot && votedSecretly && (
        <p className="mt-3 text-xs text-emerald-400">Your secret vote was sent.</p>
      )}
      {votable && inAudience && poll.secret_ballot && !votedSecretly && canActAnonymously && (
        <p className="mt-3 text-xs text-zinc-500">
          Your vote is sent with your anonymous identity and can be cast once.
          {minLevel >= 3 ? " Few members hold this trust level, so the group you hide in is small." : ""}
        </p>
      )}
      {votable && inAudience && poll.secret_ballot && !canActAnonymously && shield.status !== "loading" && (
        <p className="mt-3 text-xs text-zinc-500">
          {"Secret polls are voted with your anonymous identity. "}
          {shield.status === "pending" ? (
            `Yours activates at epoch ${shield.activatesAtEpoch ?? "?"}.`
          ) : (
            <>
              Set one up on the{" "}
              <Link href="/permissions" className="text-indigo-400 hover:text-indigo-300">
                Permissions page
              </Link>
              .
            </>
          )}
        </p>
      )}
      {anonPhase && <p className="mt-2 text-xs text-zinc-400">{SHIELD_PHASE_LABELS[anonPhase]}</p>}

      {isOpen && isCreator && total === 0 && (
        <div className="mt-3 border-t border-zinc-800 pt-3">
          <button
            type="button"
            onClick={cancel}
            disabled={tx.busy}
            className="rounded-lg border border-zinc-700 px-3 py-1 text-xs text-zinc-400 transition-colors hover:border-zinc-500 hover:text-zinc-200 disabled:opacity-50"
          >
            {tx.pending === "cancel" ? "Cancelling..." : "Cancel poll"}
          </button>
          <span className="ml-2 text-xs text-zinc-600">
            Possible until the first vote. The spark stays and can be edited again.
          </span>
        </div>
      )}

      <ActionBanner message={tx.error} onDismiss={tx.clearError} className="mt-3" />
    </section>
  );
}
