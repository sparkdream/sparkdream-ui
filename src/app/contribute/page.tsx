"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useWallet } from "@/contexts/WalletContext";
import MemberProfile from "@/components/contribute/MemberProfile";
import MemberList from "@/components/contribute/MemberList";
import ProjectList from "@/components/contribute/ProjectList";
import InitiativeList from "@/components/contribute/InitiativeList";
import StakingPanel from "@/components/contribute/StakingPanel";
import DelegationPanel from "@/components/contribute/DelegationPanel";
import InvitationPanel from "@/components/contribute/InvitationPanel";
import ReviewerPanel from "@/components/contribute/ReviewerPanel";
import ConnectPrompt from "@/components/layout/ConnectPrompt";
import { useDreamDenom } from "@/hooks/useDreamDenom";
import { deferEffect } from "@/lib/deferEffect";

type View = "profile" | "staking" | "delegate" | "invitations" | "review" | "members" | "projects" | "initiatives";

const VALID_VIEWS: View[] = ["profile", "staking", "delegate", "invitations", "review", "members", "projects", "initiatives"];

export default function ReputationPage() {
  return (
    <Suspense fallback={
      <div className="sd-page">
        <div className="mb-8">
          <div className="h-7 w-36 animate-pulse rounded bg-zinc-800" />
          <div className="mt-2 h-4 w-56 animate-pulse rounded bg-zinc-800/60" />
        </div>
      </div>
    }>
      <ReputationPageInner />
    </Suspense>
  );
}

function ReputationPageInner() {
  const dream = useDreamDenom();
  const { connected, ready } = useWallet();
  const searchParams = useSearchParams();
  const urlView = VALID_VIEWS.includes(searchParams.get("view") as View)
    ? (searchParams.get("view") as View)
    : null;

  // We render off local state rather than `useSearchParams()` directly: a soft
  // `router.push` to the same pathname doesn't always re-fire the hook, which
  // would leave the content pane stuck on the previous view while the sidebar
  // highlight moves (clicking Initiatives from Projects did nothing). The click
  // handlers update state synchronously and the effect below resyncs from the
  // URL for reload/back-forward/deep-link — including external Links such as the
  // "member" link in member-only notices on this very page.
  const [selectedView, setSelectedView] = useState<View | null>(urlView);
  useEffect(() => deferEffect(() => {
    setSelectedView(urlView);
  }), [urlView]);

  const view: View = selectedView ?? (connected ? "profile" : "members");
  const [accountOpen, setAccountOpen] = useState(true);
  const [exploreOpen, setExploreOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const switchView = (v: View) => {
    setMobileSidebarOpen(false);
    setSelectedView(v);
    window.history.pushState(null, "", `/contribute?view=${v}`);
  };

  if (!ready) {
    return (
      <div className="sd-page">
        <div className="mb-8">
          <div className="h-7 w-36 animate-pulse rounded bg-zinc-800" />
          <div className="mt-2 h-4 w-56 animate-pulse rounded bg-zinc-800/60" />
        </div>
        <div className="flex gap-6">
          <div className="hidden w-56 shrink-0 md:block">
            <div className="h-64 animate-pulse rounded-xl sd-hull-tile" />
          </div>
          <div className="flex-1">
            <div className="h-48 animate-pulse rounded-xl sd-hull-tile" />
          </div>
        </div>
      </div>
    );
  }

  const viewLabels: Record<View, string> = {
    profile: "My account / Profile",
    staking: "My account / Staking",
    delegate: "My account / Delegate",
    invitations: "My account / Invitations",
    review: "My account / Review",
    members: "Explore / Members",
    projects: "Explore / Projects",
    initiatives: "Explore / Initiatives",
  };

  const sidebarContent = (
    <nav className="space-y-1">
      {/* My Account section */}
      <div>
        <button
          onClick={() => setAccountOpen(!accountOpen)}
          className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-semibold text-zinc-200 transition-colors hover:bg-zinc-800/50"
        >
          <span>My account</span>
          <svg
            className={`h-4 w-4 text-zinc-500 transition-transform ${accountOpen ? "rotate-0" : "-rotate-90"}`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
        </button>

        {accountOpen && (
          <div className="mt-1 space-y-0.5 pl-1">
            <button
              onClick={() => switchView("profile")}
              className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors ${
                view === "profile"
                  ? "bg-indigo-600/15 text-indigo-400"
                  : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
              }`}
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
              </svg>
              Profile
            </button>

            <button
              onClick={() => switchView("staking")}
              className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors ${
                view === "staking"
                  ? "bg-indigo-600/15 text-indigo-400"
                  : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
              }`}
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v12m-3-2.818l.879.659c1.171.879 3.07.879 4.242 0 1.172-.879 1.172-2.303 0-3.182C13.536 12.219 12.768 12 12 12c-.725 0-1.45-.22-2.003-.659-1.106-.879-1.106-2.303 0-3.182s2.9-.879 4.006 0l.415.33M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              Staking
            </button>

            <button
              onClick={() => switchView("delegate")}
              className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors ${
                view === "delegate"
                  ? "bg-indigo-600/15 text-indigo-400"
                  : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
              }`}
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" />
              </svg>
              Delegate
            </button>

            <button
              onClick={() => switchView("invitations")}
              className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors ${
                view === "invitations"
                  ? "bg-indigo-600/15 text-indigo-400"
                  : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
              }`}
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75" />
              </svg>
              Invitations
            </button>

            <button
              onClick={() => switchView("review")}
              className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors ${
                view === "review"
                  ? "bg-indigo-600/15 text-indigo-400"
                  : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
              }`}
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M11.35 3.836c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 00.75-.75 2.25 2.25 0 00-.1-.664m-5.8 0A2.251 2.251 0 0113.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m8.9-4.414c.376.023.75.05 1.124.08 1.131.094 1.976 1.057 1.976 2.192V16.5A2.25 2.25 0 0118 18.75h-2.25m-7.5-10.5H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V18.75m-7.5-10.5h6.375c.621 0 1.125.504 1.125 1.125v9.375m-8.25-3l1.5 1.5 3-3.75" />
              </svg>
              Review
            </button>
          </div>
        )}
      </div>

      {/* Explore section */}
      <div className="pt-2">
        <button
          onClick={() => setExploreOpen(!exploreOpen)}
          className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-semibold text-zinc-200 transition-colors hover:bg-zinc-800/50"
        >
          <span>Explore</span>
          <svg
            className={`h-4 w-4 text-zinc-500 transition-transform ${exploreOpen ? "rotate-0" : "-rotate-90"}`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
        </button>

        {exploreOpen && (
          <div className="mt-1 space-y-0.5 pl-1">
            <button
              onClick={() => switchView("members")}
              className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors ${
                view === "members"
                  ? "bg-indigo-600/15 text-indigo-400"
                  : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
              }`}
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
              </svg>
              Members
            </button>

            <button
              onClick={() => switchView("projects")}
              className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors ${
                view === "projects"
                  ? "bg-indigo-600/15 text-indigo-400"
                  : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
              }`}
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12.75V12A2.25 2.25 0 014.5 9.75h15A2.25 2.25 0 0121.75 12v.75m-8.69-6.44l-2.12-2.12a1.5 1.5 0 00-1.061-.44H4.5A2.25 2.25 0 002.25 6v12a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9a2.25 2.25 0 00-2.25-2.25h-5.379a1.5 1.5 0 01-1.06-.44z" />
              </svg>
              Projects
            </button>

            <button
              onClick={() => switchView("initiatives")}
              className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors ${
                view === "initiatives"
                  ? "bg-indigo-600/15 text-indigo-400"
                  : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
              }`}
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 13.5l10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75z" />
              </svg>
              Initiatives
            </button>
          </div>
        )}
      </div>
    </nav>
  );

  return (
    <div className="sd-page">
      <header className="sd-page-header">
        <h1>Contribute</h1>
        <p>{dream} tokens, reputation scores, and community work</p>
      </header>

      {/* Mobile sidebar toggle */}
      <div className="mb-4 md:hidden">
        <button
          onClick={() => setMobileSidebarOpen(!mobileSidebarOpen)}
          className="flex w-full items-center justify-between rounded-lg sd-hull-tile px-4 py-2.5 text-sm text-zinc-300"
        >
          <span>{viewLabels[view]}</span>
          <svg
            className={`h-4 w-4 text-zinc-500 transition-transform ${mobileSidebarOpen ? "rotate-180" : ""}`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
        </button>

        {mobileSidebarOpen && (
          <div className="sd-hull-tile mt-2 rounded-lg p-3">
            {sidebarContent}
          </div>
        )}
      </div>

      <div className="flex gap-6">
        {/* Desktop sidebar */}
        <div className="hidden w-52 shrink-0 md:block">
          <div className="sticky top-24 rounded-xl sd-hull-tile p-3">
            {sidebarContent}
          </div>
        </div>

        {/* Content */}
        <div className="min-w-0 flex-1">
          {view === "profile" && (
            connected ? <MemberProfile /> : <ConnectPrompt message="Connect your wallet to view your member profile." />
          )}
          {view === "staking" && (
            connected ? <StakingPanel /> : <ConnectPrompt message="Connect your wallet to manage your staking." />
          )}
          {view === "delegate" && (
            connected ? <DelegationPanel /> : <ConnectPrompt message="Connect your wallet to delegate your SPARK." />
          )}
          {view === "invitations" && (
            connected ? <InvitationPanel defaultShowForm={view === "invitations"} /> : <ConnectPrompt message="Connect your wallet to manage invitations." />
          )}

          {view === "review" && (
            connected ? <ReviewerPanel /> : <ConnectPrompt message="Connect your wallet to review initiative work." />
          )}
          {view === "members" && <MemberList />}
          {view === "projects" && <ProjectList />}
          {view === "initiatives" && <InitiativeList />}
        </div>
      </div>
    </div>
  );
}
