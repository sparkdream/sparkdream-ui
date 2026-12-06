"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getCollection, getPost, listCollectionItems } from "@/lib/api";
import { bodyFormat } from "@/lib/contentScan/bodyFormat";
import {
  avatarRefOf,
  bioPostIdOf,
  linksCollectionIdOf,
  loadProfile,
  onProfileChanged,
} from "@/lib/profilePointers";
import { useMemberAvatar } from "@/hooks/useMemberAvatar";
import { useScannedBody } from "@/hooks/useScannedBody";
import BodyWithImages from "@/components/content/BodyWithImages";
import ContentNotice from "@/components/content/ContentNotice";
import RichBody from "@/components/content/RichBody";
import { ScannedLink } from "@/components/content/ScannedMedia";
import type { Post } from "@/types/blog";
import { PostStatus } from "@/types/blog";
import { CollectionStatus, ItemStatus, REFERENCE_TYPE_LABELS } from "@/types/collect";
import type { Collection, CollectionItem } from "@/types/collect";
import type { ProfileResponse } from "@/types/season";

// How many of a links collection's items the profile lists; the rest are a
// click away on the collection itself.
const LINKS_SHOWN = 50;

/**
 * What a member's x/season profile points at: the blog post shown as their
 * bio and the collection shown as their links (the avatar token shows in
 * MemberAvatar). The chain checks each pointer on every read, so only what
 * holds right now is shown; a hidden post or a collection that gained a
 * collaborator just isn't here. Renders nothing when the profile names
 * nothing, or when the node does not serve the query yet.
 */
export default function ProfileShowcase({ address }: { address: string }) {
  const [loaded, setLoaded] = useState<{ address: string; profile: ProfileResponse | null } | null>(null);
  const [rev, setRev] = useState(0);

  useEffect(
    () =>
      onProfileChanged((changed) => {
        if (changed === address) setRev((n) => n + 1);
      }),
    [address]
  );

  useEffect(() => {
    let cancelled = false;
    loadProfile(address).then((profile) => {
      if (!cancelled) setLoaded({ address, profile });
    });
    return () => {
      cancelled = true;
    };
  }, [address, rev]);

  const profile = loaded && loaded.address === address ? loaded.profile : null;
  const bioPostId = bioPostIdOf(profile);
  const linksId = linksCollectionIdOf(profile);
  const hasAvatar = !!avatarRefOf(profile);
  if (!bioPostId && linksId === null && !hasAvatar) return null;

  return (
    <>
      {bioPostId && <BioCard key={`bio-${bioPostId}`} postId={bioPostId} />}
      {linksId !== null && <LinksCard key={`links-${linksId}`} collectionId={linksId} />}
      {hasAvatar && <AvatarNote address={address} />}
    </>
  );
}

function BioCard({ postId }: { postId: string }) {
  const [post, setPost] = useState<Post | null>(null);

  useEffect(() => {
    let cancelled = false;
    getPost(postId)
      .then((res) => {
        if (!cancelled) setPost(res.post?.id ? res.post : null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [postId]);

  // Scanner display policy, as on the dream's own page: plain text at once,
  // media only once cleared.
  const scanned = useScannedBody(
    post
      ? { kind: "blog-post", id: post.id, body: post.body, media_flags: post.media_flags, body_hash: post.body_hash, author: post.creator }
      : null
  );

  // The profile answer can be a few minutes old; a post hidden or deleted
  // since then must not show.
  if (!post || post.status === PostStatus.HIDDEN || post.status === PostStatus.DELETED) return null;
  // Removed by scanner verdict: nothing to show on this site.
  if (scanned.status === "removed") return null;

  const format = bodyFormat(post.content_type);
  return (
    <div className="rounded-xl sd-hull-tile p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold text-zinc-200">Bio</h3>
        <Link href={`/imaginarium/${post.id}`} className="shrink-0 text-xs text-indigo-400 hover:text-indigo-300">
          Open as a dream
        </Link>
      </div>
      <div className="mt-3 max-h-[28rem] overflow-y-auto text-sm leading-relaxed text-zinc-300">
        {scanned.status === "show" ? (
          format ? (
            <RichBody text={scanned.text} format={format} title={post.title} images />
          ) : (
            <BodyWithImages text={scanned.text} />
          )
        ) : (
          <ContentNotice status={scanned.status} reason={scanned.reason} noun="bio" />
        )}
      </div>
    </div>
  );
}

function LinksCard({ collectionId }: { collectionId: string }) {
  const [data, setData] = useState<{ collection: Collection; items: CollectionItem[]; more: boolean } | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getCollection(collectionId), listCollectionItems(collectionId, { limit: String(LINKS_SHOWN) })])
      .then(([c, i]) => {
        if (cancelled || !c.collection) return;
        const items = (i.items || [])
          .filter((item) => item.status !== ItemStatus.HIDDEN)
          .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
        setData({ collection: c.collection, items, more: !!i.pagination?.next_key });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [collectionId]);

  // Same caution as the bio: skip a collection hidden since the profile was read.
  if (!data || data.collection.status === CollectionStatus.HIDDEN) return null;
  const { collection, items, more } = data;
  const href = `/wonders?collection=${collection.id ?? collectionId}`;

  return (
    <div className="rounded-xl sd-hull-tile p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold text-zinc-200">Links</h3>
        <Link href={href} className="min-w-0 truncate text-xs text-indigo-400 hover:text-indigo-300">
          {collection.name?.trim() || `Collection #${collectionId}`}
        </Link>
      </div>
      {items.length === 0 ? (
        <p className="mt-3 text-xs text-zinc-500">Nothing in this collection yet.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {items.map((item) => (
            <li key={item.id} className="min-w-0 text-sm">
              <p className="truncate text-zinc-200">
                {item.title?.trim() || REFERENCE_TYPE_LABELS[item.reference_type] || `Item #${item.id}`}
              </p>
              {/* Clickable only once content scanners clear the address. */}
              {item.link?.uri ? (
                <p className="truncate text-xs">
                  <ScannedLink
                    uri={item.link.uri}
                    contentHash={item.link.content_hash}
                    className="text-indigo-400 hover:text-indigo-300"
                  />
                </p>
              ) : (
                item.description?.trim() && <p className="truncate text-xs text-zinc-500">{item.description}</p>
              )}
            </li>
          ))}
        </ul>
      )}
      {more && (
        <p className="mt-3 text-xs text-zinc-500">
          <Link href={href} className="text-indigo-400 hover:text-indigo-300">
            See the whole collection
          </Link>
        </p>
      )}
    </div>
  );
}

/** Names the token behind the avatar, with a line for an image that can't show yet. */
function AvatarNote({ address }: { address: string }) {
  const { src, token } = useMemberAvatar(address);
  if (!token) return null;
  return (
    <p className="px-1 text-xs text-zinc-500">
      Avatar:{" "}
      <Link
        href={`/artifacts?token=${token.classId}/${token.tokenId}`}
        className="text-indigo-400 hover:text-indigo-300"
      >
        {token.name || `Token ${token.classId}/${token.tokenId}`}
      </Link>
      {!src && (
        <span>
          {token.uri
            ? ". Its image shows once content scanners clear it and your image settings allow it."
            : ". This token names no image."}
        </span>
      )}
    </p>
  );
}
