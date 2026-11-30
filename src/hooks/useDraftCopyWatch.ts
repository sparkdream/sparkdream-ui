"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { draftHref, draftKey, listDrafts, parseDraft, subscribeDrafts, waitingCopies } from "@/lib/dreamDraft";
import { copyFailed, copyMade, findCopyRequest } from "@/lib/storageCopy";

// A dream that waits for its permanent copies is published by its author
// half an hour or so after it was written, and nobody watches a page that
// long. This follows the draft kept in this browser from wherever the member
// is on the site and says when every copy it waits for exists.

const POLL_MS = 30_000;
const NOTIFIED_PREFIX = "dream-draft-notified|";

/** Tell the member once per set of copies, if they asked to be told. */
function notifyReady(owner: string, hashes: string[]): void {
  const mark = hashes.join(",");
  try {
    if (localStorage.getItem(NOTIFIED_PREFIX + owner) === mark) return;
    localStorage.setItem(NOTIFIED_PREFIX + owner, mark);
  } catch {
    return;
  }
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  try {
    new Notification("Your dream is ready to publish", {
      body: "Its permanent copy has been made. Open Spark Dream to publish it.",
      tag: "dream-draft-ready",
    });
  } catch {
    // Some browsers only allow notifications from a service worker: the
    // header's notice still says it.
  }
}

export interface DraftCopyWatch {
  state: "none" | "waiting" | "ready";
  /** The form that keeps the draft. */
  href: string;
}

const NONE: DraftCopyWatch = { state: "none", href: "" };
const SEP = "\u0000";

/**
 * Whether a dream this member is writing, or an edit of one, waits for
 * permanent copies, and whether they have all been made. The first such
 * draft is the one reported.
 */
export function useDraftCopyWatch(chainId: string, address: string | null | undefined): DraftCopyWatch {
  // One string for every draft of the member, so the store's snapshot is stable.
  const snapshot = useSyncExternalStore(
    subscribeDrafts,
    () => (address ? listDrafts(chainId, address).map((d) => `${d.scope}${SEP}${d.raw}`).join(`${SEP}${SEP}`) : ""),
    () => ""
  );
  let scope = "";
  let hashes: string[] = [];
  for (const part of snapshot ? snapshot.split(`${SEP}${SEP}`) : []) {
    const at = part.indexOf(SEP);
    const draft = at < 0 ? null : parseDraft(part.slice(at + 1));
    const waiting = draft ? waitingCopies(draft) : [];
    if (waiting.length > 0) {
      scope = part.slice(0, at);
      hashes = waiting.map((c) => c.sha256).sort();
      break;
    }
  }
  const watched = hashes.join(",");
  const owner = address ? `${draftKey(chainId, address, scope)}` : "";
  const [made, setMade] = useState<{ watched: string; ready: boolean } | null>(null);

  useEffect(() => {
    if (!watched || !owner) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const list = watched.split(",");
    const run = async () => {
      const found = await Promise.all(list.map((h) => findCopyRequest(h).catch(() => null)));
      if (!live) return;
      // A copy that failed no longer holds the dream back: the form says what to do.
      const over = found.every((c) => copyMade(c?.request) || copyFailed(c?.request));
      setMade({ watched, ready: over });
      if (over && found.some((c) => copyMade(c?.request))) notifyReady(owner, list);
      if (!over) timer = setTimeout(run, POLL_MS);
    };
    void run();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [watched, owner]);

  if (!watched) return NONE;
  return { state: made && made.watched === watched && made.ready ? "ready" : "waiting", href: draftHref(scope) };
}
