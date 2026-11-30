"use client";

import Link from "next/link";
import type { CopyState } from "@/hooks/useStorageCopy";
import { COPY_STEPS, USUAL_CONFIRMATIONS, requestHref } from "@/lib/storageCopy";
import { CLOSED_REASON_LABELS, requestId } from "@/types/storage";

/**
 * Where a permanent copy has got to, as the steps it goes through with the
 * current one marked. While the upload waits for confirmations on Arweave it
 * shows how many it has. `link` adds a link to the request's page.
 */
export default function CopyProgress({ state, link = false }: { state: CopyState; link?: boolean }) {
  const { copy, stage, upload } = state;
  if (copy === undefined) return <p className="text-xs text-zinc-500">Looking for the copy request…</p>;
  if (!copy || !stage) return <p className="text-xs text-zinc-500">No permanent copy has been requested for this file yet.</p>;
  const r = copy.request;
  const more = link && (
    <Link href={requestHref(r)} className="text-indigo-300 underline">
      Copy request #{requestId(r)}
    </Link>
  );
  if (stage.key === "failed") {
    return (
      <p className="text-xs text-amber-300">
        The permanent copy was not made
        {r.closed_reason && CLOSED_REASON_LABELS[r.closed_reason] ? `: ${CLOSED_REASON_LABELS[r.closed_reason].toLowerCase()}` : ""}. {more}
      </p>
    );
  }
  const at = COPY_STEPS.findIndex((s) => s.key === stage.key);
  return (
    <div className="space-y-1.5">
      <ol className="space-y-1 text-xs">
        {COPY_STEPS.map((s, i) => {
          const done = i < at || stage.key === "copied";
          const now = i === at && stage.key !== "copied";
          return (
            <li key={s.key} className={`flex flex-wrap items-baseline gap-x-2 ${done ? "text-emerald-300" : now ? "text-amber-200" : "text-zinc-600"}`}>
              <span aria-hidden className="w-3 shrink-0 text-center">{done ? "✓" : now ? "•" : "·"}</span>
              <span>{s.label}</span>
              {now && s.key === "confirming" && (
                <span className="text-zinc-400">
                  {upload && upload.confirmations > 0
                    ? `${Math.min(upload.confirmations, USUAL_CONFIRMATIONS)} of ${USUAL_CONFIRMATIONS} confirmations`
                    : "waiting for the first confirmation"}
                </span>
              )}
              {now && s.usual && <span className="text-zinc-500">usually {s.usual}</span>}
            </li>
          );
        })}
      </ol>
      {more && <p className="text-xs text-zinc-500">{more}</p>}
    </div>
  );
}
