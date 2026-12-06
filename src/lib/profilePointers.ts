// Profile pointers (x/season, chain v1.1.3): a member's profile names a blog
// post as their bio, a collection as their links and an artifact token as
// their avatar. Query/Profile checks all three on every read, so this module
// only ever looks at the resolved top-level fields of its answer, never at
// the stored `profile.*` pointers.

import { getProfile } from "./api";
import { getArtifactClass, getArtifactToken } from "./artifactApi";
import { isMissingEndpoint } from "./errors";
import { ContentStatus } from "@/types/artifact";
import type { ArtifactClass, TokenView } from "@/types/artifact";
import type { ProfileResponse } from "@/types/season";

// Avatars sit on every row that shows a member, so they are read rarely: a
// changed or sold avatar catches up within this window (at once for the
// member who changed it, see invalidateProfile). The cache is this module's
// own, so a long member list cannot push other reads out of lib/queryCache.
const TTL_MS = 5 * 60_000;
const MAX_ENTRIES = 1000;

interface Memo<T> {
  store: Map<string, { value: T; ts: number }>;
  inflight: Map<string, Promise<T>>;
}

function memo<T>(): Memo<T> {
  return { store: new Map(), inflight: new Map() };
}

/** Cached, de-duplicated read. A rejected fetch is not cached. */
function remember<T>(m: Memo<T>, key: string, fetcher: () => Promise<T>): Promise<T> {
  const hit = m.store.get(key);
  if (hit && Date.now() - hit.ts <= TTL_MS) return Promise.resolve(hit.value);
  const pending = m.inflight.get(key);
  if (pending) return pending;
  const p: Promise<T> = fetcher()
    .then((value) => {
      // Not committed if the entry was invalidated while this was in flight.
      if (m.inflight.get(key) === p) {
        m.store.delete(key);
        m.store.set(key, { value, ts: Date.now() });
        if (m.store.size > MAX_ENTRIES) {
          const oldest = m.store.keys().next().value;
          if (oldest !== undefined) m.store.delete(oldest);
        }
      }
      return value;
    })
    .finally(() => {
      if (m.inflight.get(key) === p) m.inflight.delete(key);
    });
  m.inflight.set(key, p);
  return p;
}

function forget<T>(m: Memo<T>, key: string): void {
  m.store.delete(key);
  m.inflight.delete(key);
}

const profiles = memo<ProfileResponse>();
const avatars = memo<MemberAvatarInfo | null>();

// A node that does not serve the query yet (pre v1.1.3) is not asked again
// for a while, so a list of members costs it a handful of misses, not one
// per row.
const MISSING_PAUSE_MS = 5 * 60_000;
let missingUntil = 0;

// At most this many profile reads at once, so a long list queues its rows
// instead of opening a request for each.
const MAX_CONCURRENT = 4;
let running = 0;
const waiting: (() => void)[] = [];

async function limited<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_CONCURRENT) await new Promise<void>((resolve) => waiting.push(resolve));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

class ProfileUnavailable extends Error {}

/**
 * The profile as the chain says to show it, or null when it could not be
 * read (an older node, a failed request). Never throws.
 */
export async function loadProfile(address: string): Promise<ProfileResponse | null> {
  if (!address || Date.now() < missingUntil) return null;
  try {
    return await remember(profiles, address, () =>
      limited(() => {
        // Checked again here: rows queued behind the first miss stop too.
        if (Date.now() < missingUntil) throw new ProfileUnavailable();
        return getProfile(address);
      })
    );
  } catch (err) {
    if (isMissingEndpoint(err)) missingUntil = Date.now() + MISSING_PAUSE_MS;
    return null;
  }
}

const listeners = new Set<(address: string) => void>();

/** Told when a member's profile was invalidated, so mounted avatars reload. */
export function onProfileChanged(fn: (address: string) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Drop a member's cached profile and avatar. Call after their MsgSetProfile. */
export function invalidateProfile(address: string): void {
  forget(profiles, address);
  forget(avatars, address);
  for (const fn of listeners) fn(address);
}

const isId = (v: string | undefined): v is string => !!v && /^\d+$/.test(v);

/** The bio post id that holds right now; post ids start at 1, so 0 is none. */
export function bioPostIdOf(p: ProfileResponse | null | undefined): string | null {
  return isId(p?.bio_post_id) && p.bio_post_id !== "0" ? p.bio_post_id : null;
}

/** The links collection that holds right now. Collection ids start at 0, so
 *  the flag says whether one is set (and proto3 JSON omits a zero id). */
export function linksCollectionIdOf(p: ProfileResponse | null | undefined): string | null {
  if (!p?.has_links_collection) return null;
  return isId(p.links_collection_id) ? p.links_collection_id : "0";
}

export interface AvatarRef {
  classId: string;
  tokenId: string;
}

/** The avatar token that holds right now; class ids start at 1, so 0 is none. */
export function avatarRefOf(p: ProfileResponse | null | undefined): AvatarRef | null {
  if (!isId(p?.avatar_class_id) || p.avatar_class_id === "0") return null;
  return { classId: p.avatar_class_id, tokenId: isId(p.avatar_token_id) ? p.avatar_token_id : "0" };
}

export interface MemberAvatarInfo extends AvatarRef {
  /** The token's name, "" when it has none. */
  name: string;
  /**
   * Where the token's image lives ("" when it names none). An unchecked,
   * user-supplied address: load it only through the scanner path
   * (useCardImage / ImageLoadBar), never as an img src.
   */
  uri: string;
}

async function fetchAvatar(address: string): Promise<MemberAvatarInfo | null> {
  const profile = await loadProfile(address);
  // Not cached as "no avatar": the profile may only have failed to load.
  if (!profile) throw new ProfileUnavailable();
  const ref = avatarRefOf(profile);
  if (!ref) return null;
  const [tokenRes, classRes] = await Promise.all([
    getArtifactToken(ref.classId, ref.tokenId),
    getArtifactClass(ref.classId).catch(() => null),
  ]);
  const view = tokenRes.token;
  const cls = classRes?.class;
  // The chain already stops resolving a hidden token; a withheld view has its
  // metadata blanked, so there is nothing to show either way.
  if (
    !view?.token ||
    view.withheld ||
    cls?.withheld ||
    view.token.status === ContentStatus.HIDDEN ||
    view.class_status === ContentStatus.HIDDEN
  ) {
    return null;
  }
  return { ...ref, name: tokenShownName(view), uri: tokenImageUri(view, cls?.class) };
}

/** The token's name as the chain says to display it, "" when it has none. */
export function tokenShownName(view: TokenView): string {
  return (view.displayed_metadata ?? view.token.metadata)?.name?.trim() || "";
}

/**
 * Where a token's image lives, "" when it names none: what the chain says to
 * display (schedule stage, accepted media version, renderer output), then the
 * class's token_uri_base + id, as on the token page. Unchecked and
 * user-supplied: load it only through the scanner path.
 */
export function tokenImageUri(view: TokenView, cls: ArtifactClass | null | undefined): string {
  const own = (view.displayed_metadata ?? view.token.metadata)?.uri?.trim();
  if (own) return own;
  const base = cls?.token_uri_base?.trim();
  return base ? `${base}${view.token.id}` : "";
}

/**
 * The member's avatar token and its image address, or null when their profile
 * names none (or it could not be read). Cached per member. Never throws.
 */
export async function loadMemberAvatar(address: string): Promise<MemberAvatarInfo | null> {
  if (!address || Date.now() < missingUntil) return null;
  try {
    return await remember(avatars, address, () => fetchAvatar(address));
  } catch {
    return null;
  }
}
