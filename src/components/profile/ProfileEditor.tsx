"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useWallet } from "@/contexts/WalletContext";
import { useCardImage } from "@/hooks/useCardImage";
import { useSessionPermits } from "@/hooks/useSessionPermits";
import { useTxAction } from "@/hooks/useTxAction";
import ActionBanner from "@/components/ActionBanner";
import {
  getCollectionsByOwner,
  getProfile,
  invalidatePost,
  invalidatePostsLists,
  listPostsByCreator,
} from "@/lib/api";
import { getArtifactClass, listArtifactTokensByOwner } from "@/lib/artifactApi";
import { deferEffect } from "@/lib/deferEffect";
import { describeTxError, isMissingEndpoint } from "@/lib/errors";
import {
  avatarRefOf,
  bioPostIdOf,
  invalidateProfile,
  linksCollectionIdOf,
  tokenImageUri,
  tokenShownName,
} from "@/lib/profilePointers";
import { SeasonMsgTypeUrls } from "@/lib/tx";
import { ContentStatus, TokenModel } from "@/types/artifact";
import type { ArtifactClass, TokenView } from "@/types/artifact";
import { PostStatus } from "@/types/blog";
import type { Post } from "@/types/blog";
import { CollectionStatus, CollectionVisibility } from "@/types/collect";
import type { Collection } from "@/types/collect";
import type { ProfileResponse } from "@/types/season";

// The pickers list what the member owns, read in full up to this many pages.
const PAGE = "100";
const MAX_PAGES = 5;

async function readAll<T>(
  read: (key: string | undefined) => Promise<{ rows: T[]; next: string | null | undefined }>
): Promise<T[]> {
  const rows: T[] = [];
  let key: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await read(key);
    rows.push(...res.rows);
    key = res.next || undefined;
    if (!key) break;
  }
  return rows;
}

interface AvatarChoice {
  /** "<class_id>/<token_id>". */
  ref: string;
  label: string;
  /** Unchecked media address; shown only through useCardImage. */
  uri: string;
}

interface Choices {
  posts: Post[];
  collections: Collection[];
  /** Collections the member owns that the chain would refuse as links. */
  collectionsRefused: number;
  tokens: AvatarChoice[];
}

// Bio: an ACTIVE post the member created (the list query already leaves
// hidden posts out).
async function loadPosts(address: string): Promise<Post[]> {
  const rows = await readAll<Post>(async (key) => {
    const res = await listPostsByCreator(address, { limit: PAGE, reverse: true, ...(key ? { key } : {}) });
    return { rows: res.posts || [], next: res.pagination?.next_key };
  });
  return rows.filter((p) => p.status === PostStatus.ACTIVE);
}

// Links: ACTIVE, public, not encrypted, owned by the member, no collaborators
// (a collaborator could otherwise put links on someone else's profile).
async function loadCollections(address: string): Promise<{ ok: Collection[]; refused: number }> {
  const rows = await readAll<Collection>(async (key) => {
    const res = await getCollectionsByOwner(address, { limit: PAGE, ...(key ? { key } : {}) });
    return { rows: res.collections || [], next: res.pagination?.next_key };
  });
  const ok = rows.filter(
    (c) =>
      c.status === CollectionStatus.ACTIVE &&
      c.visibility === CollectionVisibility.PUBLIC &&
      !c.encrypted &&
      !Number(c.collaborator_count || 0)
  );
  return { ok, refused: rows.length - ok.length };
}

// Avatar: a visible token of a visible single-token class that the member
// owns. An edition is a balance many members hold, so it can't be an avatar.
async function loadTokens(address: string): Promise<AvatarChoice[]> {
  const views = await readAll<TokenView>(async (key) => {
    const res = await listArtifactTokensByOwner(address, { limit: PAGE, ...(key ? { key } : {}) });
    return { rows: res.tokens || [], next: res.pagination?.next_key };
  });
  const classIds = Array.from(new Set(views.map((v) => v.token.class_id)));
  const classes = new Map<string, { cls: ArtifactClass; withheld: boolean }>();
  await Promise.all(
    classIds.map((id) =>
      getArtifactClass(id)
        .then((r) => classes.set(id, { cls: r.class.class, withheld: !!r.class.withheld }))
        .catch(() => {})
    )
  );
  const out: AvatarChoice[] = [];
  for (const v of views) {
    const c = classes.get(v.token.class_id);
    if (!c || c.withheld || c.cls.status === ContentStatus.HIDDEN) continue;
    // TOKEN_MODEL_UNIQUE is the proto zero value, so the LCD may omit it.
    if (c.cls.token_model === TokenModel.EDITIONS) continue;
    if (v.withheld || v.token.status === ContentStatus.HIDDEN || v.class_status === ContentStatus.HIDDEN) continue;
    const ref = `${v.token.class_id}/${v.token.id}`;
    const className = c.cls.name?.trim() || `Class #${c.cls.id}`;
    out.push({
      ref,
      label: `${tokenShownName(v) || `Token #${v.token.id}`} · ${className} (${ref})`,
      uri: tokenImageUri(v, c.cls),
    });
  }
  return out;
}

type State =
  | { status: "loading" }
  /** The node does not serve season/v1/profile yet (before chain v1.1.3). */
  | { status: "unavailable" }
  | { status: "error" }
  | { status: "ready"; profile: ProfileResponse; choices: Choices };

/**
 * Edits the three profile pointers (x/season MsgSetProfile): the dream shown
 * as the bio, the collection shown as links and the token shown as the
 * avatar. The message replaces all three and clears any it leaves unset, so
 * one Save always sends all three selections, changed or not.
 */
export default function ProfileEditor({ address }: { address: string }) {
  const { signAndBroadcast } = useWallet();
  const permits = useSessionPermits();
  const tx = useTxAction();
  const [state, setState] = useState<State>({ status: "loading" });
  const [bio, setBio] = useState("");
  const [links, setLinks] = useState("");
  const [avatar, setAvatar] = useState("");
  const [saved, setSaved] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      // Read straight from the node, not the avatar cache: the form must
      // start from what the chain holds now.
      const profile = await getProfile(address);
      const [posts, collections, tokens] = await Promise.all([
        loadPosts(address).catch(() => []),
        loadCollections(address).catch(() => ({ ok: [], refused: 0 })),
        loadTokens(address).catch(() => []),
      ]);
      // Start from the pointers that hold right now. A stored pointer that no
      // longer holds can't be sent again (the chain would refuse the whole
      // message), so it starts unset and the note below says so.
      setBio(bioPostIdOf(profile) ?? "");
      setLinks(linksCollectionIdOf(profile) ?? "");
      const av = avatarRefOf(profile);
      setAvatar(av ? `${av.classId}/${av.tokenId}` : "");
      setState({
        status: "ready",
        profile,
        choices: { posts, collections: collections.ok, collectionsRefused: collections.refused, tokens },
      });
    } catch (err) {
      setState({ status: isMissingEndpoint(err) ? "unavailable" : "error" });
    }
  }, [address]);

  useEffect(() => deferEffect(() => {
    load();
  }), [load]);

  const choice = state.status === "ready" ? state.choices.tokens.find((t) => t.ref === avatar) : undefined;

  if (state.status === "loading") {
    return <div className="h-40 animate-pulse rounded-xl sd-hull-tile" />;
  }
  if (state.status === "unavailable") {
    return (
      <Card>
        <p className="text-xs text-zinc-500">
          Profile bios, links and avatars need a newer version of the chain than this node runs. They will show up here
          once it is upgraded.
        </p>
      </Card>
    );
  }
  if (state.status === "error") {
    return (
      <Card>
        <p className="text-xs text-zinc-500">
          Your profile didn&apos;t load.{" "}
          <button
            type="button"
            className="text-indigo-400 hover:text-indigo-300"
            onClick={() => {
              setState({ status: "loading" });
              load();
            }}
          >
            Try again
          </button>
        </p>
      </Card>
    );
  }

  const { profile, choices } = state;
  const stored = profile.profile;
  const heldBio = bioPostIdOf(profile) ?? "";
  const heldLinks = linksCollectionIdOf(profile) ?? "";
  const heldAvatarRef = avatarRefOf(profile);
  const heldAvatar = heldAvatarRef ? `${heldAvatarRef.classId}/${heldAvatarRef.tokenId}` : "";
  // What the member set that is not showing right now (hidden, deleted, sold,
  // a collaborator added). Saving drops it, since it can't be set again.
  const lostBio = !heldBio && !!stored?.bio_post_id && stored.bio_post_id !== "0";
  const lostLinks = !heldLinks && !!stored?.has_links_collection;
  const lostAvatar = !heldAvatar && !!stored?.avatar_class_id && stored.avatar_class_id !== "0";

  const member = !!profile.active_member;
  const allowed = permits(SeasonMsgTypeUrls.SetProfile);
  const dirty = bio !== heldBio || links !== heldLinks || avatar !== heldAvatar || lostBio || lostLinks || lostAvatar;
  const saving = tx.pending === "save";

  const save = async () => {
    const [avatarClass, avatarToken] = avatar ? avatar.split("/") : ["0", "0"];
    const ok = await tx.run("save", async () => {
      try {
        await signAndBroadcast([
          {
            typeUrl: SeasonMsgTypeUrls.SetProfile,
            // All three pointers, every time: the chain clears one left unset.
            value: {
              creator: address,
              bioPostId: BigInt(bio || "0"),
              links: links !== "",
              linksCollectionId: BigInt(links || "0"),
              avatarClassId: BigInt(avatarClass),
              avatarTokenId: BigInt(avatarToken),
            },
          },
        ]);
      } catch (err) {
        throw new Error(describeTxError(err) || "Profile not saved");
      }
    });
    if (!ok) return;
    // The bio mark moved between posts, so feeds and both posts are stale.
    invalidateProfile(address);
    invalidatePostsLists();
    for (const id of new Set([heldBio, bio, stored?.bio_post_id || ""])) if (id && id !== "0") invalidatePost(id);
    setSaved("Profile saved.");
    await load();
  };

  const selectCls = "sd-select w-full";
  const hintCls = "mt-1 text-xs text-zinc-500";
  const linkCls = "text-indigo-400 hover:text-indigo-300";

  return (
    <Card>
      <p className="text-xs leading-relaxed text-zinc-500">
        Your profile points at things you already own on chain: a dream, a collection and a token. Nothing is copied.
        If one of them is hidden or deleted, sold or transferred, or the collection gains a collaborator or goes
        private, it simply stops showing on your profile.
      </p>

      {!member && (
        <p className="mt-3 rounded-lg border border-amber-800/60 bg-amber-900/10 px-3 py-2 text-xs text-amber-300">
          Only active members can set a profile.
        </p>
      )}
      {member && !allowed && (
        <p className="mt-3 rounded-lg border border-amber-800/60 bg-amber-900/10 px-3 py-2 text-xs text-amber-300">
          This session key can&apos;t edit your profile. Switch to your wallet to save changes.
        </p>
      )}

      <div className="mt-4 space-y-4">
        <div>
          <label htmlFor="profile-bio" className="text-sm font-medium text-zinc-200">
            Bio
          </label>
          <select id="profile-bio" className={`${selectCls} mt-1`} value={bio} onChange={(e) => setBio(e.target.value)}>
            <option value="">No bio</option>
            {bio && !choices.posts.some((p) => p.id === bio) && <option value={bio}>Dream #{bio} (current)</option>}
            {choices.posts.map((p) => (
              <option key={p.id} value={p.id}>
                #{p.id} · {p.title || "Untitled"}
              </option>
            ))}
          </select>
          <p className={hintCls}>
            One of your own published dreams. While it is your bio it stays out of the dream feeds and carries a
            &quot;Profile bio&quot; badge.
            {choices.posts.length === 0 && (
              <>
                {" "}
                You have no published dreams yet.{" "}
                <Link href="/imaginarium/my-posts" className={linkCls}>
                  Write one
                </Link>
                .
              </>
            )}
          </p>
          {lostBio && <Lost what={`Dream #${stored.bio_post_id}`} />}
        </div>

        <div>
          <label htmlFor="profile-links" className="text-sm font-medium text-zinc-200">
            Links
          </label>
          <select
            id="profile-links"
            className={`${selectCls} mt-1`}
            value={links}
            onChange={(e) => setLinks(e.target.value)}
          >
            <option value="">No links</option>
            {links && !choices.collections.some((c) => c.id === links) && (
              <option value={links}>Collection #{links} (current)</option>
            )}
            {choices.collections.map((c) => (
              <option key={c.id} value={c.id}>
                #{c.id} · {c.name || "Untitled"}
              </option>
            ))}
          </select>
          <p className={hintCls}>
            A public collection you own, active, not encrypted and with no collaborators. Its items are listed on your
            profile.
            {choices.collectionsRefused > 0 && (
              <>
                {" "}
                {choices.collectionsRefused}
                {" "}of your collections can&apos;t be used because{" "}
                {choices.collectionsRefused === 1 ? "it is" : "they are"} private, encrypted, not active or shared with
                collaborators.
              </>
            )}
            {choices.collections.length === 0 && (
              <>
                {" "}
                <Link href="/wonders" className={linkCls}>
                  Create a collection
                </Link>
                .
              </>
            )}
          </p>
          {lostLinks && <Lost what={`Collection #${stored.links_collection_id || "0"}`} />}
        </div>

        <div>
          <label htmlFor="profile-avatar" className="text-sm font-medium text-zinc-200">
            Avatar
          </label>
          <div className="mt-1 flex items-center gap-3">
            <AvatarPreview key={choice?.uri || ""} uri={choice?.uri || ""} />
            <select
              id="profile-avatar"
              className={`${selectCls} min-w-0 flex-1`}
              value={avatar}
              onChange={(e) => setAvatar(e.target.value)}
            >
              <option value="">No avatar</option>
              {avatar && !choice && <option value={avatar}>Token {avatar} (current)</option>}
              {choices.tokens.map((t) => (
                <option key={t.ref} value={t.ref}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <p className={hintCls}>
            A token you own from a class of single tokens (not an edition). Its image shows once content scanners have
            cleared it, the same as any other token image.
            {choice && !choice.uri && (
              <>
                {" "}
                This token names no image, so your avatar would keep its initial.
              </>
            )}
            {choices.tokens.length === 0 && (
              <>
                {" "}
                You hold no tokens that can be used.{" "}
                <Link href="/artifacts?view=create" className={linkCls}>
                  Create a class and mint one
                </Link>
                , or{" "}
                <Link href="/artifacts?view=market" className={linkCls}>
                  browse the market
                </Link>
                .
              </>
            )}
          </p>
          {lostAvatar && <Lost what={`Token ${stored.avatar_class_id}/${stored.avatar_token_id || "0"}`} />}
        </div>
      </div>

      <ActionBanner message={tx.error} onDismiss={tx.clearError} className="mt-4" />
      <ActionBanner message={saved} tone="success" onDismiss={() => setSaved(null)} className="mt-4" />

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="sd-btn-ember px-4 py-2"
          onClick={() => {
            setSaved(null);
            save();
          }}
          disabled={!member || !allowed || !dirty || saving}
        >
          {saving ? "Saving…" : "Save profile"}
        </button>
        <span className="text-xs text-zinc-500">One transaction sets the bio, links and avatar together.</span>
      </div>
    </Card>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-xl sd-hull-tile p-5">
      <h3 className="mb-2 text-sm font-semibold text-zinc-200">Edit profile</h3>
      {children}
    </div>
  );
}

/** A pointer the member set that the chain no longer shows. */
function Lost({ what }: { what: string }) {
  return (
    <p className="mt-1 text-xs text-amber-400">
      {what}
      {" "}was set here but isn&apos;t showing any more (hidden, deleted, no longer yours or no longer eligible).
      Saving replaces it with the choice above.
    </p>
  );
}

/** The chosen token's image, only once it may load (useCardImage). */
function AvatarPreview({ uri }: { uri: string }) {
  const src = useCardImage(uri);
  return (
    <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-zinc-800">
      {src ? (
        // A verified blob URL, so next/image has nothing to optimise.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="h-full w-full max-w-none object-cover" />
      ) : null}
    </div>
  );
}
