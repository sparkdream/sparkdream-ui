"use client";

import StakeOnTarget from "@/components/StakeOnTarget";
import { StakeTargetType } from "@/types/rep";
import { Suspense, useState, useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useWallet } from "@/contexts/WalletContext";
import { listCategories as fetchForumCategories, listForumPosts, listTags, getAllMembers } from "@/lib/api";
import { TrustLevel } from "@/types/rep";
import CategoryList from "@/components/forum/CategoryList";
import ThreadList from "@/components/forum/ThreadList";
import ThreadDetail from "@/components/forum/ThreadDetail";
import CreatePostForm from "@/components/forum/CreatePostForm";
import { parseSubject } from "@/lib/subjects";
import BountyList from "@/components/forum/BountyList";
import SentinelPanel from "@/components/forum/SentinelPanel";
import {
  ContentPageLayout,
  ContentToolbar,
  SidebarSection,
} from "@/components/layout/ContentPageLayout";
import ConnectPrompt from "@/components/layout/ConnectPrompt";
import CopyableAddress from "@/components/CopyableAddress";
import MemberAvatar from "@/components/MemberAvatar";
import { useLocalStorageBoolean } from "@/hooks/useLocalStorageBoolean";
import { useSearchShortcut } from "@/hooks/useSearchShortcut";
import { useCommonsCouncil } from "@/hooks/useCommonsCouncil";
import { useIsEligibleSentinel } from "@/hooks/useIsEligibleSentinel";
import { PostStatus } from "@/types/forum";
import type { ForumPost } from "@/types/forum";
import type { Category } from "@/types/commons";
import { useDreamDenom } from "@/hooks/useDreamDenom";
import ScannedText from "@/components/content/ScannedText";
import { bodyFormat, previewText } from "@/lib/contentScan/bodyFormat";
import { deferEffect } from "@/lib/deferEffect";

type View =
  | "all-threads"
  | "categories"
  | "category-threads"
  | "top-posts"
  | "bonded"
  | "polls"
  | "flagged"
  | "create"
  | "my-posts"
  | "active-bounties"
  | "my-bounties"
  | "sentinel"
  | "thread-detail";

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

export default function SwarmPage() {
  return (
    <Suspense fallback={null}>
      <SwarmPageInner />
    </Suspense>
  );
}

function SwarmPageInner() {
  const dream = useDreamDenom();
  const searchParams = useSearchParams();
  // The URL `?thread=<id>` mirrors the open spark so a reload/share/deep-link
  // keeps the user on it. `?thread=<id>` is digit-restricted (root-post ids are
  // uint64). We render off local state rather than `useSearchParams()` directly:
  // a soft `router.push` to the same pathname (e.g. clicking Back) doesn't
  // always re-fire the hook, which would leave the detail view stuck open. The
  // click handlers update state synchronously and the effect below resyncs from
  // the URL for reload/back-forward/deep-link.
  const threadParam = searchParams.get("thread");
  const urlThreadId = threadParam && /^\d+$/.test(threadParam) ? threadParam : null;
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(urlThreadId);
  useEffect(() => deferEffect(() => {
    setSelectedThreadId(urlThreadId);
  }), [urlThreadId]);
  const { connected, ready, sessionActive, activeSession, address } = useWallet();
  const { isOpsCommitteeMember } = useCommonsCouncil(address);
  // The Flagged feed surfaces community-reported sparks; it's a moderation tool,
  // so it's visible only to those who can act on it — eligible forum sentinels
  // and the Commons Operations Committee.
  const isEligibleSentinel = useIsEligibleSentinel(address);
  const canModerate = isEligibleSentinel || isOpsCommitteeMember;

  // `?new=1&subject=<ref>` opens the new-spark form about a piece of content
  // (the "Start a discussion" link on that content's page). The subject is a
  // content reference such as "rep/project/5"; anything else is dropped.
  const subjectParam = searchParams.get("subject");
  const urlSubject = subjectParam && parseSubject(subjectParam) ? subjectParam : null;
  const urlNew = searchParams.get("new") === "1" && !urlThreadId;
  const [view, setView] = useState<View>(urlNew ? "create" : "all-threads");
  const [createSubject, setCreateSubject] = useState<string | null>(urlNew ? urlSubject : null);
  useEffect(() => deferEffect(() => {
    if (!urlNew) return;
    setCreateSubject(urlSubject);
    setView("create");
  }), [urlNew, urlSubject]);
  const [discussionsOpen, setDiscussionsOpen] = useLocalStorageBoolean("swarm-discussions-open", true);
  const [bountiesOpen, setBountiesOpen] = useLocalStorageBoolean("swarm-bounties-open", true);
  const [moderationOpen, setModerationOpen] = useLocalStorageBoolean("swarm-moderation-open", true);
  const [trustOpen, setTrustOpen] = useLocalStorageBoolean("swarm-trust-open", true);
  const [tagsOpen, setTagsOpen] = useLocalStorageBoolean("swarm-tags-open", true);

  const [selectedCategory, setSelectedCategory] = useState<Category | null>(null);
  const [listKey, setListKey] = useState(0);
  // An open thread overrides in-memory `view` so the detail always renders.
  const effectiveView: View = selectedThreadId ? "thread-detail" : view;

  const [searchQuery, setSearchQuery] = useState("");
  const [sort, setSort] = useState<"newest" | "oldest">("newest");
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [memberRanks, setMemberRanks] = useState<Map<string, number>>(new Map());
  const [trustFilter, setTrustFilter] = useState<string | null>(null);
  const [tagsExpanded, setTagsExpanded] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  useSearchShortcut(searchRef);

  // Page-level spark feed for rail cards (Trending / Active voices).
  const [railSparks, setRailSparks] = useState<ForumPost[]>([]);

  // Tags surfaced in the sidebar. Sourced from the on-chain rep tag registry
  // so the filter is visible even before any sparks have been tagged.
  const [tagList, setTagList] = useState<string[]>([]);
  useEffect(() => {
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

  // Member roster for the trust-level filter. Trust filtering is "selected
  // level and above", computed client-side from each member's trust_level
  // (one cached roster walk instead of one members_by_trust_level query per
  // level — see getAllMembers).
  useEffect(() => {
    getAllMembers()
      .then((members) => {
        setMemberRanks(new Map(members.map((m) => [m.address, TRUST_RANK[m.trust_level] ?? 0])));
      })
      .catch(() => {});
  }, []);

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

  const TOP_TAGS = 5;
  const visibleTags = useMemo(() => {
    if (tagsExpanded) return tagList;
    const top = tagList.slice(0, TOP_TAGS);
    if (tagFilter && !top.includes(tagFilter) && tagList.includes(tagFilter)) {
      return [...top, tagFilter];
    }
    return top;
  }, [tagList, tagsExpanded, tagFilter]);
  const hiddenCount = Math.max(0, tagList.length - TOP_TAGS);

  useEffect(() => {
    listForumPosts({ limit: "20", reverse: true })
      .then((res) => {
        // Trending/Active rail cards are public surfaces: exclude hidden posts
        // (and deleted) the same way the main feed does. Moderators see hidden
        // posts via the Sentinel panel, not here.
        const roots = (res.post || []).filter(
          (p) =>
            (p.parent_id === "0" || !p.parent_id) &&
            p.status !== PostStatus.DELETED &&
            p.status !== PostStatus.HIDDEN
        );
        setRailSparks(roots);
      })
      .catch(() => setRailSparks([]));
  }, [listKey]);

  const switchView = (v: View) => {
    setView(v);
    // Leaving the new-spark form drops the subject a deep link brought, and
    // the link's params with it.
    if (v !== "create") setCreateSubject(null);
    if (urlNew && !selectedThreadId) window.history.replaceState(null, "", "/swarm");
    if (v !== "category-threads") setSelectedCategory(null);
    // When switching away from the detail via the sidebar (instead of the Back
    // button), close it synchronously and strip the URL param so the chosen
    // view actually renders.
    if (selectedThreadId) {
      setSelectedThreadId(null);
      window.history.pushState(null, "", "/swarm");
    }
  };

  const handleSelectCategory = (cat: Category) => {
    setSelectedCategory(cat);
    setView("category-threads");
  };

  const handleSelectThread = (post: ForumPost) => {
    const rootId = !post.root_id || post.root_id === "0" ? post.post_id : post.root_id;
    setSelectedThreadId(rootId);
    window.history.pushState(null, "", `/swarm?thread=${rootId}`);
  };

  const handleSelectThreadById = (threadId: string) => {
    setSelectedThreadId(threadId);
    window.history.pushState(null, "", `/swarm?thread=${threadId}`);
  };

  const handleBackFromThread = () => {
    setSelectedThreadId(null);
    setView(selectedCategory ? "category-threads" : "all-threads");
    window.history.pushState(null, "", "/swarm");
  };

  const handleCreated = () => {
    setListKey((k) => k + 1);
    switchView("all-threads");
  };

  if (!ready) {
    return (
      <div className="sd-page">
        <div className="mb-8">
          <div className="h-7 w-36 animate-pulse rounded bg-zinc-800" />
          <div className="mt-2 h-4 w-56 animate-pulse rounded bg-zinc-800/60" />
        </div>
      </div>
    );
  }

  const sidebarFilters = (
    <>
      <SidebarSection
        label="Discussions"
        open={discussionsOpen}
        onToggle={() => setDiscussionsOpen(!discussionsOpen)}
      >
        <button
          type="button"
          className={`sd-side-item spark-item${effectiveView === "all-threads" || effectiveView === "thread-detail" ? " active" : ""}`}
          onClick={() => switchView("all-threads")}
        >
          <svg className="ic" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 2s4 4.5 4 8.5a4 4 0 01-8 0c0-1.2.4-2.2.9-3-.2 1.6-1.4 2.5-1.4 4.2A5.5 5.5 0 0013 17.5c3 0 5.5-2.5 5.5-5.8 0-4-2-6.5-3.5-8.2C13.8 2.3 12 2 12 2z" />
          </svg>
          All sparks
        </button>
        <button
          type="button"
          className={`sd-side-item${effectiveView === "categories" || effectiveView === "category-threads" ? " active" : ""}`}
          onClick={() => switchView("categories")}
        >
          <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z" />
          </svg>
          Categories
        </button>
        <button
          type="button"
          className={`sd-side-item spark-item${effectiveView === "top-posts" ? " active" : ""}`}
          onClick={() => switchView("top-posts")}
        >
          <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
          </svg>
          Top sparks
        </button>
        <button
          type="button"
          className={`sd-side-item spark-item${effectiveView === "my-posts" ? " active" : ""}`}
          onClick={() => switchView("my-posts")}
        >
          <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <circle cx="12" cy="8" r="4" />
            <path d="M4 21a8 8 0 0 1 16 0" />
          </svg>
          My sparks
        </button>
        <button
          type="button"
          className={`sd-side-item spark-item${effectiveView === "bonded" ? " active" : ""}`}
          onClick={() => switchView("bonded")}
          title={`Sparks whose author locked a ${dream} bond`}
        >
          <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M12 3l7 4v5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V7l7-4z" />
          </svg>
          Bonded
        </button>
        <button
          type="button"
          className={`sd-side-item spark-item${effectiveView === "polls" ? " active" : ""}`}
          onClick={() => switchView("polls")}
          title="Sparks with an open member poll"
        >
          <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M4 6h10M4 12h16M4 18h7" strokeLinecap="round" />
          </svg>
          Polls
        </button>
        {canModerate && (
          <button
            type="button"
            className={`sd-side-item spark-item${effectiveView === "flagged" ? " active" : ""}`}
            onClick={() => switchView("flagged")}
            title="Sparks the community flagged for moderator review"
          >
            <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M4 21V4m0 0l8 2 8-2v10l-8 2-8-2" />
            </svg>
            Flagged
          </button>
        )}
      </SidebarSection>

      <SidebarSection
        label="Bounties"
        open={bountiesOpen}
        onToggle={() => setBountiesOpen(!bountiesOpen)}
      >
        <button
          type="button"
          className={`sd-side-item${effectiveView === "active-bounties" ? " active" : ""}`}
          onClick={() => switchView("active-bounties")}
        >
          <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M12 6v12m-3-2.818l.879.659c1.171.879 3.07.879 4.242 0 1.172-.879 1.172-2.303 0-3.182C13.536 12.219 12.768 12 12 12c-.725 0-1.45-.22-2.003-.659-1.106-.879-1.106-2.303 0-3.182s2.9-.879 4.006 0l.415.33M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          Active
        </button>
        <button
          type="button"
          className={`sd-side-item${effectiveView === "my-bounties" ? " active" : ""}`}
          onClick={() => switchView("my-bounties")}
        >
          <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M21 11.25v8.25a1.5 1.5 0 01-1.5 1.5H5.25a1.5 1.5 0 01-1.5-1.5v-8.25M12 4.875A2.625 2.625 0 109.375 7.5H12m0-2.625V7.5m0-2.625A2.625 2.625 0 1114.625 7.5H12m0 0V21m-8.625-9.75h18c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125h-18c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125z" />
          </svg>
          My bounties
        </button>
      </SidebarSection>

      <SidebarSection
        label="Moderation"
        open={moderationOpen}
        onToggle={() => setModerationOpen(!moderationOpen)}
      >
        <button
          type="button"
          className={`sd-side-item${effectiveView === "sentinel" ? " active" : ""}`}
          onClick={() => switchView("sentinel")}
        >
          <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" />
          </svg>
          Sentinel
        </button>
      </SidebarSection>

      <SidebarSection
        label="Trust level"
        open={trustOpen}
        onToggle={() => setTrustOpen(!trustOpen)}
      >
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

      {tagList.length > 0 && (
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
            {hiddenCount > 0 && (
              <button
                type="button"
                className="sd-pill tag-neutral"
                onClick={() => setTagsExpanded((v) => !v)}
              >
                {tagsExpanded ? "Show less" : `+${hiddenCount} more`}
              </button>
            )}
          </div>
          {/* Tag stakes share in DREAM from initiatives with that tag; the
              chain takes them on registered tags only, which tagList is. */}
          {tagFilter && tagList.includes(tagFilter) && (
            <StakeOnTarget
              compact
              key={tagFilter}
              className="mt-3"
              targetType={StakeTargetType.TAG}
              targetIdentifier={tagFilter}
            />
          )}
        </SidebarSection>
      )}
    </>
  );

  const primaryAction = {
    label: "New spark",
    variant: "spark" as const,
    onClick: () => switchView("create"),
    disabled: !connected,
    title: connected ? "MsgCreatePost" : "Connect a wallet to create a spark",
  };

  const showToolbar =
    view !== "thread-detail" && view !== "create" && view !== "sentinel";

  const toolbar = showToolbar ? (
    <ContentToolbar
      segments={
        <>
          <button
            className={effectiveView === "all-threads" ? "on" : ""}
            onClick={() => switchView("all-threads")}
          >
            All sparks
          </button>
          <button
            className={effectiveView === "top-posts" ? "on" : ""}
            onClick={() => switchView("top-posts")}
          >
            Top sparks
          </button>
          <button
            className={effectiveView === "my-posts" ? "on" : ""}
            onClick={() => switchView("my-posts")}
          >
            My sparks
          </button>
        </>
      }
      searchPlaceholder="Search sparks, tags, or authors…"
      searchValue={searchQuery}
      onSearchChange={setSearchQuery}
      searchRef={searchRef}
      sort={sort}
      onSortChange={setSort}
      primaryAction={primaryAction}
    />
  ) : null;

  return (
    <ContentPageLayout
      title="Swarm"
      subtitle="Community discussions, bounties, and moderation"
      sidebar={sidebarFilters}
      toolbar={toolbar}
      railCards={
        <>
          <TrendingSparksCard sparks={railSparks.slice(0, 5)} onSelect={handleSelectThread} />
          <ActiveSparkVoicesCard sparks={railSparks} />
          <SessionKeyCard
            sessionActive={sessionActive}
            granteeAddr={activeSession?.grantee || null}
          />
        </>
      }
    >
      {effectiveView === "all-threads" && (
        <ThreadList
          key={`all-${listKey}`}
          mode="all"
          onSelectThread={handleSelectThread}
          tagFilter={tagFilter}
          search={searchQuery}
          sort={sort}
          trustAddresses={trustAddresses}
          onCreate={connected ? () => switchView("create") : undefined}
        />
      )}
      {effectiveView === "categories" && (
        <div>
          {isOpsCommitteeMember && (
            <div className="mb-4 flex items-center justify-between rounded-xl border border-indigo-500/30 bg-indigo-600/10 px-4 py-3">
              <div className="text-sm">
                <div className="font-medium text-indigo-300">Commons Operations Committee</div>
                <div className="text-xs text-zinc-400">
                  Propose a new Swarm category. Submitting opens a vote in the COC group.
                </div>
              </div>
              <Link
                href="/governance?group=Commons%20Operations%20Committee&action=create-category"
                className="sd-btn sd-btn-primary"
              >
                New category
              </Link>
            </div>
          )}
          <CategoryList onSelectCategory={handleSelectCategory} />
        </div>
      )}
      {effectiveView === "category-threads" && selectedCategory && (
        <div>
          <button
            onClick={() => switchView("categories")}
            className="mb-4 flex items-center gap-1 text-sm text-zinc-400 transition-colors hover:text-zinc-200"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
            </svg>
            All categories
          </button>
          <ThreadList
            key={`cat-${selectedCategory.category_id}-${listKey}`}
            mode="category"
            category={selectedCategory}
            onSelectThread={handleSelectThread}
            tagFilter={tagFilter}
            search={searchQuery}
            sort={sort}
            trustAddresses={trustAddresses}
          />
        </div>
      )}
      {effectiveView === "top-posts" && (
        <ThreadList
          key={`top-${listKey}`}
          mode="top"
          onSelectThread={handleSelectThread}
          tagFilter={tagFilter}
          search={searchQuery}
          sort={sort}
          trustAddresses={trustAddresses}
          onCreate={connected ? () => switchView("create") : undefined}
        />
      )}
      {effectiveView === "bonded" && (
        <ThreadList
          key={`bonded-${listKey}`}
          mode="bonded"
          onSelectThread={handleSelectThread}
          tagFilter={tagFilter}
          search={searchQuery}
          sort={sort}
          trustAddresses={trustAddresses}
          onCreate={connected ? () => switchView("create") : undefined}
        />
      )}
      {effectiveView === "polls" && (
        <ThreadList
          key={`polls-${listKey}`}
          mode="polls"
          onSelectThread={handleSelectThread}
          tagFilter={tagFilter}
          search={searchQuery}
          sort={sort}
          trustAddresses={trustAddresses}
          onCreate={connected ? () => switchView("create") : undefined}
        />
      )}
      {effectiveView === "flagged" && (
        canModerate ? (
          <ThreadList
            key={`flagged-${listKey}`}
            mode="flagged"
            onSelectThread={handleSelectThread}
            tagFilter={tagFilter}
            search={searchQuery}
            sort={sort}
            trustAddresses={trustAddresses}
          />
        ) : (
          <ConnectPrompt message="The flagged feed is available to sentinels and the operations committee." />
        )
      )}
      {effectiveView === "create" && (
        <CreateThreadView
          initialSubjects={createSubject ? [createSubject] : undefined}
          onCreated={handleCreated}
          onCancel={() => switchView("all-threads")}
        />
      )}
      {effectiveView === "my-posts" && (
        connected ? (
          <ThreadList
            key={`my-${listKey}`}
            mode="my-posts"
            onSelectThread={handleSelectThread}
            tagFilter={tagFilter}
            search={searchQuery}
            sort={sort}
            trustAddresses={trustAddresses}
            onCreate={() => switchView("create")}
          />
        ) : (
          <ConnectPrompt message="Connect your wallet to see your sparks." />
        )
      )}
      {effectiveView === "active-bounties" && (
        <BountyList mode="active" onSelectThread={handleSelectThreadById} />
      )}
      {effectiveView === "my-bounties" && (
        connected ? (
          <BountyList mode="my" onSelectThread={handleSelectThreadById} />
        ) : (
          <ConnectPrompt message="Connect your wallet to see your bounties." />
        )
      )}
      {effectiveView === "sentinel" && (
        connected ? (
          <SentinelPanel />
        ) : (
          <ConnectPrompt message="Connect your wallet to access Sentinel moderation." />
        )
      )}
      {effectiveView === "thread-detail" && selectedThreadId && (
        <ThreadDetail
          threadId={selectedThreadId}
          onBack={handleBackFromThread}
        />
      )}
    </ContentPageLayout>
  );
}

/** Wrapper that fetches categories for the "New spark" form. */
function CreateThreadView({
  initialSubjects,
  onCreated,
  onCancel,
}: {
  initialSubjects?: string[];
  onCreated: () => void;
  onCancel: () => void;
}) {
  const [catId, setCatId] = useState("");
  const [categories, setCategories] = useState<Category[]>([]);
  const [loadingCats, setLoadingCats] = useState(true);

  useEffect(() => {
    fetchForumCategories()
      .then((res) => {
        const cats = res.category || [];
        setCategories(cats);
        if (cats.length > 0) {
          setCatId(cats[0].category_id);
        }
      })
      .catch(() => setCategories([]))
      .finally(() => setLoadingCats(false));
  }, []);

  if (loadingCats) {
    return <div className="h-48 animate-pulse sd-hull-tile rounded-xl" />;
  }

  return (
    <div>
      <div className="mb-4">
        <label className="mb-1.5 block text-sm font-medium text-zinc-300">Category</label>
        <select
          value={catId}
          onChange={(e) => setCatId(e.target.value)}
          className="sd-select"
        >
          {categories.map((c) => (
            <option key={c.category_id} value={c.category_id}>
              {c.title}
            </option>
          ))}
        </select>
      </div>
      {catId && (
        <CreatePostForm
          mode="thread"
          categoryId={catId}
          initialSubjects={initialSubjects}
          onCreated={onCreated}
          onCancel={onCancel}
        />
      )}
    </div>
  );
}

function TrendingSparksCard({ sparks, onSelect }: { sparks: ForumPost[]; onSelect: (p: ForumPost) => void }) {
  return (
    <div className="sd-rail-card sparks">
      <h5>
        Trending onchain
        <span className="live">
          <span className="d" />
          live
        </span>
      </h5>
      {sparks.length === 0 && (
        <div style={{ fontSize: 12, color: "var(--ink-soft)", padding: "4px 0" }}>
          No sparks yet.
        </div>
      )}
      {sparks.map((p, i) => {
        const preview = (raw: string) => {
          const text = previewText(raw, { format: bodyFormat(p.content_type) });
          return text.length > 48 ? text.slice(0, 48) + "…" : text || `Spark #${p.post_id}`;
        };
        const score = parseInt(p.upvote_count || "0", 10) - parseInt(p.downvote_count || "0", 10);
        return (
          <button
            key={p.post_id}
            type="button"
            onClick={() => onSelect(p)}
            className="sd-trend-row"
            style={{ background: "transparent", border: 0, width: "100%", textAlign: "left", cursor: "pointer" }}
          >
            <span className="num">{String(i + 1).padStart(2, "0")}</span>
            <span className="title">
              <ScannedText
                input={{
                  kind: "forum-post",
                  id: p.post_id,
                  body: p.content,
                  media_flags: p.media_flags,
                  body_hash: p.body_hash,
                  author: p.author,
                }}
                noun="spark"
                compact
                format={preview}
                as="span"
              />
            </span>
            <span className="c">{score}</span>
          </button>
        );
      })}
    </div>
  );
}

function ActiveSparkVoicesCard({ sparks }: { sparks: ForumPost[] }) {
  const voices = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of sparks) map.set(p.author, (map.get(p.author) || 0) + 1);
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3);
  }, [sparks]);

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
        <div className="meta">{count} {count === 1 ? "spark" : "sparks"}</div>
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
            with <span style={{ color: "var(--ink)" }}>SendSpark · SendReply · Vote</span>.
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
