// The dream a member is writing, kept in this browser.
//
// A dream that waits for its images' permanent copies stays unpublished for
// half an hour or more, so what was written has to survive a closed tab. The
// draft is kept in localStorage, on this device only: one per chain and
// member. Nothing here is sent anywhere, and nothing else trusts it.

import { bodyCopyLinks } from "@/lib/contentScan/bodyImages";

/** A permanent copy asked for (or to be asked for) while writing. */
export interface DraftCopy {
  /** The copied file's hash: what its request is found by. */
  sha256: string;
  backend: string;
  /** The image the dream shows. */
  displayUrl: string;
  /** Where the copied file is fetched from until the copy exists. */
  sourceUrl: string;
  sizeBytes: number;
  contentType: string;
  /** "wait": publish once the copy exists. "now": publish, copy in the background. */
  mode: "wait" | "now";
  /** A request still to be sent, with the dream: the most to pay for it. Absent once a request exists. */
  maxFee?: string;
}

export interface DreamDraft {
  title: string;
  body: string;
  contentType: number;
  tags: string[];
  minReplyTrustLevel: number;
  authorBond: string;
  /** Kept by an edit of a published dream, which can switch replies. */
  repliesEnabled?: boolean;
  copies: DraftCopy[];
  /** ms since the epoch. */
  savedAt: number;
}

const PREFIX = "dream-draft|";
const HEX64 = /^[0-9a-f]{64}$/;

/**
 * Where a draft is kept. `scope` is "" for the new dream a member is
 * writing, or `edit|<post id>` for an unsaved edit of a published one.
 */
export function draftKey(chainId: string, address: string, scope = ""): string {
  return `${PREFIX}${chainId}|${address}${scope ? `|${scope}` : ""}`;
}

/** The scope of an unsaved edit of a published dream. */
export function editScope(postId: string): string {
  return `edit|${postId}`;
}

/** Where a draft is opened again: the form that keeps it. */
export function draftHref(scope: string): string {
  const id = /^edit\|(\d+)$/.exec(scope)?.[1];
  return id ? `/imaginarium/${id}/edit` : "/imaginarium?write=1";
}

/** Every draft of this member kept here, with its scope. */
export function listDrafts(chainId: string, address: string): { scope: string; raw: string }[] {
  const base = draftKey(chainId, address);
  const out: { scope: string; raw: string }[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || (key !== base && !key.startsWith(`${base}|`))) continue;
      const raw = localStorage.getItem(key);
      if (raw) out.push({ scope: key === base ? "" : key.slice(base.length + 1), raw });
    }
  } catch {
    // Storage blocked: nothing is kept.
  }
  return out.sort((a, b) => a.scope.localeCompare(b.scope));
}

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.slice(0, max) : "";
}

function parseCopy(v: unknown): DraftCopy | null {
  if (!v || typeof v !== "object") return null;
  const c = v as Record<string, unknown>;
  if (typeof c.sha256 !== "string" || !HEX64.test(c.sha256)) return null;
  if (typeof c.displayUrl !== "string" || typeof c.sourceUrl !== "string" || typeof c.backend !== "string") return null;
  const copy: DraftCopy = {
    sha256: c.sha256,
    backend: c.backend,
    displayUrl: c.displayUrl,
    sourceUrl: c.sourceUrl,
    sizeBytes: typeof c.sizeBytes === "number" && Number.isFinite(c.sizeBytes) ? c.sizeBytes : 0,
    contentType: str(c.contentType, 64),
    mode: c.mode === "now" ? "now" : "wait",
  };
  if (typeof c.maxFee === "string" && /^[0-9]+$/.test(c.maxFee)) copy.maxFee = c.maxFee;
  return copy;
}

/** A stored draft, or null when the text is not one. Whatever is there is read defensively. */
export function parseDraft(raw: string | null): DreamDraft | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Record<string, unknown>;
    if (!d || typeof d !== "object" || Array.isArray(d)) return null;
    const draft: DreamDraft = {
      title: str(d.title, 1000),
      body: str(d.body, 200_000),
      contentType: typeof d.contentType === "number" ? d.contentType : 0,
      tags: Array.isArray(d.tags) ? d.tags.filter((t): t is string => typeof t === "string").slice(0, 50) : [],
      minReplyTrustLevel: typeof d.minReplyTrustLevel === "number" ? d.minReplyTrustLevel : 0,
      authorBond: str(d.authorBond, 40),
      copies: Array.isArray(d.copies) ? d.copies.map(parseCopy).filter((c): c is DraftCopy => c !== null).slice(0, 50) : [],
      savedAt: typeof d.savedAt === "number" ? d.savedAt : 0,
    };
    if (typeof d.repliesEnabled === "boolean") draft.repliesEnabled = d.repliesEnabled;
    return isEmptyDraft(draft) ? null : draft;
  } catch {
    return null;
  }
}

/** Nothing worth keeping: no words and no copy asked for. */
export function isEmptyDraft(d: Pick<DreamDraft, "title" | "body" | "copies">): boolean {
  return !d.title.trim() && !d.body.trim() && d.copies.length === 0;
}

/** The copies the body still links to: one removed from the text no longer counts. */
export function copiesInBody(body: string, copies: DraftCopy[]): DraftCopy[] {
  const linked = new Set(bodyCopyLinks(body).map((l) => l.sha256));
  return copies.filter((c) => linked.has(c.sha256));
}

/**
 * The copies whose image the body still shows in any form: linked to the
 * copy, or just naming the image's or the copied file's address. A copy's
 * request names its requester next to that address, so this is what must
 * stay out of an anonymous dream, linked or not.
 */
export function copiesNamedInBody(body: string, copies: DraftCopy[]): DraftCopy[] {
  const linked = new Set(bodyCopyLinks(body).map((l) => l.sha256));
  return copies.filter(
    (c) => linked.has(c.sha256) || (!!c.displayUrl && body.includes(c.displayUrl)) || (!!c.sourceUrl && body.includes(c.sourceUrl))
  );
}

/** The copies a draft is waiting for before it is published. */
export function waitingCopies(d: Pick<DreamDraft, "body" | "copies">): DraftCopy[] {
  return copiesInBody(d.body, d.copies).filter((c) => c.mode === "wait");
}

const listeners = new Set<() => void>();

export function loadDraft(chainId: string, address: string, scope = ""): DreamDraft | null {
  if (typeof window === "undefined") return null;
  try {
    return parseDraft(localStorage.getItem(draftKey(chainId, address, scope)));
  } catch {
    return null;
  }
}

/** Keep the draft, or drop it when there is nothing in it. */
export function saveDraft(chainId: string, address: string, draft: Omit<DreamDraft, "savedAt">, scope = ""): void {
  if (typeof window === "undefined") return;
  try {
    if (isEmptyDraft(draft)) localStorage.removeItem(draftKey(chainId, address, scope));
    else localStorage.setItem(draftKey(chainId, address, scope), JSON.stringify({ ...draft, savedAt: Date.now() }));
  } catch {
    // Storage blocked or full: the draft lives only as long as the page.
  }
  for (const l of listeners) l();
}

export function clearDraft(chainId: string, address: string, scope = ""): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(draftKey(chainId, address, scope));
  } catch {
    // Nothing was kept.
  }
  for (const l of listeners) l();
}

/** Told when a draft is saved or dropped, here or in another tab. */
export function subscribeDrafts(onChange: () => void): () => void {
  listeners.add(onChange);
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key.startsWith(PREFIX)) onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}
