"use client";

import { Suspense, useEffect, useRef, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { Post, ReactionCounts } from "@/types/blog";
import { PostStatus, REACTION_INFO, ReactionType } from "@/types/blog";
import { listPosts, listAllPinnedPosts, getPost, getAllMembers, listTags, getLatestBlockHeight, getReactionCounts, authorBondsByType } from "@/lib/api";
import { TrustLevel, type RepStake } from "@/types/rep";
import PostRow from "@/components/PostRow";
import ContentNotice from "@/components/content/ContentNotice";
import { useScannedBody } from "@/hooks/useScannedBody";
import { bodyFormat, firstImage, previewText } from "@/lib/contentScan/bodyFormat";
import { useCardImage } from "@/hooks/useCardImage";
import CreatePostForm from "@/components/CreatePostForm";
import CreateTagForm from "@/components/CreateTagForm";
import DreamDetail from "@/components/DreamDetail";
import {
  ContentPageLayout,
  ContentToolbar,
  SidebarSection,
} from "@/components/layout/ContentPageLayout";
import { useWallet } from "@/contexts/WalletContext";
import { useCanCreateTags } from "@/lib/tags";
import { useSessionPermits } from "@/hooks/useSessionPermits";
import { RepMsgTypeUrls } from "@/lib/tx";
import { timeAgo, formatTime, countToNum } from "@/lib/utils";
import CopyableAddress from "@/components/CopyableAddress";
import MemberAvatar from "@/components/MemberAvatar";
import { useLocalStorageBoolean } from "@/hooks/useLocalStorageBoolean";
import { useSearchShortcut } from "@/hooks/useSearchShortcut";
import { useAuthorNames, matchesAuthor } from "@/hooks/useAuthorNames";
import ErrorState from "@/components/ErrorState";
import { useDreamDenom } from "@/hooks/useDreamDenom";
import { isAnonymousAddress } from "@/lib/shield";
import { useMyAliases } from "@/hooks/useMyAliases";
import { deferEffect } from "@/lib/deferEffect";

type SortOption = "newest" | "oldest";
type FilterOption = "my-posts" | "members" | "all";
type BondSortOption = "date" | "high" | "low";

// StakeTargetType numeric value for x/blog author bonds.
const BLOG_AUTHOR_BOND = 7;
// How many dreams a search will page in on its own before leaving the rest
// to scrolling.
const SEARCH_SCAN_LIMIT = 500;
// Pages with nothing to show that one feed load reads past before it stops.
const EMPTY_PAGE_SKIPS = 5;

// Ordered high→low as rendered. `rank` is used for "this level and above" filtering.
const TRUST_LEVELS: { key: string; label: string; cls: string; value: string; rank: number }[] = [
  { key: "core", label: "Core", cls: "trust-core", value: TrustLevel.CORE, rank: 4 },
  { key: "trusted", label: "Trusted", cls: "trust-trusted", value: TrustLevel.TRUSTED, rank: 3 },
  { key: "established", label: "Established", cls: "trust-est", value: TrustLevel.ESTABLISHED, rank: 2 },
  { key: "provisional", label: "Provisional", cls: "trust-prov", value: TrustLevel.PROVISIONAL, rank: 1 },
];

// Full enum→rank map (includes NEW=0, which has no filter pill) so a member's
// trust level resolves to a comparable rank during client-side filtering.
const TRUST_RANK: Record<string, number> = {
  [TrustLevel.NEW]: 0,
  [TrustLevel.PROVISIONAL]: 1,
  [TrustLevel.ESTABLISHED]: 2,
  [TrustLevel.TRUSTED]: 3,
  [TrustLevel.CORE]: 4,
};

export default function ImaginariumPage() {
  return (
    <Suspense fallback={null}>
      <ImaginariumPageInner />
    </Suspense>
  );
}

function ImaginariumPageInner() {
  const dream = useDreamDenom();
  const searchParams = useSearchParams();
  // The URL `?post=<id>` mirrors the open dream so a reload/share/deep-link keeps
  // the user on it. `?post=<id>` is restricted to digit-only ids (post ids are
  // uint64) to avoid open-redirect-ish surfaces. We render off local state rather
  // than `useSearchParams()` directly: a soft `router.push` to the same pathname
  // (e.g. clicking Back) doesn't always re-fire the hook, which would leave the
  // detail view stuck open. The click handlers update state synchronously and the
  // effect below resyncs from the URL for reload/back-forward/deep-link.
  const postParam = searchParams.get("post");
  const urlPostId = postParam && /^\d+$/.test(postParam) ? postParam : null;
  const [selectedPostId, setSelectedPostId] = useState<string | null>(urlPostId);
  useEffect(() => deferEffect(() => {
    setSelectedPostId(urlPostId);
  }), [urlPostId]);
  const { connected, address, sessionActive, activeSession } = useWallet();
  const { isMine } = useMyAliases();
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [nextKey, setNextKey] = useState<string | null>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const [memberAddresses, setMemberAddresses] = useState<Set<string>>(new Set());
  const [memberRanks, setMemberRanks] = useState<Map<string, number>>(new Map());
  const [membersLoading, setMembersLoading] = useState(true);
  const [trustFilter, setTrustFilter] = useState<string | null>(null);

  const [filter, setFilter] = useState<FilterOption>("members");
  const [sort, setSort] = useState<SortOption>("newest");
  // Bonded feed: restrict the list to posts carrying an author bond. The bond
  // set comes from rep's AuthorBondsByType index, so it covers all bonded
  // posts regardless of how many feed pages have been scrolled in.
  const [bondedOnly, setBondedOnly] = useState(false);
  const [bondMap, setBondMap] = useState<Map<string, RepStake> | null>(null);
  const [bondedPosts, setBondedPosts] = useState<Post[] | null>(null);
  const [bondSort, setBondSort] = useState<BondSortOption>("date");
  const [searchQuery, setSearchQuery] = useState("");
  const [filterRestored, setFilterRestored] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  // `?write=1` opens the form on the draft kept in this browser (the header's
  // "ready to publish" notice links here); with `&copy=<id>` it starts a dream
  // from an image that already has a permanent copy (the Storage page).
  const writeParam = searchParams.get("write") === "1";
  const copyParam = searchParams.get("copy");
  const fromCopy = writeParam && copyParam && /^\d+$/.test(copyParam) ? copyParam : undefined;
  useEffect(() => deferEffect(() => {
    if (writeParam) setShowCreate(true);
  }), [writeParam]);
  // The params are taken off once they have done their work. Left in the
  // address, a later link to `?write=1` would change nothing and not open the
  // form, and `copy` would add its image again to every new dream. Written
  // with replaceState, as the dream links below are.
  const dropParams = (...names: string[]) => {
    const url = new URL(window.location.href);
    if (!names.some((n) => url.searchParams.has(n))) return;
    for (const n of names) url.searchParams.delete(n);
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  };
  const closeCreate = () => {
    setShowCreate(false);
    dropParams("write", "copy");
  };

  const [feedOpen, setFeedOpen] = useLocalStorageBoolean("imaginarium-feed-open", true);
  const [trustOpen, setTrustOpen] = useLocalStorageBoolean("imaginarium-trust-open", true);
  const [tagsOpen, setTagsOpen] = useLocalStorageBoolean("imaginarium-tags-open", true);

  const [tagList, setTagList] = useState<string[]>([]);
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [tagsExpanded, setTagsExpanded] = useState(false);
  const [showCreateTag, setShowCreateTag] = useState(false);
  const canCreateTags = useCanCreateTags(address);
  const sessionPermits = useSessionPermits();
  const canCreateTagHere = canCreateTags && sessionPermits(RepMsgTypeUrls.CreateTag);

  const [endOfFeedHeight, setEndOfFeedHeight] = useState<string | null>(null);
  useEffect(() => {
    if (nextKey || posts.length === 0) return;
    let cancelled = false;
    getLatestBlockHeight()
      .then((h) => { if (!cancelled) setEndOfFeedHeight(h); })
      .catch(() => { if (!cancelled) setEndOfFeedHeight(null); });
    return () => { cancelled = true; };
  }, [nextKey, posts.length]);

  const loadTags = useCallback(() => {
    listTags({ limit: "50" })
      .then((res) => {
        const ranked = [...(res.tag || [])].sort((a, b) => {
          const ua = parseInt(a.usage_count || "0", 10);
          const ub = parseInt(b.usage_count || "0", 10);
          return ub - ua;
        });
        setTagList(ranked.map((t) => t.name));
      })
      .catch(() => setTagList([]));
  }, []);

  useEffect(() => {
    loadTags();
  }, [loadTags]);

  const TOP_TAGS = 5;
  const visibleTags = useMemo(() => {
    if (tagsExpanded) return tagList;
    const top = tagList.slice(0, TOP_TAGS);
    if (tagFilter && !top.includes(tagFilter) && tagList.includes(tagFilter)) {
      return [...top, tagFilter];
    }
    return top;
  }, [tagList, tagsExpanded, tagFilter]);
  const hiddenTagCount = Math.max(0, tagList.length - TOP_TAGS);

  useSearchShortcut(searchRef);

  useEffect(() => deferEffect(() => {
    const saved = localStorage.getItem("imaginarium-filter");
    if (saved === "my-posts" || saved === "members" || saved === "all") {
      if (saved === "my-posts" && !connected) setFilter("members");
      else setFilter(saved);
    }
    setFilterRestored(true);
  }), [connected]);

  useEffect(() => {
    if (filterRestored) localStorage.setItem("imaginarium-filter", filter);
  }, [filter, filterRestored]);

  useEffect(() => {
    getAllMembers()
      .then((members) => {
        setMemberAddresses(new Set(members.map((m) => m.address)));
        setMemberRanks(new Map(members.map((m) => [m.address, TRUST_RANK[m.trust_level] ?? 0])));
      })
      .catch(() => {})
      .finally(() => setMembersLoading(false));
  }, []);

  // Trust filtering is "selected level and above", computed client-side from
  // the member roster's trust_level (one cached roster walk instead of one
  // members_by_trust_level query per level — see getAllMembers).
  const trustAddresses = useMemo(() => {
    if (!trustFilter) return null;
    const selected = TRUST_LEVELS.find((t) => t.key === trustFilter);
    if (!selected) return null;
    const addrs = new Set<string>();
    for (const [addr, rank] of memberRanks) {
      if (rank >= selected.rank) addrs.add(addr);
    }
    return addrs;
  }, [trustFilter, memberRanks]);

  // The page key being fetched, so two triggers for the same page (scroll,
  // search scan, the still-in-view check) append it once.
  const pagingRef = useRef<string | null>(null);
  const fetchPosts = useCallback(async (paginationKey?: string) => {
    if (paginationKey) {
      if (pagingRef.current === paginationKey) return;
      pagingRef.current = paginationKey;
    }
    try {
      setLoading(true);
      // Profile bios are members' own pages, not dreams for the feed: the
      // chain leaves them out (exclude_profile_bios), and the profile_bio
      // check covers a node or snapshot that ignores the parameter. The
      // chain filters after cutting the page, so a page can come back empty
      // while more follow: keep going on next_key until one has something
      // to show (a few pages at most per call).
      let key = paginationKey;
      let active: Post[] = [];
      let next: string | null = null;
      for (let page = 0; page < EMPTY_PAGE_SKIPS; page++) {
        const res = await listPosts(
          { limit: "20", countTotal: true, reverse: true, ...(key ? { key } : {}) },
          { excludeProfileBios: true }
        );
        // Public feed: exclude deleted and moderation-hidden dreams. Authors
        // find their own hidden dreams under "My posts".
        active = (res.post || []).filter(
          (p) => p.status !== PostStatus.DELETED && p.status !== PostStatus.HIDDEN && !p.profile_bio
        );
        next = res.pagination?.next_key || null;
        if (active.length > 0 || !next) break;
        key = next;
      }
      setPosts((prev) => (paginationKey ? [...prev, ...active] : active));
      setNextKey(next);
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      if (paginationKey && pagingRef.current === paginationKey) pagingRef.current = null;
      setLoading(false);
    }
  }, []);

  useEffect(() => deferEffect(() => {
    fetchPosts();
  }), [fetchPosts]);

  // Pinned dreams come from the chain's pinned post index, so a pin shows
  // however far back its dream sits in the feed. Reloaded each time the list
  // comes back into view, since a dream can be pinned or unpinned from its
  // detail view. null means the query is unavailable (an older node, an
  // archive snapshot) and pins are read off the loaded feed pages instead.
  const [pinned, setPinned] = useState<Post[] | null>(null);
  const listVisible = !selectedPostId && !showCreate;
  useEffect(() => {
    if (!listVisible) return;
    let cancelled = false;
    listAllPinnedPosts()
      .then((res) => { if (!cancelled) setPinned(res); })
      .catch(() => { if (!cancelled) setPinned(null); });
    return () => { cancelled = true; };
  }, [listVisible]);

  // The feed with the pinned index applied: pinned dreams not yet paged in are
  // added, and each loaded dream takes its pin state from the index, so a
  // stale feed page can't show a dream as pinned after it was unpinned.
  const feedBase = useMemo(() => {
    const base = bondedOnly ? bondedPosts ?? [] : posts;
    if (!pinned) return base;
    const pinnedById = new Map(pinned.map((p) => [p.id, p]));
    const merged = base.map(
      (p) => pinnedById.get(p.id) ?? (p.pinned_by ? { ...p, pinned_by: "", pinned_at: "0" } : p)
    );
    // The bonded view stays limited to bonded dreams.
    if (bondedOnly) return merged;
    const loaded = new Set(base.map((p) => p.id));
    return [...pinned.filter((p) => !loaded.has(p.id)), ...merged];
  }, [posts, bondedOnly, bondedPosts, pinned]);

  // Load the bonded set when the Bonded filter is switched on: all author
  // bond stakes for blog posts, then the posts themselves (getPost is cached,
  // and bonds are few relative to posts).
  useEffect(() => {
    if (!bondedOnly) return;
    let cancelled = false;
    (async () => {
      try {
        const bonds: RepStake[] = [];
        let key: string | undefined;
        do {
          const res = await authorBondsByType(BLOG_AUTHOR_BOND, {
            limit: "200",
            ...(key ? { key } : {}),
          });
          bonds.push(...(res.bonds || []));
          key = res.pagination?.next_key || undefined;
        } while (key && !cancelled);
        if (cancelled) return;
        setBondMap(new Map(bonds.map((b) => [b.target_id, b])));
        const fetched = await Promise.all(
          bonds.map((b) => getPost(b.target_id).then((r) => r.post).catch(() => null))
        );
        if (cancelled) return;
        setBondedPosts(
          fetched.filter(
            (p): p is Post =>
              !!p && p.status !== PostStatus.DELETED && p.status !== PostStatus.HIDDEN && !p.profile_bio
          )
        );
      } catch {
        if (!cancelled) {
          setBondMap(new Map());
          setBondedPosts([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bondedOnly]);

  // Infinite scroll
  const nextKeyRef = useRef(nextKey);
  nextKeyRef.current = nextKey;
  const loadingRef = useRef(loading);
  loadingRef.current = loading;
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && nextKeyRef.current && !loadingRef.current) {
          fetchPosts(nextKeyRef.current);
        }
      },
      { rootMargin: "200px" }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [fetchPosts]);

  // The chain filters a page after cutting it (hidden dreams, profile bios),
  // so one can come back short or empty while more follow. The observer only
  // fires when the sentinel crosses into view, so if it is still in view once
  // a page has landed, ask for the next one here.
  useEffect(() => deferEffect(() => {
    if (loading || error || !nextKey || bondedOnly) return;
    const el = sentinelRef.current;
    if (!el) return;
    const { top, bottom } = el.getBoundingClientRect();
    // A sentinel that is not laid out (list hidden) reports an empty rect.
    if (top === 0 && bottom === 0) return;
    if (top <= window.innerHeight + 200) fetchPosts(nextKey);
  }), [loading, error, nextKey, bondedOnly, posts.length, fetchPosts]);

  // Author names for the search box, so a query matches the name a dream is
  // shown under as well as the address.
  const searching = searchQuery.trim() !== "";
  const authorAddresses = useMemo(
    () => [...posts, ...(bondedPosts ?? []), ...(pinned ?? [])].map((p) => p.creator),
    [posts, bondedPosts, pinned]
  );
  const authorNames = useAuthorNames(authorAddresses, searching);

  // A search only sees the pages loaded so far, so keep paging while one is
  // active (up to a cap) instead of waiting for the reader to scroll.
  useEffect(() => deferEffect(() => {
    if (!searching || bondedOnly || !nextKey || loading || error) return;
    if (posts.length >= SEARCH_SCAN_LIMIT) return;
    fetchPosts(nextKey);
  }), [searching, bondedOnly, nextKey, loading, error, posts.length, fetchPosts]);

  const filteredAndSorted = useMemo(() => {
    let result = feedBase;
    if (filter === "my-posts" && address) {
      result = result.filter((p) => isMine(p.creator));
    } else if (filter === "members" && memberAddresses.size > 0) {
      result = result.filter((p) => memberAddresses.has(p.creator));
    }
    if (trustFilter && trustAddresses) {
      result = result.filter((p) => trustAddresses.has(p.creator));
    }
    if (tagFilter) {
      result = result.filter((p) => (p.tags || []).includes(tagFilter));
    }
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      result = result.filter((p) => {
        if (p.title?.toLowerCase().includes(q)) return true;
        if (p.body?.toLowerCase().includes(q)) return true;
        if (matchesAuthor(q, p.creator, authorNames)) return true;
        if ((p.tags || []).some((t) => t.toLowerCase().includes(q))) return true;
        return false;
      });
    }
    if (bondedOnly && bondMap && bondSort !== "date") {
      result = [...result].sort((a, b) => {
        const av = BigInt(bondMap.get(a.id)?.amount || "0");
        const bv = BigInt(bondMap.get(b.id)?.amount || "0");
        const cmp = av < bv ? -1 : av > bv ? 1 : 0;
        return bondSort === "high" ? -cmp : cmp;
      });
    } else if (sort === "oldest") {
      result = [...result].sort(
        (a, b) => parseInt(a.created_at, 10) - parseInt(b.created_at, 10)
      );
    } else if (bondedOnly) {
      // The bonded list comes from the bond index (ordered by post id), not
      // the reverse-paginated feed, so "newest first" needs an explicit sort.
      result = [...result].sort(
        (a, b) => parseInt(b.created_at, 10) - parseInt(a.created_at, 10)
      );
    }
    return result;
  }, [feedBase, filter, sort, memberAddresses, address, isMine, trustFilter, trustAddresses, tagFilter, searchQuery, authorNames, bondedOnly, bondMap, bondSort]);

  // Pinned dreams lead the feed, most recently pinned first: the first is the
  // featured card and the rest head the list. feedBase already carries every
  // pinned dream (see the pinned index above), and the feed's filters apply to
  // them like any other dream.
  const pinnedPosts = useMemo(
    () =>
      filteredAndSorted
        .filter((p) => !!p.pinned_by)
        .sort((a, b) => parseInt(b.pinned_at || "0", 10) - parseInt(a.pinned_at || "0", 10)),
    [filteredAndSorted]
  );
  const featured = pinnedPosts[0] || null;
  const listPostsData = useMemo(
    () => [...pinnedPosts.slice(1), ...filteredAndSorted.filter((p) => !p.pinned_by)],
    [filteredAndSorted, pinnedPosts]
  );

  const myPostCount = address
    ? posts.filter((p) => isMine(p.creator)).length
    : 0;
  const memberPostCount = posts.filter((p) => memberAddresses.has(p.creator)).length;

  const sidebarFilters = (
    <>
      <SidebarSection label="Feed" open={feedOpen} onToggle={() => setFeedOpen(!feedOpen)}>
        <button
          type="button"
          className={`sd-side-item dream-item${filter === "all" ? " active" : ""}`}
          onClick={() => setFilter("all")}
        >
          <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M4 6h16M4 12h16M4 18h10" />
          </svg>
          All dreams <span className="badge">{posts.length}</span>
        </button>
        <button
          type="button"
          className={`sd-side-item dream-item${filter === "members" ? " active" : ""}`}
          onClick={() => setFilter("members")}
        >
          <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M19 8v6M22 11h-6" />
          </svg>
          Members <span className="badge">{memberPostCount}</span>
        </button>
        {connected && (
          <button
            type="button"
            className={`sd-side-item dream-item${filter === "my-posts" ? " active" : ""}`}
            onClick={() => setFilter("my-posts")}
          >
            <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <circle cx="12" cy="8" r="4" />
              <path d="M4 21a8 8 0 0 1 16 0" />
            </svg>
            My dreams <span className="badge">{myPostCount}</span>
          </button>
        )}
        <button
          type="button"
          className={`sd-side-item dream-item${bondedOnly ? " active" : ""}`}
          onClick={() => setBondedOnly((v) => !v)}
          title={`Dreams whose author locked a ${dream} bond`}
        >
          <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M12 3l7 4v5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V7l7-4z" />
          </svg>
          Bonded{bondedOnly && bondMap ? <span className="badge">{bondMap.size}</span> : null}
        </button>
      </SidebarSection>

      <SidebarSection label="Trust level" open={trustOpen} onToggle={() => setTrustOpen(!trustOpen)}>
        <div className="sd-side-pills">
          {TRUST_LEVELS.map((t) => {
            const selectedRank = TRUST_LEVELS.find((x) => x.key === trustFilter)?.rank ?? null;
            const included = selectedRank !== null && t.rank >= selectedRank;
            const isSelected = trustFilter === t.key;
            const dim = selectedRank !== null && !included;
            return (
              <button
                key={t.key}
                type="button"
                className={`sd-pill ${t.cls}`}
                style={{ opacity: dim ? 0.4 : 1, outline: isSelected ? "1px solid currentColor" : "none" }}
                onClick={() => setTrustFilter(isSelected ? null : t.key)}
                title={`${t.label} and above`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </SidebarSection>

      {(tagList.length > 0 || canCreateTagHere) && (
        <SidebarSection
          label="Tags"
          open={tagsOpen}
          onToggle={() => setTagsOpen(!tagsOpen)}
        >
          <div className="sd-side-pills">
            {visibleTags.map((t) => {
              const isActive = tagFilter === t;
              const dim = tagFilter !== null && !isActive;
              return (
                <button
                  key={t}
                  type="button"
                  className="sd-pill tag"
                  style={{ opacity: dim ? 0.4 : 1, outline: isActive ? "1px solid currentColor" : "none" }}
                  onClick={() => setTagFilter(isActive ? null : t)}
                >
                  #{t}
                </button>
              );
            })}
            {hiddenTagCount > 0 && (
              <button
                type="button"
                className="sd-pill tag-neutral"
                onClick={() => setTagsExpanded((v) => !v)}
              >
                {tagsExpanded ? "Show less" : `+${hiddenTagCount} more`}
              </button>
            )}
            {canCreateTagHere && (
              <button
                type="button"
                className="sd-pill tag-neutral"
                title="MsgCreateTag"
                onClick={() => setShowCreateTag(true)}
              >
                + New tag
              </button>
            )}
          </div>
        </SidebarSection>
      )}
    </>
  );

  const primaryAction = {
    label: "New dream",
    variant: "dream" as const,
    onClick: () => setShowCreate(true),
    disabled: !connected,
    title: connected ? "MsgCreatePost" : "Connect a wallet to create a dream",
  };

  // The URL is written with history.pushState, not router.push. router.push
  // only changes the address bar once its navigation transition commits, and
  // on this page that could lag or never land, leaving ?post= behind after
  // Back so a refresh reopened the dream. pushState is synchronous, and Next
  // keeps useSearchParams in step with it.
  const handleSelectPost = (p: Post) => {
    setSelectedPostId(p.id);
    window.history.pushState(null, "", `/imaginarium?post=${p.id}`);
  };
  const handleBackFromDetail = () => {
    setSelectedPostId(null);
    window.history.pushState(null, "", "/imaginarium");
  };

  const toolbar = !showCreate && !selectedPostId && (
    <ContentToolbar
      segments={
        <>
          <button className={filter === "all" ? "on" : ""} onClick={() => setFilter("all")}>
            All dreams
          </button>
          <button className={filter === "members" ? "on" : ""} onClick={() => setFilter("members")}>
            Members
          </button>
          {connected && (
            <button className={filter === "my-posts" ? "on" : ""} onClick={() => setFilter("my-posts")}>
              My dreams
            </button>
          )}
        </>
      }
      searchPlaceholder="Search dreams, tags, or authors…"
      searchValue={searchQuery}
      onSearchChange={setSearchQuery}
      searchRef={searchRef}
      sort={sort}
      onSortChange={setSort}
      extraFilters={
        bondedOnly ? (
          <select
            className="sd-select"
            value={bondSort}
            onChange={(e) => setBondSort(e.target.value as BondSortOption)}
            title="Order bonded dreams"
          >
            <option value="date">By date</option>
            <option value="high">Highest bond</option>
            <option value="low">Lowest bond</option>
          </select>
        ) : null
      }
      primaryAction={primaryAction}
    />
  );

  return (
    <>
    {showCreateTag && (
      <CreateTagForm
        existing={tagList}
        onClose={() => setShowCreateTag(false)}
        onCreated={(name) => {
          setTagList((prev) => (prev.includes(name) ? prev : [...prev, name]));
          loadTags();
        }}
      />
    )}
    <ContentPageLayout
      title="Imaginarium"
      subtitle="Personal dreams, reflections, and self-published works from members"
      sidebar={sidebarFilters}
      toolbar={toolbar}
      railCards={
        <>
          <TrendingCard posts={posts.slice(0, 5)} onSelect={handleSelectPost} />
          <ActiveVoicesCard posts={posts} />
          <SessionKeyCard
            sessionActive={sessionActive}
            granteeAddr={activeSession?.grantee || null}
          />
        </>
      }
    >
      {selectedPostId ? (
        <DreamDetail
          postId={selectedPostId}
          onBack={handleBackFromDetail}
          onTagClick={(t) => {
            setTagFilter(t);
            handleBackFromDetail();
          }}
        />
      ) : showCreate ? (
        <CreatePostForm
          fromCopy={fromCopy}
          onFromCopyAdded={() => dropParams("copy")}
          onCreated={closeCreate}
          onCancel={closeCreate}
        />
      ) : (
        <>
          {error ? (
            <ErrorState error={error} onRetry={() => fetchPosts()} className="mb-5" />
          ) : null}

          {featured && <FeaturedPost post={featured} onSelect={handleSelectPost} />}

          {(loading && posts.length === 0) || (bondedOnly && bondedPosts === null) ? (
            <PostRowSkeleton />
          ) : listPostsData.length === 0 && !featured ? (
            <EmptyState
              connected={connected}
              filter={filter}
              hasAnyPosts={posts.length > 0}
              onShowAll={() => setFilter("all")}
              onCreate={() => setShowCreate(true)}
            />
          ) : (
            <>
              <div className="sd-post-list">
                {listPostsData.map((p) => (
                  <PostRow
                    key={p.id}
                    post={p}
                    onSelect={handleSelectPost}
                    onTagClick={(t) => setTagFilter((cur) => (cur === t ? null : t))}
                    bondAmount={bondMap?.get(p.id)?.amount}
                  />
                ))}
              </div>
              <div ref={sentinelRef} style={{ height: 1 }} />
              {loading && posts.length > 0 && <PostRowSkeleton />}
              {!bondedOnly && !nextKey && posts.length > 0 && (
                <div className="sd-load-more">
                  End of feed{endOfFeedHeight ? ` · block ${Number(endOfFeedHeight).toLocaleString("en-US")}` : ""}
                </div>
              )}
            </>
          )}

          {membersLoading && filter === "members" && posts.length > 0 && (
            <div className="sd-load-more">Loading members…</div>
          )}
        </>
      )}
    </ContentPageLayout>
    </>
  );
}

function FeaturedPost({ post, onSelect }: { post: Post; onSelect: (p: Post) => void }) {
  const scanned = useScannedBody({
    kind: "blog-post",
    id: post.id,
    body: post.body,
    media_flags: post.media_flags,
    body_hash: post.body_hash,
    author: post.creator,
  });
  // The dream's first image fills the art panel once it may load; until
  // then, and whenever it may not, the panel keeps its gradient.
  const cover = scanned.status === "show" ? firstImage(scanned.text, bodyFormat(post.content_type)) : null;
  const coverSrc = useCardImage(cover?.uri || "");
  const preview = scanned.status === "show" ? previewText(scanned.text, { skipFirstImage: !!coverSrc, format: bodyFormat(post.content_type), title: post.title }) : "";
  const [counts, setCounts] = useState<ReactionCounts | null>(null);
  useEffect(() => {
    getReactionCounts(post.id)
      .then((r) => setCounts(r.counts))
      .catch(() => {});
  }, [post.id]);
  return (
    <button
      type="button"
      onClick={() => onSelect(post)}
      className="sd-featured"
      style={{ background: "none", border: 0, padding: 0, cursor: "pointer", width: "100%", textAlign: "left", font: "inherit" }}
    >
      <div className="art">
        {coverSrc ? (
          // A verified blob URL, so next/image has nothing to optimise. It
          // fills the panel, cropped, and sits over the gradient and its grid.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={coverSrc}
            alt={cover?.alt || ""}
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", maxWidth: "none", objectFit: "cover" }}
          />
        ) : (
          <div className="glyph">
            <div className="frame">
              <b>◆ Pinned · Council memo</b>
              <span className="hash">{formatTime(post.created_at)}</span>
            </div>
          </div>
        )}
      </div>
      <div className="body">
        <div className="meta-row">
          <span className="pin">◆ Pinned</span>
          <span>·</span>
          <span>{timeAgo(post.created_at)}</span>
        </div>
        <h2>{post.title}</h2>
        {scanned.status !== "show" ? (
          <p>
            <ContentNotice status={scanned.status} reason={scanned.reason} noun="dream" compact />
          </p>
        ) : (
          preview && <p>{preview}</p>
        )}
        <span className="more">Read more →</span>
        <div className="foot">
          <div className="who">
            <MemberAvatar address={post.creator} nested />
            <div>
              <div className="name"><CopyableAddress address={post.creator} resolveName nested /></div>
              {!isAnonymousAddress(post.creator) && (
                <CopyableAddress className="addr" address={post.creator} nested style={{ display: "block" }} />
              )}
            </div>
          </div>
          <div className="stats">
            {countToNum(post.reply_count) > 0 && (
              <span>💬 {countToNum(post.reply_count)} replies</span>
            )}
            {counts &&
              Object.values(ReactionType).map((rt) => {
                const info = REACTION_INFO[rt];
                const key = `${rt.replace("REACTION_TYPE_", "").toLowerCase()}_count` as keyof ReactionCounts;
                const n = countToNum(counts[key]);
                if (n === 0) return null;
                return (
                  <span key={rt}>
                    {info.emoji} {n}
                  </span>
                );
              })}
          </div>
        </div>
      </div>
    </button>
  );
}

function TrendingCard({ posts, onSelect }: { posts: Post[]; onSelect: (p: Post) => void }) {
  return (
    <div className="sd-rail-card dreams">
      <h5>
        Trending onchain
        <span className="live">
          <span className="d" />
          live
        </span>
      </h5>
      {posts.length === 0 && (
        <div style={{ fontSize: 12, color: "var(--ink-soft)", padding: "4px 0" }}>
          No dreams yet.
        </div>
      )}
      {posts.map((p, i) => (
        <button
          key={p.id}
          type="button"
          onClick={() => onSelect(p)}
          className="sd-trend-row"
          style={{ background: "transparent", border: 0, width: "100%", textAlign: "left", cursor: "pointer" }}
        >
          <span className="num">{String(i + 1).padStart(2, "0")}</span>
          <span className="title">{p.title}</span>
          <span className="c">{p.reply_count}</span>
        </button>
      ))}
    </div>
  );
}

function ActiveVoicesCard({ posts }: { posts: Post[] }) {
  const voices = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of posts) map.set(p.creator, (map.get(p.creator) || 0) + 1);
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3);
  }, [posts]);

  return (
    <div className="sd-rail-card">
      <h5>Active voices this week</h5>
      {voices.length === 0 ? (
        <div style={{ fontSize: 12, color: "var(--ink-soft)", padding: "4px 0" }}>
          No voices yet.
        </div>
      ) : (
        voices.map(([addr, count]) => (
          <ActiveVoiceRow key={addr} addr={addr} count={count} />
        ))
      )}
    </div>
  );
}

function ActiveVoiceRow({ addr, count }: { addr: string; count: number }) {
  return (
    <div className="sd-member-row">
      <MemberAvatar address={addr} size="sm" />
      <div className="info">
        <CopyableAddress className="addr" address={addr} resolveName />
        <div className="meta">{count} {count === 1 ? "dream" : "dreams"}</div>
      </div>
    </div>
  );
}

function SessionKeyCard({
  sessionActive,
  granteeAddr,
}: {
  sessionActive: boolean;
  granteeAddr: string | null;
}) {
  return (
    <div className="sd-rail-card">
      <h5>Your session key</h5>
      <div style={{ fontSize: 12, color: "var(--ink-soft)", lineHeight: 1.55 }}>
        {sessionActive && granteeAddr ? (
          <>
            Granted to{" "}
            <CopyableAddress className="sd-pill trust-core" style={{ fontFamily: "var(--font-geist-mono)" }} address={granteeAddr} />{" "}
            with <span style={{ color: "var(--ink)" }}>CreatePost · CreateReply · React</span>.
          </>
        ) : (
          <>
            No active session. Visit{" "}
            <Link href="/permissions?new=session" style={{ color: "var(--violet-hi)" }}>
              Permissions
            </Link>{" "}
            to create a scoped key for bots or agents.
          </>
        )}
      </div>
    </div>
  );
}

function PostRowSkeleton() {
  return (
    <div className="sd-post-list">
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          className="sd-post"
          style={{ cursor: "default", pointerEvents: "none", opacity: 0.7 }}
        >
          <div className="who-col">
            <div className="sd-avatar" style={{ background: "var(--panel-2)" }} />
          </div>
          <div className="body-col">
            <div className="head">
              <span className="addr" style={{ width: 120, background: "var(--panel-2)", borderRadius: 4 }}>
                &nbsp;
              </span>
            </div>
            <h3 style={{ background: "var(--panel-2)", color: "transparent", borderRadius: 4, display: "inline-block", width: "60%" }}>
              &nbsp;
            </h3>
            <p className="excerpt" style={{ background: "var(--panel-2)", color: "transparent", borderRadius: 4 }}>
              &nbsp;
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}

function EmptyState({
  connected,
  filter,
  hasAnyPosts,
  onShowAll,
  onCreate,
}: {
  connected: boolean;
  filter: FilterOption;
  hasAnyPosts: boolean;
  onShowAll: () => void;
  onCreate: () => void;
}) {
  return (
    <div
      style={{
        background: "var(--panel)",
        border: "1px dashed var(--rule-strong)",
        borderRadius: "var(--r-lg)",
        padding: "48px 24px",
        textAlign: "center",
        color: "var(--ink-mute)",
      }}
    >
      <p style={{ margin: 0 }}>
        {filter === "members" && hasAnyPosts
          ? "No member dreams found"
          : filter === "my-posts"
            ? "You haven't published a dream yet"
            : "No dreams yet"}
      </p>
      {filter === "members" && hasAnyPosts ? (
        <button
          onClick={onShowAll}
          style={{
            marginTop: 12,
            background: "transparent",
            border: 0,
            color: "#fff",
            cursor: "pointer",
            fontSize: 13,
          }}
        >
          Show all dreams
        </button>
      ) : connected ? (
        <button
          type="button"
          onClick={onCreate}
          style={{
            display: "inline-block",
            marginTop: 12,
            background: "transparent",
            border: 0,
            color: "#fff",
            cursor: "pointer",
            fontSize: 13,
          }}
        >
          {filter === "my-posts" ? "Publish your first dream" : "Publish the first dream"}
        </button>
      ) : null}
    </div>
  );
}
