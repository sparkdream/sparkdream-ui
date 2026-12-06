"use client";

import { useEffect, useState } from "react";
import { useWallet } from "@/contexts/WalletContext";
import { useChainConfig } from "@/contexts/ChainConfigContext";
import { useIsRepMember } from "@/hooks/useIsRepMember";
import { useTrustRank } from "@/hooks/useTrustRank";
import { getForumParams } from "@/lib/api";
import SubjectPicker from "@/components/forum/SubjectPicker";
import { POLL_AUDIENCE_LABELS } from "@/components/forum/ThreadPoll";
import {
  FORUM_POLL_MAX_OPTIONS,
  FORUM_POLL_MIN_OPTIONS,
  FORUM_POLL_OPTION_MAX_BYTES,
} from "@/types/forum";
import { useEphemeralTtl, formatTtl } from "@/hooks/useEphemeralTtl";
import { ForumMsgTypeUrls } from "@/lib/tx";
import { buildCreateTagMsgs, useCanCreateTags, useTagRegistry } from "@/lib/tags";
import { parseDreamToUdream } from "@/lib/utils";
import TagPicker from "@/components/contribute/TagPicker";
import NumberInput from "@/components/NumberInput";
import ActionBanner from "@/components/ActionBanner";
import { useTxAction } from "@/hooks/useTxAction";
import { useDreamDenom } from "@/hooks/useDreamDenom";
import AnonymousToggle from "@/components/AnonymousToggle";
import { SHIELD_PHASE_LABELS, useAnonymousSubmit } from "@/hooks/useShieldIdentity";
import ContentLicenseNotice from "@/components/license/ContentLicenseNotice";
import MediaWriteNotice from "@/components/MediaWriteNotice";
import { useMediaGate } from "@/hooks/useMediaGate";
import { labelBody } from "@/lib/mediaLabels";
import { describeTxError } from "@/lib/errors";
import { ContentType, CONTENT_TYPE_INFO } from "@/types/blog";

// MsgCreatePost.content_type (sparkdream.common.v1.ContentType). The forum
// composer offers the types a spark is rendered as: plain text, Markdown or
// HTML (RichBody).
const FORUM_CONTENT_TYPES = [ContentType.TEXT, ContentType.MARKDOWN, ContentType.HTML];

// The tags a reply inherits from its thread. The chain rejects a post naming a
// tag that is no longer in the registry, so once the registry has loaded, drop
// any it doesn't list. A full page (200) may be truncated, so trust it only
// when it came back short.
function replyTags(inherited: string[] | undefined, registry: string[]): string[] {
  const tags = inherited ?? [];
  if (registry.length === 0 || registry.length >= 200) return tags;
  const known = new Set(registry);
  return tags.filter((t) => known.has(t));
}

// How long a member poll stays open. The chain takes any duration from one
// hour to 30 days, fixed at opening; these cover the usual cases.
const POLL_DURATIONS = [
  { seconds: 3600, label: "1 hour" },
  { seconds: 6 * 3600, label: "6 hours" },
  { seconds: 86400, label: "1 day" },
  { seconds: 3 * 86400, label: "3 days" },
  { seconds: 7 * 86400, label: "7 days" },
  { seconds: 14 * 86400, label: "14 days" },
  { seconds: 30 * 86400, label: "30 days" },
];
// A secret poll may not outlast the network's anonymous action window
// (x/rep MaxAnonymousActionWindow, compiled per network): 7 days on mainnet,
// 24 hours on testnet, 6 hours on devnet. An unknown chain gets the mainnet
// value and the chain refuses anything longer.
function secretPollMaxSeconds(chainId: string): number {
  if (chainId.startsWith("sparkdream-dev")) return 6 * 3600;
  if (chainId.startsWith("sparkdream-test")) return 86400;
  return 7 * 86400;
}

function durationLabel(seconds: number): string {
  return POLL_DURATIONS.find((d) => d.seconds === seconds)?.label ?? `${Math.round(seconds / 3600)} hours`;
}
// poll_min_trust_level when the params have not loaded: ESTABLISHED.
const DEFAULT_POLL_MIN_TRUST_LEVEL = 2;

const utf8Length = (s: string) => new TextEncoder().encode(s).length;

// Why the chain would refuse these options (x-forum-spec §18.4), or null.
// Options are always shown, so they are plain text: 1 to 100 bytes, distinct,
// no surrounding whitespace or control characters.
function pollOptionsError(options: string[]): string | null {
  if (options.length < FORUM_POLL_MIN_OPTIONS) return `A poll needs at least ${FORUM_POLL_MIN_OPTIONS} options.`;
  if (options.some((o) => o.length === 0)) return "Fill in every option or remove the empty ones.";
  if (options.some((o) => utf8Length(o) > FORUM_POLL_OPTION_MAX_BYTES)) {
    return `Each option is at most ${FORUM_POLL_OPTION_MAX_BYTES} bytes.`;
  }
  if (options.some((o) => /[\u0000-\u001f\u007f]/.test(o))) return "Options are a single line of plain text.";
  if (new Set(options).size !== options.length) return "Each option must be different.";
  return null;
}

interface CreatePostFormProps {
  mode: "thread" | "reply";
  categoryId: string;
  parentId?: string;
  rootId?: string;
  // Reply mode: the thread's tags, copied onto the reply. Replies have no tag
  // picker, and the chain only lets members back (conviction-stake) a tagged
  // post, so an untagged reply could never be backed.
  inheritedTags?: string[];
  // Thread mode: content references the new spark starts out about (a
  // "Start a discussion" link from that content's page).
  initialSubjects?: string[];
  onCreated: () => void;
  onCancel: () => void;
}

export default function CreatePostForm({
  mode,
  categoryId,
  parentId,
  inheritedTags,
  initialSubjects,
  onCreated,
  onCancel,
}: CreatePostFormProps) {
  const dream = useDreamDenom();
  const { address, signAndBroadcast } = useWallet();
  const isMember = useIsRepMember(address);
  const { ttl: ephemeralTtl } = useEphemeralTtl("forum");
  const showEphemeralHint = isMember === false && ephemeralTtl !== null;

  const [content, setContent] = useState("");
  const [contentType, setContentType] = useState<number>(ContentType.TEXT);
  const [tags, setTags] = useState<string[]>([]);
  const [authorBond, setAuthorBond] = useState("");
  const { busy: submitting, error: submitError, clearError, setError, run } = useTxAction();
  const [anonymous, setAnonymous] = useState(false);
  const { submit: submitAnonymously, phase: anonPhase, shield } = useAnonymousSubmit();

  // What the thread is about (x-forum-spec §19): thread roots only, active
  // members only.
  const [subjects, setSubjects] = useState<string[]>(initialSubjects ?? []);

  // Member poll (x-forum-spec §18): MsgOpenPoll creates the thread and its
  // poll in one message. The opener is public and must be an active member at
  // poll_min_trust_level; a poll thread carries no author bond.
  const rank = useTrustRank(address);
  const [pollMinTrust, setPollMinTrust] = useState(DEFAULT_POLL_MIN_TRUST_LEVEL);
  useEffect(() => {
    if (mode !== "thread") return;
    let live = true;
    getForumParams()
      .then((r) => { if (live) setPollMinTrust(r.params.poll_min_trust_level ?? 0); })
      .catch(() => { /* keep the default */ });
    return () => { live = false; };
  }, [mode]);
  const canOpenPoll = mode === "thread" && rank !== null && rank >= pollMinTrust;
  const [withPoll, setWithPoll] = useState(false);
  const [pollOptions, setPollOptions] = useState<string[]>(["", ""]);
  const [pollDuration, setPollDuration] = useState(3 * 86400);
  const [pollAudience, setPollAudience] = useState(0);
  const [pollSecret, setPollSecret] = useState(false);
  const isPoll = mode === "thread" && withPoll && canOpenPoll;
  const pollError = isPoll ? pollOptionsError(pollOptions.map((o) => o.trim())) : null;
  const { config } = useChainConfig();
  const secretMax = secretPollMaxSeconds(config.chainId);
  const pollDurations = pollSecret
    ? POLL_DURATIONS.filter((d) => d.seconds <= secretMax)
    : POLL_DURATIONS;

  const { tags: availableTags, loading: loadingTags, refresh: refreshTags } = useTagRegistry();
  const canCreateTags = useCanCreateTags(address);

  // A thread needs a tag so members can back it with a conviction stake. Only
  // waive that when there is no tag the author could pick or create.
  const tagRequired = mode === "thread" && (canCreateTags || availableTags.length > 0);
  const missingTag = tagRequired && tags.length === 0;

  // Media rules (docs/content-scanning.md §9): a data URI in the text makes
  // this a media write, gated on trust level or an author bond at creation.
  const mediaFlags = labelBody(contentType, content.trim());
  const mediaGate = useMediaGate({
    module: "forum",
    flags: mediaFlags,
    address,
    anonymous: anonymous && !isPoll,
    authorBond: isMember === true && !isPoll ? parseDreamToUdream(authorBond) : null,
    bondAllowed: !isPoll,
  });

  const handleSubmit = async () => {
    if (!address || !content.trim() || missingTag) return;
    if (pollError) {
      setError(pollError);
      return;
    }
    if (mediaGate.blockReason) {
      setError(mediaGate.blockReason);
      return;
    }
    await run("submit", async () => {
      const value: Record<string, unknown> = {
        creator: address,
        categoryId: BigInt(categoryId),
        content: content.trim(),
        parentId: mode === "reply" ? BigInt(parentId || "0") : BigInt(0),
        tags: mode === "reply" ? replyTags(inheritedTags, availableTags) : tags,
        contentType,
      };
      // Bonds lock the member's DREAM, so gate on confirmed membership like
      // the blog ReplyForm does (a stale value typed while isMember was
      // loading must not tank the whole tx).
      const bondUdream = parseDreamToUdream(authorBond);
      if (isMember === true && bondUdream && bondUdream !== "0") {
        value.authorBond = bondUdream;
      }
      const tagMsgs =
        mode === "thread" ? buildCreateTagMsgs(address, tags, availableTags) : [];
      // Subjects go on thread roots from active members only; the chain
      // refuses them from anyone else.
      const threadSubjects = mode === "thread" && isMember === true ? subjects : [];
      if (threadSubjects.length > 0) value.subjects = threadSubjects;
      if (isPoll) {
        await signAndBroadcast([
          ...tagMsgs,
          {
            typeUrl: ForumMsgTypeUrls.OpenPoll,
            value: {
              creator: address,
              categoryId: BigInt(categoryId),
              content: content.trim(),
              tags,
              contentType,
              options: pollOptions.map((o) => o.trim()),
              durationSeconds: BigInt(pollDuration),
              minTrustLevel: pollAudience,
              secretBallot: pollSecret,
              subjects: threadSubjects,
            },
          },
        ]);
      } else if (anonymous) {
        // One message, signed by the shield module: no new tags alongside it,
        // and no bond (it would lock the shield's DREAM).
        if (tagMsgs.length > 0) {
          throw new Error("New tags can't be created anonymously. Pick existing tags or send without them.");
        }
        delete value.authorBond;
        await submitAnonymously(ForumMsgTypeUrls.CreatePost, (shieldAddress) => ({ ...value, creator: shieldAddress }));
      } else {
        await signAndBroadcast([
          ...tagMsgs,
          { typeUrl: ForumMsgTypeUrls.CreatePost, value },
        ]);
      }
      if (tagMsgs.length > 0) refreshTags();
      setContent("");
      setTags([]);
      setAuthorBond("");
      setSubjects([]);
      setWithPoll(false);
      setPollOptions(["", ""]);
      onCreated();
    }, (raw) => describeTxError(raw, { dreamDenom: dream }) || "Failed to send spark");
  };

  return (
    <div className="sd-hull-tile rounded-xl p-4">
      <h3 className="mb-3 text-sm font-semibold text-white">
        {mode === "thread" ? "New spark" : "Reply"}
      </h3>
      <div className="space-y-3">
        {showEphemeralHint && ephemeralTtl !== null && (
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 text-sm text-zinc-500">
            Heads up: as a non-member, your {mode === "thread" ? "spark" : "reply"} is ephemeral and expires in {formatTtl(ephemeralTtl)}. Once a member replies in the thread, it becomes permanent.
          </div>
        )}
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder={mode === "thread" ? "What's on your mind?" : "Write a reply..."}
          rows={mode === "thread" ? 5 : 3}
          className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 focus:border-zinc-600 focus:outline-none"
        />
        <div>
          <label htmlFor={`forumContentType-${mode}`} className="mb-1 block text-sm text-zinc-400">
            Content type
          </label>
          <select
            id={`forumContentType-${mode}`}
            value={contentType}
            onChange={(e) => setContentType(Number(e.target.value))}
            className="sd-select w-full"
          >
            {FORUM_CONTENT_TYPES.map((val) => (
              <option key={val} value={val}>
                {CONTENT_TYPE_INFO[val].label}
              </option>
            ))}
          </select>
        </div>
        {mode === "thread" && (
          <div>
            <label className="mb-1 block text-sm text-zinc-400">Tags</label>
            <TagPicker
              options={availableTags}
              value={tags}
              onChange={setTags}
              placeholder={canCreateTags ? "Select or create tags..." : "Select tags..."}
              loading={loadingTags}
              allowCreate={canCreateTags}
            />
            {tagRequired && (
              <p className="mt-1 text-xs text-zinc-600">
                Pick at least one. Tags let members back your spark with {dream}.
              </p>
            )}
            {canCreateTags && (
              <p className="mt-1 text-xs text-zinc-600">
                New tags burn a small {dream} fee per tag and are added to the shared registry.
              </p>
            )}
          </div>
        )}
        {mode === "thread" && isMember === true && (
          <div>
            <label className="mb-1 block text-sm text-zinc-400">About</label>
            <SubjectPicker value={subjects} onChange={setSubjects} disabled={submitting} />
          </div>
        )}
        {canOpenPoll && (
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
            <label className="flex items-center gap-2 text-sm text-zinc-300">
              <input
                type="checkbox"
                checked={withPoll}
                onChange={(e) => setWithPoll(e.target.checked)}
                className="h-4 w-4 rounded border-zinc-600 bg-zinc-800"
              />
              Attach a poll
            </label>
            <p className="mt-1 text-xs text-zinc-600">
              A non-binding, single-choice question for members. Your spark is the question and the replies are the
              discussion. Nothing is paid or executed.
            </p>
            {withPoll && (
              <div className="mt-3 space-y-3">
                <div className="space-y-2">
                  {pollOptions.map((opt, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={opt}
                        onChange={(e) => setPollOptions(pollOptions.map((o, j) => (j === i ? e.target.value : o)))}
                        placeholder={`Option ${i + 1}`}
                        aria-label={`Option ${i + 1}`}
                        className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-1.5 text-sm text-zinc-200 placeholder-zinc-500 focus:border-zinc-600 focus:outline-none"
                      />
                      {pollOptions.length > FORUM_POLL_MIN_OPTIONS && (
                        <button
                          type="button"
                          onClick={() => setPollOptions(pollOptions.filter((_, j) => j !== i))}
                          aria-label={`Remove option ${i + 1}`}
                          className="text-xs text-zinc-500 hover:text-zinc-300"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  ))}
                  {pollOptions.length < FORUM_POLL_MAX_OPTIONS && (
                    <button
                      type="button"
                      onClick={() => setPollOptions([...pollOptions, ""])}
                      className="text-xs text-indigo-400 hover:text-indigo-300"
                    >
                      Add an option
                    </button>
                  )}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="pollDuration" className="mb-1 block text-xs text-zinc-400">
                      Open for
                    </label>
                    <select
                      id="pollDuration"
                      value={pollDuration}
                      onChange={(e) => setPollDuration(Number(e.target.value))}
                      className="sd-select w-full"
                    >
                      {pollDurations.map((d) => (
                        <option key={d.seconds} value={d.seconds}>{d.label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="pollAudience" className="mb-1 block text-xs text-zinc-400">
                      Who can vote
                    </label>
                    <select
                      id="pollAudience"
                      value={pollAudience}
                      onChange={(e) => setPollAudience(Number(e.target.value))}
                      className="sd-select w-full"
                    >
                      {POLL_AUDIENCE_LABELS.map((label, level) => (
                        <option key={level} value={level}>{label}</option>
                      ))}
                    </select>
                  </div>
                </div>
                {rank !== null && pollAudience > rank && (
                  <p className="text-xs text-amber-400">
                    This audience is above your own trust level, so you will not be able to vote.
                  </p>
                )}
                <label className="flex items-center gap-2 text-sm text-zinc-300">
                  <input
                    type="checkbox"
                    checked={pollSecret}
                    onChange={(e) => {
                      setPollSecret(e.target.checked);
                      if (e.target.checked && pollDuration > secretMax) {
                        setPollDuration(secretMax);
                      }
                    }}
                    className="h-4 w-4 rounded border-zinc-600 bg-zinc-800"
                  />
                  Secret ballot
                </label>
                <p className="text-xs text-zinc-600">
                  {pollSecret
                    ? `Members vote with their anonymous identity and only the tallies are recorded. A secret poll on this network runs ${durationLabel(secretMax)} at most.`
                    : "Votes are public: everyone can see who chose what."}
                  {" "}The deadline is fixed once the poll opens. You cannot edit the spark while the poll is open
                  or after it has votes, and you can cancel it only before the first vote.
                </p>
                {pollError && <p className="text-xs text-amber-400">{pollError}</p>}
              </div>
            )}
          </div>
        )}
        {isMember === true && !anonymous && !isPoll && (
          <div>
            <label htmlFor="forumAuthorBond" className="mb-1 block text-sm text-zinc-400">
              Author bond ({dream})
            </label>
            <NumberInput
              id="forumAuthorBond"
              min="0"
              value={authorBond}
              onChange={(e) => setAuthorBond(e.target.value)}
              placeholder="0"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 focus:border-zinc-600 focus:outline-none"
            />
            <p className="mt-1 text-xs text-zinc-600">
              Optional {dream} to lock behind this {mode === "thread" ? "spark" : "reply"}. It signals
              conviction, is slashed if the content is moderated, and makes it challengeable.
            </p>
          </div>
        )}
        {!isPoll && <AnonymousToggle
          typeUrl={ForumMsgTypeUrls.CreatePost}
          checked={anonymous}
          onChange={setAnonymous}
          shield={shield}
          label={mode === "thread" ? "Send anonymously" : "Reply anonymously"}
          note="Anonymous posts can't create new tags or carry an author bond. You can send one anonymous spark or reply per epoch (a few minutes)."
        />}
        <MediaWriteNotice flags={mediaFlags} gate={mediaGate} noun={mode === "thread" ? "spark" : "reply"} />
        <ContentLicenseNotice what="Your post" />
        <ActionBanner message={submitError} onDismiss={clearError} />
        <div className="flex gap-2">
          <button
            onClick={handleSubmit}
            disabled={!content.trim() || missingTag || submitting || !!mediaGate.blockReason || !!pollError}
            className="sd-btn-ember px-4 py-2"
          >
            {anonPhase
              ? SHIELD_PHASE_LABELS[anonPhase]
              : submitting
                ? "Sending..."
                : isPoll
                  ? "Open poll"
                  : `${mode === "thread" ? "Send spark" : "Send reply"}${anonymous ? " anonymously" : ""}`}
          </button>
          <button
            onClick={onCancel}
            className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-400 transition-colors hover:text-zinc-200"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
