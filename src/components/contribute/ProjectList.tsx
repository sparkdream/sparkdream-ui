"use client";

import StakeOnTarget from "@/components/StakeOnTarget";
import CopyableAddress from "@/components/CopyableAddress";
import { StakeTargetType } from "@/types/rep";
import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useWallet } from "@/contexts/WalletContext";
import { listRepProjects, projectsByCreator, projectsByAdmin, listGroups, getRepParams, getLatestBlockHeight } from "@/lib/api";
import type { ProjectSortKey } from "@/lib/api";
import { buildCreateTagMsgs, useCanCreateTags, useTagRegistry } from "@/lib/tags";
import TagPicker from "@/components/contribute/TagPicker";
import SearchableSelect from "@/components/contribute/SearchableSelect";
import SearchField from "@/components/contribute/SearchField";
import TrendingRailCard from "@/components/contribute/TrendingRailCard";
import { useSearchShortcut } from "@/hooks/useSearchShortcut";
import { useProjectOps } from "@/hooks/useProjectOps";
import VerificationPolicyPanel from "@/components/contribute/VerificationPolicyPanel";
import ProjectManagePanel, { parseProjectLines, projectLinesProblem } from "@/components/contribute/ProjectManagePanel";
import ActionBanner from "@/components/ActionBanner";
import Discussions from "@/components/forum/Discussions";
import { useTxAction } from "@/hooks/useTxAction";
import type { Group } from "@/types/commons";
import { RepMsgTypeUrls } from "@/lib/tx";
import { useIsRepMember } from "@/hooks/useIsRepMember";
import type { RepProject } from "@/types/rep";
import {
  PROJECT_STATUS_LABELS,
  DEFAULT_PROJECT_CATEGORIES,
  projectCategoryLabel,
  ProjectStatus,
  TRUST_LEVEL_LABELS,
  TrustLevel,
} from "@/types/rep";
import ErrorState from "@/components/ErrorState";
import { isMissingEndpoint } from "@/lib/errors";
import { useDreamDenom } from "@/hooks/useDreamDenom";
import ContentLicenseNotice from "@/components/license/ContentLicenseNotice";
import { useMyAliases } from "@/hooks/useMyAliases";
// project.council must name a council, never a committee: x/rep resolves the
// reviewing and approving Operations Committee from it, so a committee or
// board name leaves the project with no review interim and takes the
// council's own authority over it away.
import { PROJECT_COUNCILS, councilLabel, projectApproverGroups } from "@/lib/projectCouncil";
import { deferEffect } from "@/lib/deferEffect";

// Chain defaults (x/rep params) — used as fallbacks if the params query
// hasn't completed when the form renders.
const FALLBACK_CREATION_FEE_UDREAM = "5000000"; // 5 DREAM
const FALLBACK_MIN_TRUST_LEVEL = 2; // ESTABLISHED
const FALLBACK_LARGE_PROJECT_THRESHOLD_UDREAM = "10000000000"; // 10,000 DREAM (Epic tier max)

// trust_level values are enum strings ("TRUST_LEVEL_ESTABLISHED" etc.) at
// the UI layer but the chain param is a uint32. Map the index → label so the
// info copy reads naturally ("ESTABLISHED" not "2").
const TRUST_LEVEL_BY_INDEX = [
  TrustLevel.NEW,
  TrustLevel.PROVISIONAL,
  TrustLevel.ESTABLISHED,
  TrustLevel.TRUSTED,
  TrustLevel.CORE,
] as const;

// Statuses the list hides by default: a cancelled project was withdrawn or
// stopped, and an expired one was never approved. Completed projects stay
// visible as the record of finished work.
const HIDDEN_PROJECT_STATUSES = new Set<string>([ProjectStatus.CANCELLED, ProjectStatus.EXPIRED]);

function statusColor(status: string): string {
  switch (status) {
    case ProjectStatus.ACTIVE: return "bg-emerald-500/15 text-emerald-400";
    case ProjectStatus.PROPOSED: return "bg-blue-500/15 text-blue-400";
    case ProjectStatus.COMPLETED: return "bg-zinc-500/15 text-zinc-300";
    case ProjectStatus.CANCELLED: return "bg-red-500/15 text-red-400";
    // EndBlocker-set terminal status for PROPOSED projects past their
    // expiry_block_height. Muted amber so it reads as "stale" rather than
    // "actively rejected" (which CANCELLED already covers in red).
    case ProjectStatus.EXPIRED: return "bg-amber-500/10 text-amber-400";
    default: return "bg-zinc-800/50 text-zinc-400";
  }
}

function formatDream(amount: string): string {
  if (!amount || amount === "0") return "0";
  const n = BigInt(amount);
  const divisor = BigInt(1000000);
  const whole = n / divisor;
  const frac = n % divisor;
  // Whole DREAM once the amount is large enough that decimals are noise, but
  // never rounded down to a bare "0": integer division rendered a real 0.43
  // DREAM position as "0", which reads as no position at all. Sub-DREAM
  // amounts keep their full micro-DREAM fraction, and amounts in between keep
  // two decimals so a position and the pool it sits in agree.
  if (frac === BigInt(0) || whole >= BigInt(1000)) return whole.toLocaleString();
  const digits = whole > BigInt(0) ? 2 : 6;
  const fracStr = frac.toString().padStart(6, "0").slice(0, digits).replace(/0+$/, "");
  return fracStr ? `${whole.toLocaleString()}.${fracStr}` : whole.toLocaleString();
}

// Sorting happens chain-side: sort_by orders the complete project set before
// pagination, so a sorted first page is a true global first page and "Load
// more" continues in the same order. Projects carry no created_at, but ids
// are assigned monotonically, so id order *is* creation order.
type ProjectSort =
  | "newest"
  | "oldest"
  | "name-asc"
  | "name-desc"
  | "budget-desc"
  | "budget-asc"
  | "status";

const PROJECT_SORT_LABELS: Record<ProjectSort, string> = {
  newest: "Newest first",
  oldest: "Oldest first",
  "name-asc": "Name A to Z",
  "name-desc": "Name Z to A",
  "budget-desc": "Budget: high to low",
  "budget-asc": "Budget: low to high",
  status: "Status",
};

// All chain-side (ProjectSortKey = id | name | budget | status): sort_by orders
// the full project set before pagination, so a sorted first page is a true
// global first page and "Load more" continues in the same order. The chain
// sorts status in enum order (Proposed/Active first, terminal last).
const PROJECT_SORT_QUERY: Record<ProjectSort, { sortBy?: ProjectSortKey; reverse: boolean }> = {
  newest: { reverse: true },
  oldest: { reverse: false },
  "name-asc": { sortBy: "name", reverse: false },
  "name-desc": { sortBy: "name", reverse: true },
  "budget-desc": { sortBy: "budget", reverse: true },
  "budget-asc": { sortBy: "budget", reverse: false },
  status: { sortBy: "status", reverse: false },
};

// Which slice of the project set the list is showing. "authored" reads
// projects_by_creator; against a node without that endpoint it falls back to the
// unfiltered list narrowed client-side, which still works because Project.creator
// has been on state all along (unlike Initiative.creator).
//
// "admin" reads projects_by_admin (chain v1.1.3): the projects the member
// accepted an admin seat on, under every address they have used.
type Scope = "all" | "authored" | "admin";

const SCOPES: { key: Scope; label: string }[] = [
  { key: "all", label: "All" },
  { key: "authored", label: "Authored by me" },
  { key: "admin", label: "Administered by me" },
];

export default function ProjectList() {
  const dream = useDreamDenom();
  const { address, signAndBroadcast } = useWallet();
  const { isMine } = useMyAliases();
  // Ops committee members may set any project's verification policy, not just
  // one they created.
  // Per project: the committee x/rep accepts is the project council's own.
  const isOpsFor = useProjectOps(address ?? null);
  const searchParams = useSearchParams();
  const isMember = useIsRepMember(address);
  const canPropose = isMember === true;
  const [projects, setProjects] = useState<RepProject[]>([]);
  const [councilGroups, setCouncilGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nextKey, setNextKey] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  // `?project=<id>` deep-links a single project open — that's how an
  // initiative row links back to the project it belongs to.
  const urlProject = searchParams.get("project") || "";
  const [expanded, setExpanded] = useState<string | null>(urlProject || null);
  useEffect(() => deferEffect(() => {
    if (urlProject) setExpanded(urlProject);
  }), [urlProject]);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [sort, setSort] = useState<ProjectSort>("newest");
  const [scope, setScope] = useState<Scope>("all");
  // Disconnecting hides the scope strip, so a stored "authored" scope would
  // strand the list on a permanently empty filter with no control to undo it.
  // Derived rather than reset in an effect so there's no intermediate render
  // showing the empty filtered list.
  const effectiveScope: Scope = address ? scope : "all";
  const [searchQuery, setSearchQuery] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  useSearchShortcut(searchRef);

  // Form state
  const [formMode, setFormMode] = useState<"self-publish" | "request-funding">("self-publish");
  const [formName, setFormName] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formTags, setFormTags] = useState<string[]>([]);
  const { tags: availableTags, loading: loadingTags, refresh: refreshTags } = useTagRegistry();
  const canCreateTags = useCanCreateTags(address);
  // Category names come from the rep param project_categories.
  const [categories, setCategories] = useState<string[]>([...DEFAULT_PROJECT_CATEGORIES]);
  const [formCategory, setFormCategory] = useState<string>(DEFAULT_PROJECT_CATEGORIES[0]);
  const [formCouncil, setFormCouncil] = useState("");
  // Councils offered in the form: the three councils whose group exists on
  // this chain. Committees and the Supervisory Board are never offered.
  const availableCouncils = useMemo(
    () => PROJECT_COUNCILS.filter((c) => councilGroups.some((g) => g.index === c.group)),
    [councilGroups],
  );
  const [formBudget, setFormBudget] = useState("");
  const [formSpark, setFormSpark] = useState("");
  // Stored on the project as written, one entry per line.
  const [formDeliverables, setFormDeliverables] = useState("");
  const [formMilestones, setFormMilestones] = useState("");

  // Projects that named the member as an admin and wait for their answer
  // (projects_by_admin with invited=true). An invitation carries no power
  // until accepted; declining is MsgResignProjectAdmin.
  const [adminInvites, setAdminInvites] = useState<RepProject[]>([]);
  const inviteTx = useTxAction();
  const fetchAdminInvites = useCallback(async () => {
    if (!address) {
      setAdminInvites([]);
      return;
    }
    try {
      const res = await projectsByAdmin(address, { invited: true, pagination: { limit: "50" } });
      setAdminInvites(res.projects || []);
    } catch {
      // Older node without the endpoint: no invitations to show.
      setAdminInvites([]);
    }
  }, [address]);
  useEffect(() => deferEffect(() => {
    void fetchAdminInvites();
  }), [fetchAdminInvites]);

  // Live x/rep params for the permissionless path summary (fee + trust gate)
  // and the budget-backed tier threshold above which a council proposal is
  // required (vs. a single committee member).
  const [creationFeeUdream, setCreationFeeUdream] = useState<string>(FALLBACK_CREATION_FEE_UDREAM);
  const [minTrustLevelIdx, setMinTrustLevelIdx] = useState<number>(FALLBACK_MIN_TRUST_LEVEL);
  const [largeProjectThresholdUdream, setLargeProjectThresholdUdream] = useState<string>(
    FALLBACK_LARGE_PROJECT_THRESHOLD_UDREAM,
  );

  // Latest block height — used to turn a PROPOSED project's expiry_block_height
  // into a human-friendly "expires in N blocks" countdown. Best-effort; the
  // expiry block alone still renders if this fetch fails.
  const [latestHeight, setLatestHeight] = useState<bigint | null>(null);
  useEffect(() => {
    getLatestBlockHeight()
      .then((h) => setLatestHeight(BigInt(h)))
      .catch(() => { /* leave null — UI degrades to raw block number */ });
  }, []);

  useEffect(() => {
    getRepParams()
      .then((res) => {
        const p = (res.params as Record<string, unknown>) || {};
        const fee = p.project_creation_fee;
        if (typeof fee === "string" && fee) setCreationFeeUdream(fee);
        const lvl = p.permissionless_min_trust_level;
        if (typeof lvl === "number") setMinTrustLevelIdx(lvl);
        else if (typeof lvl === "string" && /^\d+$/.test(lvl)) setMinTrustLevelIdx(parseInt(lvl, 10));
        const cats = p.project_categories;
        if (Array.isArray(cats) && cats.length > 0) {
          const names = cats.filter((c): c is string => typeof c === "string" && c !== "");
          if (names.length > 0) {
            setCategories(names);
            setFormCategory((cur) => (names.includes(cur) ? cur : names[0]));
          }
        }
        const threshold = p.large_project_budget_threshold;
        if (typeof threshold === "string" && threshold) setLargeProjectThresholdUdream(threshold);
      })
      .catch(() => {
        // Fall back to defaults — chain may be older than this UI.
      });
  }, []);

  // Display helpers for the path-summary panels.
  const creationFeeDream = (() => {
    try {
      const n = BigInt(creationFeeUdream);
      return (n / BigInt(1_000_000)).toLocaleString();
    } catch {
      return "5";
    }
  })();
  const minTrustLabel =
    TRUST_LEVEL_LABELS[TRUST_LEVEL_BY_INDEX[minTrustLevelIdx] ?? TrustLevel.ESTABLISHED] ?? "Established";
  const largeProjectThresholdDream = (() => {
    try {
      const n = BigInt(largeProjectThresholdUdream);
      return (n / BigInt(1_000_000)).toLocaleString();
    } catch {
      return "10,000";
    }
  })();

  // One page of the list backing the current scope, sorted chain-side.
  // "Authored by me" reads projects_by_creator; an older node 404s there, so it
  // falls through to the unfiltered list and the client-side scope filter takes
  // over.
  const fetchPage = useCallback(async (scopeSel: Scope, sortSel: ProjectSort, key?: string) => {
    const { sortBy, reverse } = PROJECT_SORT_QUERY[sortSel];
    const page = { limit: "50", reverse, ...(key ? { key } : {}) };
    if (scopeSel === "authored" && address) {
      try {
        const res = await projectsByCreator(address, page, sortBy);
        if (res.projects) {
          return { items: res.projects, pageKey: res.pagination?.next_key || null };
        }
      } catch {
        /* fall through */
      }
    }
    if (scopeSel === "admin" && address) {
      try {
        const res = await projectsByAdmin(address, { pagination: page, sortBy });
        if (res.projects) {
          return { items: res.projects, pageKey: res.pagination?.next_key || null };
        }
      } catch {
        /* fall through */
      }
    }
    const res = await listRepProjects(page, sortBy);
    return { items: res.project || [], pageKey: res.pagination?.next_key || null };
  }, [address]);

  const fetchProjects = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [projectsRes, groupsRes] = await Promise.all([
        fetchPage(effectiveScope, sort).catch(() => ({ items: [] as RepProject[], pageKey: null })),
        listGroups().catch(() => ({ group: [] as Group[], pagination: { next_key: null, total: "0" } })),
      ]);
      setProjects(projectsRes.items);
      setNextKey(projectsRes.pageKey);
      // No default pick: defaulting to the first group sent proposals to the
      // Commons Council by accident.
      setCouncilGroups(groupsRes.group || []);
    } catch (err) {
      if (isMissingEndpoint(err)) {
        setProjects([]);
      } else {
        setError(err);
      }
    } finally {
      setLoading(false);
    }
  }, [fetchPage, effectiveScope, sort]);

  // Re-reads the first page without the loading skeleton, which would unmount
  // the open project card and drop the outcome banner of the action that
  // asked for the refresh.
  const refreshProjects = useCallback(async () => {
    try {
      const { items, pageKey } = await fetchPage(effectiveScope, sort);
      setProjects(items);
      setNextKey(pageKey);
    } catch {
      /* keep the last list */
    }
  }, [fetchPage, effectiveScope, sort]);

  const loadMore = useCallback(async () => {
    if (!nextKey || loadingMore) return;
    try {
      setLoadingMore(true);
      const { items, pageKey } = await fetchPage(effectiveScope, sort, nextKey);
      setProjects((prev) => [...prev, ...items]);
      setNextKey(pageKey);
    } catch (err) {
      console.error("Load more failed:", err);
    } finally {
      setLoadingMore(false);
    }
  }, [nextKey, loadingMore, fetchPage, effectiveScope, sort]);

  useEffect(() => deferEffect(() => {
    fetchProjects();
  }), [fetchProjects]);

  // Auto-close the form once we learn the user isn't a member.
  useEffect(() => deferEffect(() => {
    if (isMember === false) {
      setShowForm(false);
      setCreateError(null);
    }
  }), [isMember]);

  const handlePropose = async () => {
    if (!address || !formName.trim()) return;

    // Permissionless: zero budgets and no council needed (the council field is
    // metadata-only for permissionless projects since they never go through
    // committee approval).
    let budgetAmount = "0";
    let sparkAmount = "0";
    let council = "";

    if (formMode === "request-funding") {
      budgetAmount = formBudget ? BigInt(Math.floor(parseFloat(formBudget) * 1e6)).toString() : "0";
      sparkAmount = formSpark ? BigInt(Math.floor(parseFloat(formSpark) * 1e6)).toString() : "0";
      // Guard: an all-zero request-funding submit would silently take the
      // permissionless path on-chain. Surface that to the user instead.
      if (budgetAmount === "0" && sparkAmount === "0") {
        setCreateError(`Request-funding mode requires a non-zero ${dream} or SPARK amount.`);
        return;
      }
      council = formCouncil.trim();
      if (!availableCouncils.some((c) => c.key === council)) {
        setCreateError("Pick the council that should review and fund this project.");
        return;
      }
    }

    const deliverables = parseProjectLines(formDeliverables);
    const milestones = parseProjectLines(formMilestones);
    const listProblem =
      projectLinesProblem("Deliverables", deliverables) || projectLinesProblem("Milestones", milestones);
    if (listProblem) {
      setCreateError(listProblem);
      return;
    }

    try {
      setSubmitting(true);
      setCreateError(null);
      const tagMsgs = buildCreateTagMsgs(address, formTags, availableTags);
      await signAndBroadcast([
        ...tagMsgs,
        {
          typeUrl: RepMsgTypeUrls.ProposeProject,
          value: {
            creator: address,
            name: formName.trim(),
            description: formDesc.trim(),
            tags: formTags,
            categoryName: formCategory,
            council,
            requestedBudget: budgetAmount,
            requestedSpark: sparkAmount,
            deliverables,
            milestones,
          },
        },
      ]);
      if (tagMsgs.length > 0) refreshTags();
      setShowForm(false);
      setFormName("");
      setFormDesc("");
      setFormTags([]);
      setFormBudget("");
      setFormSpark("");
      setFormDeliverables("");
      setFormMilestones("");
      setFormMode("self-publish");
      await fetchProjects();
    } catch (err) {
      console.error("Propose project failed:", err);
      setCreateError(err instanceof Error ? err.message : "Failed to propose project");
    } finally {
      setSubmitting(false);
    }
  };

  // Accept is MsgAcceptProjectAdmin; decline is MsgResignProjectAdmin, which
  // removes the signer from the invited list.
  const answerInvite = async (projectId: string, accept: boolean) => {
    if (!address) return;
    const ok = await inviteTx.run(`${accept ? "accept" : "decline"}-${projectId}`, async () => {
      await signAndBroadcast([
        {
          typeUrl: accept ? RepMsgTypeUrls.AcceptProjectAdmin : RepMsgTypeUrls.ResignProjectAdmin,
          value: { creator: address, projectId: BigInt(projectId) },
        },
      ]);
    });
    if (ok) {
      await Promise.all([fetchAdminInvites(), refreshProjects()]);
    }
  };

  // Free-text search over the loaded page (client-side). Matches name,
  // description, tags, the numeric id (with or without a leading #), creator
  // address, council, and the category/status labels.
  // A safety net over what fetchPage returned: a no-op when projects_by_creator
  // answered (its results already satisfy the predicate), and the real narrowing
  // on the old-node fallback path.
  const scopedProjects = useMemo(() => {
    if (effectiveScope === "all") return projects;
    if (!address) return [];
    if (effectiveScope === "admin") return projects.filter((p) => (p.admins || []).some((a) => isMine(a)));
    return projects.filter((p) => isMine(p.creator));
  }, [projects, effectiveScope, address, isMine]);

  // Cancelled and expired projects never ran (or stopped), so they are hidden
  // until asked for. A deep-linked project (?project=<id>) always shows, so a
  // link from one of its initiatives never lands on nothing.
  const hiddenCount = useMemo(
    () => scopedProjects.filter((p) => HIDDEN_PROJECT_STATUSES.has(p.status) && p.id !== urlProject).length,
    [scopedProjects, urlProject],
  );
  const visibleProjects = useMemo(
    () =>
      showHidden
        ? scopedProjects
        : scopedProjects.filter((p) => !HIDDEN_PROJECT_STATUSES.has(p.status) || p.id === urlProject),
    [scopedProjects, showHidden, urlProject],
  );

  const searchedProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return visibleProjects;
    const bare = q.replace(/^#/, "");
    return visibleProjects.filter((p) => {
      if (p.name?.toLowerCase().includes(q)) return true;
      if (p.description?.toLowerCase().includes(q)) return true;
      if (p.id === bare) return true;
      if ((p.tags || []).some((t) => t.toLowerCase().includes(q))) return true;
      if (p.creator?.toLowerCase().includes(q)) return true;
      if (p.council?.toLowerCase().includes(q)) return true;
      if (p.council && councilLabel(p.council).toLowerCase().includes(q)) return true;
      const cat = (p.category_name || "").toLowerCase();
      const status = (PROJECT_STATUS_LABELS[p.status] || p.status || "").toLowerCase();
      return cat.includes(q) || status.includes(q);
    });
  }, [visibleProjects, searchQuery]);

  // Rail widget: projects ranked by allocation progress — how much of the
  // approved budget has been allocated to work (allocated_budget /
  // approved_budget). Projects carry no conviction figure like initiatives do,
  // so this is the closest "how far along is it" signal. Zero-budget
  // self-published projects have no ratio to rank on and drop out.
  const trendingProjects = useMemo(
    () =>
      scopedProjects
        // A cancelled or expired project is not "trending", whatever its ratio.
        .filter((p) => !HIDDEN_PROJECT_STATUSES.has(p.status))
        .map((p) => {
          const approved = parseFloat(p.approved_budget || "0");
          const allocated = parseFloat(p.allocated_budget || "0");
          return { p, ratio: approved > 0 ? Math.min(Math.max(allocated / approved, 0), 1) : -1 };
        })
        .filter((x) => x.ratio >= 0)
        .sort((a, b) => b.ratio - a.ratio)
        .slice(0, 5)
        .map(({ p, ratio }) => ({ id: p.id, title: p.name, metric: `${Math.round(ratio * 100)}%` })),
    [scopedProjects],
  );

  // Clicking a trending row expands that project and scrolls to it (search is
  // cleared so a filtered-out target still renders).
  const handleTrendingSelect = useCallback((id: string) => {
    setSearchQuery("");
    setExpanded(id);
    requestAnimationFrame(() => {
      document.getElementById(`project-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }, []);

  if (loading) {
    return (
      <div className="space-y-3">
        {[...Array(3)].map((_, i) => (
          <div key={i} className="h-20 animate-pulse rounded-xl sd-hull-tile" />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <ErrorState error={error} onRetry={fetchProjects} />
    );
  }

  return (
    <div className="flex gap-6">
      <div className="min-w-0 flex-1">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-white">Projects</h2>
        {!showForm && (
          <button
            type="button"
            onClick={() => setShowForm(true)}
            disabled={!address || !canPropose}
            title={
              !address
                ? "Connect a wallet to propose a project"
                : isMember === false
                ? "Only existing members can propose projects"
                : "MsgProposeProject"
            }
            className="sd-btn sd-btn-primary"
          >
            Propose project
          </button>
        )}
      </div>

      {address && isMember === false && (
        <p className="mb-3 text-xs text-zinc-500">
          Want to propose a project? Proposing projects is open to members. Ask any existing{" "}
          <Link href="/contribute?view=members" className="text-indigo-400 hover:text-indigo-300 underline">
            member
          </Link>
          {" "}to invite you in. We&apos;d love to have you contribute.
        </p>
      )}

      {showForm && canPropose && (
        <div className="mb-4 rounded-xl sd-hull-tile p-4">
          <h3 className="mb-3 text-sm font-semibold text-zinc-200">New project proposal</h3>

          {createError && (
            <div className="mb-3 rounded-lg border border-red-800 bg-red-900/20 px-3 py-2 text-sm text-red-400">
              {createError}
            </div>
          )}

          {/* Mode toggle: permissionless self-publish vs. budget-backed request.
              The chain branches on whether requested_budget + requested_spark
              are both zero (msg_server_propose_project.go) — surfacing that as
              an explicit choice avoids the trap of silently switching paths. */}
          <div className="mb-3 inline-flex rounded-lg border border-zinc-700 bg-zinc-900/50 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setFormMode("self-publish")}
              className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                formMode === "self-publish"
                  ? "bg-zinc-700 text-white"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Self-publish
            </button>
            <button
              type="button"
              onClick={() => setFormMode("request-funding")}
              className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                formMode === "request-funding"
                  ? "bg-zinc-700 text-white"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Request funding
            </button>
          </div>

          {formMode === "self-publish" ? (
            <div className="mb-3 rounded-lg border border-emerald-900/50 bg-emerald-900/10 px-3 py-2 text-xs text-emerald-300/90">
              Burns <span className="font-medium text-emerald-200">{creationFeeDream} {dream}</span>{" "}
              and the project activates immediately — no committee or council
              approval needed. Requires{" "}
              <span className="font-medium text-emerald-200">{minTrustLabel}</span>{" "}trust level or
              higher. You&apos;ll then be able to add initiatives (capped at 500 {dream} each on the
              permissionless path) that the community can stake to complete.
            </div>
          ) : (
            <div className="mb-3 rounded-lg border border-amber-900/50 bg-amber-900/10 px-3 py-2 text-xs text-amber-300/90">
              Sent to the council you pick below for approval. If approved,
              completing initiatives under this project mints {dream}{" "}
              up to the approved budget. Any SPARK approved is never minted: it is moved
              from the council&apos;s treasury into escrow, paid to assignees as
              their initiatives complete, and the rest goes back when the
              project ends. The council is the spending authority, and you are
              recused from its vote on your own project.
              Up to{" "}
              <span className="font-medium text-amber-200">
                {largeProjectThresholdDream} {dream}
              </span>{" "}
              can be approved by an individual member of the picked
              council&apos;s Operations Committee (never by you, on your own
              project); larger budgets, and any SPARK, require a passed council
              or Operations Committee proposal.
            </div>
          )}

          <div className="space-y-3">
            <input
              type="text"
              placeholder="Project name"
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
            />
            <textarea
              placeholder="Description"
              value={formDesc}
              onChange={(e) => setFormDesc(e.target.value)}
              rows={3}
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
            />
            <div className="grid grid-cols-2 gap-3">
              <TagPicker
                options={availableTags}
                value={formTags}
                onChange={setFormTags}
                placeholder={canCreateTags ? "Select or create tags..." : "Select tags..."}
                loading={loadingTags}
                allowCreate={canCreateTags}
              />
              <select
                value={formCategory}
                onChange={(e) => setFormCategory(e.target.value)}
                className="sd-select"
              >
                {categories.map((name) => (
                  <option key={name} value={name}>{projectCategoryLabel(name)}</option>
                ))}
              </select>
            </div>

            {formMode === "request-funding" && (
              <>
                <select
                  value={formCouncil}
                  onChange={(e) => setFormCouncil(e.target.value)}
                  className="sd-select w-full"
                >
                  <option value="">
                    {availableCouncils.length === 0 ? "No councils available" : "Pick a council..."}
                  </option>
                  {availableCouncils.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.group} (reviewed by the {c.committee})
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="text"
                    placeholder={`Requested budget (${dream})`}
                    value={formBudget}
                    onChange={(e) => setFormBudget(e.target.value)}
                    className="rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
                  />
                  <input
                    type="text"
                    placeholder="Requested SPARK"
                    value={formSpark}
                    onChange={(e) => setFormSpark(e.target.value)}
                    className="rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </>
            )}

            {/* Optional. What the project promises and the steps toward it,
                stored as written; the creator or an admin can edit them later. */}
            <div className="grid gap-3 sm:grid-cols-2">
              <textarea
                placeholder="Deliverables, one per line (optional)"
                value={formDeliverables}
                onChange={(e) => setFormDeliverables(e.target.value)}
                rows={3}
                className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
              />
              <textarea
                placeholder="Milestones, one per line (optional)"
                value={formMilestones}
                onChange={(e) => setFormMilestones(e.target.value)}
                rows={3}
                className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <ContentLicenseNotice what="The project proposal" />
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handlePropose}
                disabled={
                  submitting ||
                  !formName.trim() ||
                  (formMode === "request-funding" && !formBudget && !formSpark)
                }
                className="sd-btn sd-btn-primary"
              >
                {submitting
                  ? "Submitting..."
                  : formMode === "self-publish"
                  ? `Self-publish (burn ${creationFeeDream} ${dream})`
                  : "Submit for approval"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  setCreateError(null);
                }}
                className="sd-btn sd-btn-secondary"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin invitations waiting for the connected member. The full terms
          of the role are on the project card; this is the short way in. */}
      {address && adminInvites.length > 0 && (
        <div className="mb-3 rounded-xl border border-indigo-500/30 bg-indigo-500/[0.07] p-4">
          <h3 className="text-sm font-semibold text-zinc-200">Admin invitations</h3>
          <p className="mt-1 text-xs leading-relaxed text-zinc-400">
            You were named as an admin of {adminInvites.length === 1 ? "this project" : "these projects"}.
            Admins help run a project&apos;s initiatives and become insiders on its work, so nothing
            changes until you accept.
          </p>
          <ActionBanner message={inviteTx.error} onDismiss={inviteTx.clearError} className="mt-2" />
          <ul className="mt-2 space-y-1.5">
            {adminInvites.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <button
                  type="button"
                  onClick={() => {
                    // The list is paginated, so the project may not be on
                    // the loaded page: put it there before searching for it.
                    setScope("all");
                    setProjects((prev) => (prev.some((x) => x.id === p.id) ? prev : [p, ...prev]));
                    setSearchQuery(`#${p.id}`);
                    setExpanded(p.id);
                  }}
                  className="min-w-0 truncate text-left text-indigo-300 hover:text-indigo-200"
                  title="Show this project"
                >
                  {p.name} <span className="text-zinc-500">#{p.id}</span>
                </button>
                <span className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => answerInvite(p.id, true)}
                    disabled={inviteTx.busy}
                    className="sd-btn sd-btn-primary"
                  >
                    {inviteTx.pending === `accept-${p.id}` ? "Accepting..." : "Accept"}
                  </button>
                  <button
                    type="button"
                    onClick={() => answerInvite(p.id, false)}
                    disabled={inviteTx.busy}
                    className="sd-btn sd-btn-secondary"
                  >
                    {inviteTx.pending === `decline-${p.id}` ? "Declining..." : "Decline"}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Scope strip. Rendered whenever a wallet is connected rather than only
          when the list is non-empty, so an empty "Authored by me" still offers
          the way back to "All". */}
      {address && (
        <div className="mb-2 flex gap-1 rounded-lg sd-hull-tile p-1">
          {SCOPES.map((s) => (
            <button
              key={s.key}
              onClick={() => setScope(s.key)}
              className={`flex-1 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                scope === s.key
                  ? "bg-zinc-800 text-white"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      )}

      {projects.length > 0 && (
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <SearchField
              ref={searchRef}
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Search projects by name, tag, #id, or creator..."
            />
          </div>
          <div className="sm:w-44">
            <SearchableSelect
              options={(Object.entries(PROJECT_SORT_LABELS) as [ProjectSort, string][]).map(
                ([val, label]) => ({ value: val, label }),
              )}
              value={sort}
              onChange={(v) => setSort(v as ProjectSort)}
              searchable={false}
            />
          </div>
        </div>
      )}

      {/* Only worth a control once there's something to reveal. */}
      {(hiddenCount > 0 || showHidden) && (
        <div className="mb-3 flex justify-end">
          <button
            type="button"
            onClick={() => setShowHidden((v) => !v)}
            className="text-xs text-zinc-500 underline transition-colors hover:text-zinc-300"
          >
            {showHidden
              ? "Hide cancelled and expired projects"
              : `Show ${hiddenCount} cancelled or expired project${hiddenCount === 1 ? "" : "s"}`}
          </button>
        </div>
      )}

      {searchedProjects.length === 0 ? (
        <div className="rounded-xl sd-hull-tile p-12 text-center">
          <p className="text-zinc-400">
            {searchQuery.trim()
              ? `No projects match "${searchQuery.trim()}"`
              : effectiveScope === "authored"
              ? hiddenCount > 0 && !showHidden
                ? "No active projects authored by you"
                : "No projects authored by you"
              : effectiveScope === "admin"
              ? hiddenCount > 0 && !showHidden
                ? "No active projects administered by you"
                : "No projects administered by you"
              : hiddenCount > 0 && !showHidden
              ? "No active projects"
              : "No projects yet"}
          </p>
          {searchQuery.trim() && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="mt-3 text-xs text-indigo-400 underline hover:text-indigo-300"
            >
              Clear search
            </button>
          )}
          {/* A scope narrowed client-side can come up empty while later pages
              still hold matches, so the empty state has to offer the next page
              too. Otherwise the list would be a dead end. */}
          {nextKey && (
            <div>
              <button
                type="button"
                onClick={loadMore}
                disabled={loadingMore}
                className="mt-3 text-xs text-indigo-400 underline hover:text-indigo-300 disabled:opacity-50"
              >
                {loadingMore ? "Loading..." : "Load more projects"}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {searchedProjects.map((p) => (
            <div key={p.id} id={`project-${p.id}`} className="rounded-xl sd-hull-tile">
              <button
                onClick={() => setExpanded(expanded === p.id ? null : p.id)}
                className="flex w-full items-center justify-between px-4 py-3 text-left"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-zinc-200">{p.name}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusColor(p.status)}`}>
                      {PROJECT_STATUS_LABELS[p.status] || p.status}
                    </span>
                    {p.permissionless && (
                      <span
                        className="rounded-full bg-indigo-500/10 px-2 py-0.5 text-xs font-medium text-indigo-300"
                        title="Self-publish: skipped council approval; zero budget; rewards minted on completion"
                      >
                        Self-published
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex items-center gap-3 text-xs text-zinc-500">
                    <span>{projectCategoryLabel(p.category_name)}</span>
                    {p.council && <span>Council: {councilLabel(p.council)}</span>}
                    {p.status === ProjectStatus.PROPOSED && p.requested_budget && p.requested_budget !== "0" ? (
                      <span>
                        Requested: {formatDream(p.requested_budget)} {dream}
                        {p.requested_spark && p.requested_spark !== "0" && ` + ${formatDream(p.requested_spark)} SPARK`}
                      </span>
                    ) : (
                      <span>Budget: {formatDream(p.approved_budget)} {dream}</span>
                    )}
                    {/* Show expiry only while still PROPOSED — once the project
                        transitions out (Active/Cancelled/Expired) the chain
                        clears expiry_block_height to 0. The amber/red colors
                        flag <100/<10 remaining blocks so council approvers
                        notice imminent EndBlocker expiry. */}
                    {p.status === ProjectStatus.PROPOSED &&
                      p.expiry_block_height &&
                      p.expiry_block_height !== "0" && (
                        <ProposedExpiryHint
                          expiryBlockHeight={p.expiry_block_height}
                          latestHeight={latestHeight}
                        />
                      )}
                  </div>
                </div>
                <svg
                  className={`ml-3 h-4 w-4 shrink-0 text-zinc-500 transition-transform ${expanded === p.id ? "rotate-180" : ""}`}
                  fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                </svg>
              </button>

              {expanded === p.id && (
                <div className="border-t border-zinc-800 px-4 py-3 text-sm">
                  {p.description && <p className="mb-3 text-zinc-400">{p.description}</p>}
                  <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">
                    <div>
                      <dt className="text-xs text-zinc-500">Allocated</dt>
                      <dd className="text-zinc-300">{formatDream(p.allocated_budget)} {dream}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-zinc-500">Spent</dt>
                      <dd className="text-zinc-300">{formatDream(p.spent_budget)} {dream}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-zinc-500">SPARK approved</dt>
                      <dd className="text-zinc-300">{formatDream(p.approved_spark)}</dd>
                    </div>
                    {/* SPARK accounting (chain v1.1.2): the approving treasury
                        escrows approved_spark, initiatives reserve from it as
                        spark_reward, and what is left goes back to the funder
                        when the project ends. */}
                    {p.approved_spark && p.approved_spark !== "0" && (
                      <>
                        <div>
                          <dt className="text-xs text-zinc-500">SPARK reserved</dt>
                          <dd className="text-zinc-300">{formatDream(p.allocated_spark || "0")}</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-zinc-500">SPARK paid</dt>
                          <dd className="text-zinc-300">{formatDream(p.spent_spark || "0")}</dd>
                        </div>
                        {p.spark_funder && (
                          <div className="col-span-2">
                            <dt className="text-xs text-zinc-500">SPARK funded by</dt>
                            <dd className="text-zinc-300">
                              <CopyableAddress className="font-mono text-xs" address={p.spark_funder} />
                            </dd>
                          </div>
                        )}
                      </>
                    )}
                  </dl>
                  {p.tags?.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {p.tags.map((tag) => (
                        <span key={tag} className="rounded-full bg-zinc-800 px-2 py-0.5 text-xs text-zinc-400">{tag}</span>
                      ))}
                    </div>
                  )}
                  {/* Who runs the project, what it promised, and the admin,
                      amend and edit-text actions (chain v1.1.3). */}
                  <ProjectManagePanel
                    project={p}
                    categories={categories}
                    councils={availableCouncils}
                    availableTags={availableTags}
                    loadingTags={loadingTags}
                    canCreateTags={canCreateTags}
                    refreshTags={refreshTags}
                    onChanged={() => { void refreshProjects(); void fetchAdminInvites(); }}
                  />
                  {/* Swarm threads about this project; its creator and
                      accepted admins pin. */}
                  <Discussions
                    className="mt-4"
                    subject={`rep/project/${p.id}`}
                    managers={[p.creator, ...(p.admins ?? [])]}
                  />
                  {/* A PROPOSED budget-backed project waits for an approval
                      proposal from its council or that council's Operations
                      Committee. The governance form decides whether the
                      viewer may propose there (member, or anonymously). */}
                  {p.status === ProjectStatus.PROPOSED && !p.permissionless && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                      <span className="text-zinc-500">Awaiting approval:</span>
                      {[...projectApproverGroups(p.council)].reverse().map((groupName) => (
                        <Link
                          key={groupName}
                          href={`/governance?group=${encodeURIComponent(groupName)}&view=community-proposals&action=approve-project&project_id=${p.id}`}
                          className="rounded-md border border-indigo-500/40 bg-indigo-600/10 px-2 py-1 text-indigo-300 hover:bg-indigo-600/20"
                        >
                          Propose approval in the {groupName}
                        </Link>
                      ))}
                    </div>
                  )}
                  {/* How this project's initiatives get reviewed. Editable by
                      the creator or the Operations Committee while the project
                      is ACTIVE, because the reviewer roster fills up over time
                      (chain commit 70dce72). */}
                  <VerificationPolicyPanel
                    project={p}
                    isOpsCommitteeMember={isOpsFor(p.council)}
                    onChanged={() => { void fetchProjects(); }}
                  />

                  {/* The chain refuses stakes once a project is completed,
                      cancelled or expired (ErrProjectTerminal). */}
                  {p.status !== ProjectStatus.COMPLETED &&
                    p.status !== ProjectStatus.CANCELLED &&
                    p.status !== ProjectStatus.EXPIRED && (
                      <StakeOnTarget className="mt-3" targetType={StakeTargetType.PROJECT} targetId={p.id} />
                    )}

                  <div className="mt-3 border-t border-zinc-800 pt-3">
                    <Link
                      href={`/contribute?view=initiatives&project=${p.id}`}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-400 transition-colors hover:text-indigo-300"
                    >
                      <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 13.5l10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75z" />
                      </svg>
                      View initiatives in this project
                    </Link>
                  </div>
                </div>
              )}
            </div>
          ))}
          {nextKey && (
            <button
              onClick={loadMore}
              disabled={loadingMore}
              className="mt-3 w-full rounded-lg border border-zinc-800 py-2 text-xs text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200 disabled:opacity-50"
            >
              {loadingMore ? "Loading..." : "Load more"}
            </button>
          )}
        </div>
      )}
      </div>

      {/* Right rail: projects ranked by approved budget. */}
      <aside className="hidden w-72 shrink-0 xl:block">
        <div className="sticky top-24 space-y-4">
          <TrendingRailCard
            items={trendingProjects}
            emptyText="No funded projects yet."
            onSelect={handleTrendingSelect}
          />
        </div>
      </aside>
    </div>
  );
}

// Renders the per-project "expires in N blocks" hint for PROPOSED rows.
// Falls back to "expires at block N" when the chain head couldn't be fetched
// (so the data is still legible, just without a delta). Amber under 100
// blocks, red under 10 — that's the window where a council approval should
// be moving rather than queued.
function ProposedExpiryHint({
  expiryBlockHeight,
  latestHeight,
}: {
  expiryBlockHeight: string;
  latestHeight: bigint | null;
}) {
  let expiry: bigint;
  try {
    expiry = BigInt(expiryBlockHeight);
  } catch {
    return null;
  }
  if (latestHeight === null) {
    return <span title="Latest block height unavailable">Expires at block {expiryBlockHeight}</span>;
  }
  const remaining = expiry - latestHeight;
  if (remaining <= BigInt(0)) {
    // EndBlocker hasn't run yet but the deadline has passed — flag it.
    return <span className="text-amber-400">Expiring this block</span>;
  }
  const cls = remaining < BigInt(10)
    ? "text-red-400"
    : remaining < BigInt(100)
      ? "text-amber-400"
      : "text-zinc-500";
  return <span className={cls}>Expires in {remaining.toString()} blocks</span>;
}
