"use client";

import { useState } from "react";
import { useWallet } from "@/contexts/WalletContext";
import { useIsRepMember } from "@/hooks/useIsRepMember";
import { useTxAction } from "@/hooks/useTxAction";
import { ForumMsgTypeUrls } from "@/lib/tx";
import { sameSubjects } from "@/lib/subjects";
import ActionBanner from "@/components/ActionBanner";
import SubjectPicker, { SubjectChips } from "@/components/forum/SubjectPicker";

interface ThreadSubjectsProps {
  /** The thread root. */
  postId: string;
  subjects: string[];
  /** Set when the author changed the subjects after opening the thread. */
  updatedAt?: string;
  /** The viewer is the thread's author and the thread is active. */
  canEdit: boolean;
  /** Why the chain would refuse a change right now (an open or voted poll),
   * or null. */
  lockedReason?: string | null;
  onChanged: () => void;
  className?: string;
}

/**
 * What a thread is about (chain x-forum-spec §19), with the author's editor.
 * MsgSetThreadSubjects replaces the whole list; an empty list clears it. The
 * chain checks each added subject exists and is visible, and only an active
 * member may add one (anyone may take subjects off their own thread).
 */
export default function ThreadSubjects({
  postId,
  subjects,
  updatedAt,
  canEdit,
  lockedReason,
  onChanged,
  className = "",
}: ThreadSubjectsProps) {
  const { address, signAndBroadcast } = useWallet();
  const isMember = useIsRepMember(address);
  const tx = useTxAction();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string[]>(subjects);

  const repointed = !!updatedAt && updatedAt !== "0";
  const unchanged = sameSubjects(draft, subjects);
  const adds = draft.some((s) => !subjects.includes(s));
  // Nothing to show and nothing the viewer could do.
  if (subjects.length === 0 && !canEdit) return null;

  const save = () =>
    tx.run(
      "subjects",
      async () => {
        await signAndBroadcast([
          {
            typeUrl: ForumMsgTypeUrls.SetThreadSubjects,
            value: { creator: address, postId: BigInt(postId), subjects: draft },
          },
        ]);
        setEditing(false);
        onChanged();
      },
      (raw) => `Updating what this spark is about failed: ${raw}`,
    );

  return (
    <div className={className}>
      {!editing ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
          {subjects.length > 0 && <span>About</span>}
          <SubjectChips subjects={subjects} />
          {repointed && subjects.length > 0 && (
            <span title="The author changed what this spark is about after opening it">changed later</span>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => { setDraft(subjects); setEditing(true); }}
              disabled={!!lockedReason}
              title={lockedReason || "Say what this spark is about, so it is listed in that content's discussions"}
              className="text-zinc-400 transition-colors hover:text-indigo-400 disabled:opacity-50"
            >
              {subjects.length > 0 ? "Change" : "Link to content"}
            </button>
          )}
        </div>
      ) : (
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
          <div className="mb-2 text-xs font-medium text-zinc-300">What this spark is about</div>
          <SubjectPicker value={draft} onChange={setDraft} disabled={tx.busy} />
          {adds && isMember === false && (
            <p className="mt-2 text-xs text-amber-400">Only members can add a subject. You can still remove one.</p>
          )}
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={save}
              disabled={tx.busy || unchanged || (adds && isMember === false)}
              className="rounded-lg border border-indigo-700/50 px-3 py-1.5 text-xs text-indigo-300 transition-colors hover:border-indigo-500 disabled:opacity-50"
            >
              {tx.pending === "subjects" ? "Saving..." : "Save"}
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="text-xs text-zinc-500 hover:text-zinc-300"
            >
              Cancel
            </button>
          </div>
          <ActionBanner message={tx.error} onDismiss={tx.clearError} className="mt-3" />
        </div>
      )}
    </div>
  );
}
