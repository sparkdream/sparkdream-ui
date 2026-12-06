"use client";

import { useState, useEffect, useMemo } from "react";
import NameOrAddress from "@/components/NameOrAddress";
import { loadRepMember } from "@/lib/repMember";
import type { Category, Group, Member } from "@/types/commons";
import { BallotMode, BallotModeNumber, groupBallotMode } from "@/types/commons";
import { CollectMsgTypeUrls, CommonsMsgTypeUrls, ForumMsgTypeUrls, RepIdentityMsgTypeUrls, RepMsgTypeUrls } from "@/lib/tx";
import { getRepInitiative, getCouncilMembers, getGrantsByGranter, getPolicyPermissions, getSessionParams, listCategories, listCurationReviews, listGroups, listRepMemberMigrations, listRepProjects } from "@/lib/api";
import type { Initiative, MemberMigration, RepProject } from "@/types/rep";
import { INITIATIVE_STATUS_LABELS, InitiativeStatus, MIGRATION_PATH_LABELS, MigrationPath, MigrationStatus, ProjectStatus, MemberStatus, MAX_PROJECT_ADMINS } from "@/types/rep";
import type { CurationReview } from "@/types/collect";
import { formatPeriod, int, isLive } from "@/lib/grants";
import type { Grant } from "@/types/session";
import { useWallet } from "@/contexts/WalletContext";
import { useChainConfig } from "@/contexts/ChainConfigContext";
import { microToPlainAmount, parseDreamToUdream, parseSparkToUspark, truncateAddress } from "@/lib/utils";
import { approvalProblem, councilLabel, projectApproverGroups } from "@/lib/projectCouncil";
import { useDreamDenom } from "@/hooks/useDreamDenom";
import { canSpendTreasury } from "@/lib/commons";
import NumberInput from "@/components/NumberInput";
import AnonymousToggle from "@/components/AnonymousToggle";
import { SHIELD_PHASE_LABELS, useAnonymousSubmit } from "@/hooks/useShieldIdentity";
import ContentLicenseNotice from "@/components/license/ContentLicenseNotice";
import ForceMigrationBatch, { useForceBatchChecks } from "./ForceMigrationBatch";
import { MAX_PROPOSAL_MESSAGES, emptyForceRow, filledForceRows, forceBatchSummary, type ForceRow } from "@/lib/forceMigrationBatch";
import StorageProposalFields, {
  STORAGE_PROPOSAL_TYPES,
  STORAGE_REQUIRED_MESSAGES,
  isStorageProposalKind,
  type StorageDraft,
  type StorageProposalKind,
} from "./StorageProposalFields";
import { packStorageCouncilMsg } from "@/lib/storageCouncilMsgs";
import { deferEffect } from "@/lib/deferEffect";

export type ProposalType =
  | "general"
  | "invite"
  | "remove"
  | "treasury-spend"
  | "recurring-spend"
  | "cancel-recurring"
  | "update-config"
  | "create-category"
  | "delete-category"
  | "unhide-post"
  | "force-migration"
  | "cancel-migration"
  | "complete-project"
  | "approve-project"
  | "set-project-admins"
  | "resolve-curation"
  | "sponsor-initiative"
  | StorageProposalKind;

const PROPOSAL_TYPES: { value: ProposalType; label: string; description: string }[] = [
  { value: "general", label: "General vote", description: "Signaling vote with no executable action" },
  { value: "treasury-spend", label: "Treasury spend", description: "Propose sending funds from the council treasury" },
  { value: "recurring-spend", label: "Recurring payment", description: "Pay an address a fixed amount each period, which it claims" },
  { value: "cancel-recurring", label: "Cancel recurring payment", description: "Stop one of this council's recurring payments" },
  { value: "invite", label: "Invite member", description: "Propose adding a new council member" },
  { value: "remove", label: "Remove member", description: "Propose removing a council member" },
  { value: "update-config", label: "Update config", description: "Propose changing a child committee's settings" },
  { value: "create-category", label: "Create Swarm category", description: "Propose creating a new Swarm category" },
  { value: "delete-category", label: "Delete Swarm category", description: "Propose removing an empty Swarm category" },
  { value: "unhide-post", label: "Unhide Swarm post", description: "Council override of a sentinel hide past the self-correct window" },
  { value: "force-migration", label: "Move memberships", description: "Move one or more members who lost their key, with no recovery code, to new addresses" },
  { value: "cancel-migration", label: "Cancel a membership move", description: "Stop a pending key change or committee move" },
  { value: "approve-project", label: "Approve project budget", description: "Activate a proposed project with its DREAM budget and SPARK from this body's treasury" },
  { value: "set-project-admins", label: "Name project admins", description: "Invite admins to run an active project whose creator is no longer an active member" },
  { value: "complete-project", label: "Complete project", description: "Record an active project as completed and settle its stakes" },
  { value: "resolve-curation", label: "Resolve curation challenge", description: "Decide a challenge against a curator's collection review" },
  { value: "sponsor-initiative", label: "Sponsor initiative", description: "Escrow treasury SPARK for an initiative's assignee, paid if the work completes" },
  // x/storage: approvals, voids, flags and prices (StorageProposalFields).
  ...STORAGE_PROPOSAL_TYPES,
];

// Inner message types each proposal kind would broadcast — used to filter the
// picker against the group's PolicyPermissions.allowed_messages. The chain
// rejects a proposal whose inner messages aren't all in that list with
// `msg %s not allowed for policy %s` (see x/commons/keeper/msg_server_proposals.go).
// `general` carries no executable message so it's always available.
const REQUIRED_MESSAGES: Record<ProposalType, string[]> = {
  "general": [],
  "treasury-spend": [CommonsMsgTypeUrls.SpendFromCommons],
  "recurring-spend": [CommonsMsgTypeUrls.ScheduleRecurringSpend],
  "cancel-recurring": [CommonsMsgTypeUrls.CancelRecurringSpend],
  "invite": [CommonsMsgTypeUrls.UpdateGroupMembers],
  "remove": [CommonsMsgTypeUrls.UpdateGroupMembers],
  "update-config": [CommonsMsgTypeUrls.UpdateGroupConfig],
  "create-category": [CommonsMsgTypeUrls.CreateCategory],
  "delete-category": [CommonsMsgTypeUrls.DeleteCategory],
  "unhide-post": [ForumMsgTypeUrls.UnhidePost],
  // x/rep member key migration: only the Commons Governance Committee (the
  // chain's "hr" committee) and governance hold these permissions.
  "force-migration": [RepIdentityMsgTypeUrls.ForceMigration],
  "cancel-migration": [RepIdentityMsgTypeUrls.CancelMigration],
  // Operations Committees (and gov) hold these.
  "complete-project": [RepMsgTypeUrls.CompleteProject],
  // The three councils and their Operations Committees hold this.
  "approve-project": [RepMsgTypeUrls.ApproveProjectBudget],
  // Recovery path of MsgSetProjectAdmins: the project's council or its
  // Operations Committee, only while the creator is not an active member.
  "set-project-admins": [RepMsgTypeUrls.SetProjectAdmins],
  "resolve-curation": [CollectMsgTypeUrls.ResolveCurationChallenge],
  // Councils and committees hold this (chain v1.1.2 SPARK pay).
  "sponsor-initiative": [RepMsgTypeUrls.SponsorInitiative],
  // x/storage: a body is offered what its list holds. The Technical
  // Operations Committee, the storage operators' controller, holds the
  // operator side (approve, remove, void) and the price message; the Commons
  // Council and the Commons Operations Committee hold the scanner side
  // (approve, remove, unflag) as well as the operator side
  // (docs/x-storage-spec.md §7 and §8.2 in the chain repo).
  ...STORAGE_REQUIRED_MESSAGES,
};

interface NewCommunityProposalProps {
  group: Group;
  members: Member[];
  onClose: () => void;
  onSuccess: () => void;
  initialType?: ProposalType;
  /** Pre-fill the unhide-post form when the proposal type defaults to "unhide-post". */
  initialPostId?: string;
  /** Pre-fill the sponsor-initiative form (deep link from an initiative). */
  initialInitiativeId?: string;
  /** Pre-fill the approve-project form (deep link from a proposed project). */
  initialProjectId?: string;
  /** The proposer isn't on this council: the proposal can only be submitted
   *  anonymously, which x/commons accepts from any member. */
  anonymousOnly?: boolean;
}

export default function NewCommunityProposal({
  group,
  members,
  onClose,
  onSuccess,
  initialType,
  initialPostId,
  initialInitiativeId,
  initialProjectId,
  anonymousOnly = false,
}: NewCommunityProposalProps) {
  const { address, signAndBroadcast } = useWallet();
  const [anonymousChoice, setAnonymous] = useState(false);
  const anonymous = anonymousOnly || anonymousChoice;
  // How the proposal will be voted (x/commons §11.2): a SECRET group always
  // votes secretly, a PROPOSER_CHOICE group lets the proposer ask for it.
  const ballotMode = groupBallotMode(group);
  const [secretBallot, setSecretBallot] = useState(false);
  const { submit: submitAnonymously, phase: anonPhase, shield } = useAnonymousSubmit();
  const { config } = useChainConfig();
  const dream = useDreamDenom();
  const canSpend = canSpendTreasury(group);
  // Reject a deep-linked initialType="treasury-spend" for non-spending groups
  // — otherwise the picker would hide the option but the spend form would
  // still render for the seeded `type`.
  const spendTypes: ProposalType[] = ["treasury-spend", "recurring-spend", "cancel-recurring", "sponsor-initiative"];
  const safeInitialType: ProposalType | undefined =
    initialType && spendTypes.includes(initialType) && !canSpend ? "general" : initialType;
  const [type, setType] = useState<ProposalType>(safeInitialType ?? "general");
  // The group's chain-side AllowedMessages — `null` while loading so the
  // picker doesn't briefly hide options before settling.
  const [allowedMessages, setAllowedMessages] = useState<string[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    getPolicyPermissions(group.policy_address)
      .then((res) => {
        if (!cancelled) setAllowedMessages(res.policy_permissions?.allowed_messages ?? []);
      })
      .catch(() => {
        // Treat a missing/erroring permissions record as no executables
        // allowed — the chain would reject anyway.
        if (!cancelled) setAllowedMessages([]);
      });
    return () => { cancelled = true; };
  }, [group.policy_address]);
  const [metadata, setMetadata] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Target group for member changes — own group, or the group this committee
  // is the electoral authority for. The chain (msg_server_update_group_members)
  // accepts the signer when it equals the target's parent OR its
  // `electoral_policy_address`; `parent_policy_address` would be the right
  // pointer for Tech/Eco governance committees (which sit directly under their
  // councils) but is wrong for the Commons Governance Committee, whose parent
  // is the Supervisory Board — Commons Council is reached purely via electoral
  // delegation (`Commons Council.electoral_policy_address = commonsGovPolicy`
  // in the chain's genesis bootstrap). Resolving by electoral relationship
  // works uniformly for all three governance committees.
  const [electoralFor, setElectoralFor] = useState<Group | null>(null);
  const [memberTarget, setMemberTarget] = useState<"self" | "managed">("self");
  // Auto-flip to "managed" once we learn this group is an electoral authority,
  // but only the first time — don't fight a user who clicked back to "self".
  const [defaultedToManaged, setDefaultedToManaged] = useState(false);
  useEffect(() => deferEffect(() => {
    if (electoralFor && !defaultedToManaged) {
      setMemberTarget("managed");
      setDefaultedToManaged(true);
    }
  }), [electoralFor, defaultedToManaged]);
  const targetPolicyAddress = memberTarget === "managed" && electoralFor
    ? electoralFor.policy_address
    : group.policy_address;

  // Invite fields
  const [inviteAddress, setInviteAddress] = useState("");
  const [inviteWeight, setInviteWeight] = useState("1");

  // Remove fields
  const [removeAddress, setRemoveAddress] = useState("");
  // Members of the managed (electoral) target group, lazily loaded so the
  // "Member to Remove" picker lists *that* council's members instead of the
  // submitting committee's (the chain stores members per group in a separate
  // `(councilName, address)` collection). Falls back to the prop `members`
  // when the picker is in "self" mode.
  const [targetMembers, setTargetMembers] = useState<Member[]>([]);
  useEffect(() => {
    if (memberTarget !== "managed" || !electoralFor) return;
    let cancelled = false;
    getCouncilMembers(electoralFor.index)
      .then((res) => {
        if (!cancelled) setTargetMembers(res.members || []);
      })
      .catch(() => {
        if (!cancelled) setTargetMembers([]);
      });
    return () => { cancelled = true; };
  }, [memberTarget, electoralFor]);
  // Reset the selection when the user flips the target so we never submit
  // a stale address that belongs to the other group.
  useEffect(() => deferEffect(() => {
    setRemoveAddress("");
  }), [memberTarget]);
  const displayedMembers =
    memberTarget === "managed" && electoralFor ? targetMembers : members;

  // Treasury spend fields
  const [spendRecipient, setSpendRecipient] = useState("");
  const [spendAmount, setSpendAmount] = useState("");

  // Recurring payment fields. The chain bounds the period from below and the
  // schedule's length from above (x/session params); a payment is claimed
  // one period at a time by the recipient.
  const [recurRecipient, setRecurRecipient] = useState("");
  const [recurAmount, setRecurAmount] = useState("");
  const [recurPeriodDays, setRecurPeriodDays] = useState("30");
  const [recurEndDate, setRecurEndDate] = useState("");
  const [recurNote, setRecurNote] = useState("");
  const [recurBounds, setRecurBounds] = useState<{ minPeriod: number; maxDuration: number } | null>(null);
  // This council's live recurring payments, for the cancel picker
  const [schedules, setSchedules] = useState<Grant[]>([]);
  const [cancelId, setCancelId] = useState("");
  useEffect(() => {
    if (type !== "recurring-spend" && type !== "cancel-recurring") return;
    let cancelled = false;
    getSessionParams()
      .then((res) => {
        if (cancelled) return;
        const minPeriod = int(res.params?.min_recurring_period_seconds) || 86_400;
        const maxDuration = int(res.params?.max_recurring_duration_seconds) || 365 * 86_400;
        setRecurBounds({ minPeriod, maxDuration });
        // default end: just inside the longest schedule the chain allows
        setRecurEndDate((d) => d || new Date(Date.now() + maxDuration * 1000 - 86_400_000).toISOString().slice(0, 10));
      })
      .catch(() => {});
    getGrantsByGranter(group.policy_address, "GRANT_TYPE_RECURRING_PULL")
      .then((res) => !cancelled && setSchedules((res.grants || []).filter(isLive)))
      .catch(() => !cancelled && setSchedules([]));
    return () => { cancelled = true; };
  }, [type, group.policy_address]);

  // Update config fields — targets a child group, not self
  const [childGroups, setChildGroups] = useState<Group[]>([]);
  const [configTargetGroup, setConfigTargetGroup] = useState("");
  const [configVoteThreshold, setConfigVoteThreshold] = useState("");
  const [configVotingPeriod, setConfigVotingPeriod] = useState("");
  const [configMinExecPeriod, setConfigMinExecPeriod] = useState("");
  const [configMinMembers, setConfigMinMembers] = useState("");
  const [configMaxMembers, setConfigMaxMembers] = useState("");
  const [configTermDuration, setConfigTermDuration] = useState("");
  const [configPolicyType, setConfigPolicyType] = useState("");
  const [configBallotMode, setConfigBallotMode] = useState("");

  // Create category fields
  const [categoryTitle, setCategoryTitle] = useState("");
  const [categoryDescription, setCategoryDescription] = useState("");
  const [categoryMembersOnly, setCategoryMembersOnly] = useState(true);
  const [categoryAdminOnly, setCategoryAdminOnly] = useState(false);

  // Delete category fields
  const [existingCategories, setExistingCategories] = useState<Category[]>([]);
  const [deleteCategoryId, setDeleteCategoryId] = useState("");

  // Unhide post fields. Pre-filled from `initialPostId` when the parent
  // governance page is reached via the SentinelPanel deep-link
  // (`/governance?...&action=unhide-post&post_id=N`).
  const [unhidePostId, setUnhidePostId] = useState(initialPostId ?? "");

  // Sponsor-initiative fields: treasury SPARK escrowed for an initiative's
  // assignee (MsgSponsorInitiative signed by the group policy). The preview
  // reads the initiative so the council votes on a named piece of work.
  const [sponsorInitiativeId, setSponsorInitiativeId] = useState(initialInitiativeId ?? "");
  const [sponsorAmount, setSponsorAmount] = useState("");
  // Keyed by the id it was read for; undefined while nothing valid is typed
  // or the read for the current id hasn't landed.
  const [sponsorRead, setSponsorRead] = useState<{ id: string; initiative: Initiative | null } | null>(null);
  const sponsorIdTrimmed = sponsorInitiativeId.trim();
  const sponsorTarget: Initiative | null | undefined =
    type === "sponsor-initiative" && sponsorRead && sponsorRead.id === sponsorIdTrimmed
      ? sponsorRead.initiative
      : undefined;
  useEffect(() => {
    const id = sponsorIdTrimmed;
    if (type !== "sponsor-initiative" || !/^\d+$/.test(id)) return;
    let live = true;
    const t = setTimeout(() => {
      getRepInitiative(id)
        .then((r) => live && setSponsorRead({ id, initiative: r.initiative ?? null }))
        .catch(() => live && setSponsorRead({ id, initiative: null }));
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [type, sponsorIdTrimmed]);

  // Member migration rows (Commons Governance Committee), one
  // MsgForceMigration each. Every new address still has to accept, and the
  // member may object to a jury during the council delay, so a mistaken or
  // hostile move is not final on execution.
  const [forceRows, setForceRows] = useState<ForceRow[]>(() => [emptyForceRow()]);
  const forceChecks = useForceBatchChecks(forceRows, config.bech32Prefix, type === "force-migration");
  // Pending KEY and COUNCIL migrations, for the cancel picker. A RECOVERY
  // migration is cancellable by governance only.
  const [cancellableMigrations, setCancellableMigrations] = useState<MemberMigration[]>([]);
  const [cancelMigrationId, setCancelMigrationId] = useState("");
  useEffect(() => {
    if (type !== "cancel-migration") return;
    let cancelled = false;
    Promise.all(
      [MigrationStatus.REQUESTED, MigrationStatus.ACCEPTED, MigrationStatus.OBJECTED].map((status) =>
        listRepMemberMigrations({ status }, { limit: "100" }).then((r) => r.migrations ?? []).catch(() => [])
      )
    ).then((lists) => {
      if (cancelled) return;
      setCancellableMigrations(
        lists.flat().filter((m) => m.path === MigrationPath.KEY || m.path === MigrationPath.COUNCIL)
      );
    });
    return () => { cancelled = true; };
  }, [type]);

  // Active projects, for the complete-project picker. The chain refuses
  // completion while any initiative is open or a challenge is active.
  const [activeProjects, setActiveProjects] = useState<RepProject[]>([]);
  const [completeProjectId, setCompleteProjectId] = useState("");
  useEffect(() => {
    if (type !== "complete-project" && type !== "set-project-admins") return;
    let cancelled = false;
    listRepProjects({ limit: "200" })
      .then((res) => {
        if (cancelled) return;
        const list = (res.project ?? []).filter((p) => p.status === ProjectStatus.ACTIVE);
        setActiveProjects(list);
        if (list.length > 0) setCompleteProjectId((prev) => prev || list[0].id);
      })
      .catch(() => { /* leave the list empty */ });
    return () => { cancelled = true; };
  }, [type]);

  // Recovery of an abandoned project (x/rep MsgSetProjectAdmins, chain
  // v1.1.3): when the creator of an ACTIVE project is no longer an active
  // member, the project's council or that council's Operations Committee may
  // name its admins by proposal. The members named are invited and accept
  // like any other. The chain refuses it while the creator is active.
  const recoverableProjects = useMemo(
    () => activeProjects.filter((p) => projectApproverGroups(p.council).includes(group.index)),
    [activeProjects, group.index],
  );
  const [adminsPick, setAdminsProjectId] = useState("");
  const adminsProject = recoverableProjects.find((p) => p.id === adminsPick) ?? recoverableProjects[0];
  const [adminsText, setAdminsText] = useState("");
  const adminsList = useMemo(
    () => adminsText.split(/[\s,]+/).map((a) => a.trim()).filter(Boolean),
    [adminsText],
  );
  // null: not known yet. Read per picked project, from the shared member cache.
  const [adminsCreatorActive, setAdminsCreatorActive] = useState<{ projectId: string; active: boolean } | null>(null);
  useEffect(() => {
    if (type !== "set-project-admins" || !adminsProject) return;
    let cancelled = false;
    loadRepMember(adminsProject.creator).then((m) => {
      if (!cancelled) setAdminsCreatorActive({ projectId: adminsProject.id, active: m?.status === MemberStatus.ACTIVE });
    });
    return () => { cancelled = true; };
  }, [type, adminsProject]);
  const creatorStillActive = adminsCreatorActive?.projectId === adminsProject?.id && adminsCreatorActive?.active === true;
  const adminsProblem =
    !adminsProject
      ? "No active project of this body's council."
      : creatorStillActive
        ? "The project's creator is an active member, so only they name its admins."
        : adminsList.length > MAX_PROJECT_ADMINS
          ? `At most ${MAX_PROJECT_ADMINS} admins.`
          : new Set(adminsList).size !== adminsList.length
            ? "Each admin must be a different address."
            : adminsList.includes(adminsProject.creator)
              ? "The creator can't be named as an admin."
              : adminsList.some((a) => !/^[a-z]+1[02-9ac-hj-np-z]{38}$/.test(a))
                ? "Enter member addresses, one per line."
                : null;

  // Proposed budget-backed projects this body may approve: the project's
  // council or that council's Operations Committee (x/rep ApproveProject).
  // Amounts are typed in whole DREAM/SPARK and pre-filled with the request,
  // which bounds the approval.
  const [approvableProjects, setApprovableProjects] = useState<RepProject[] | null>(null);
  const [approvePick, setApproveProjectId] = useState(initialProjectId ?? "");
  // Edits the proposer typed, tied to the project they were typed for, so a
  // different pick starts again from its own request. Derived rather than
  // reset in an effect.
  const [approveEdits, setApproveEdits] = useState<{ projectId: string; budget?: string; spark?: string }>({ projectId: "" });
  useEffect(() => {
    if (type !== "approve-project") return;
    let cancelled = false;
    listRepProjects({ limit: "200" })
      .then((res) => {
        if (cancelled) return;
        const list = (res.project ?? []).filter(
          (p) =>
            p.status === ProjectStatus.PROPOSED &&
            !p.permissionless &&
            projectApproverGroups(p.council).includes(group.index)
        );
        setApprovableProjects(list);
      })
      .catch(() => { if (!cancelled) setApprovableProjects([]); });
    return () => { cancelled = true; };
  }, [type, group.index]);
  // The deep-linked or picked project, else the first approvable one.
  const approveTarget =
    approvableProjects?.find((p) => p.id === approvePick) ?? approvableProjects?.[0];
  const editsApply = !!approveTarget && approveEdits.projectId === approveTarget.id;
  const approveBudget =
    editsApply && approveEdits.budget !== undefined
      ? approveEdits.budget
      : microToPlainAmount(approveTarget?.requested_budget);
  const approveSpark =
    editsApply && approveEdits.spark !== undefined
      ? approveEdits.spark
      : microToPlainAmount(approveTarget?.requested_spark ?? "0") || "0";
  const setApproveBudget = (budget: string) => {
    if (!approveTarget) return;
    setApproveEdits((e) => ({ ...(e.projectId === approveTarget.id ? e : {}), projectId: approveTarget.id, budget }));
  };
  const setApproveSpark = (spark: string) => {
    if (!approveTarget) return;
    setApproveEdits((e) => ({ ...(e.projectId === approveTarget.id ? e : {}), projectId: approveTarget.id, spark }));
  };
  const approveBudgetMicro = parseDreamToUdream(approveBudget.trim() || "0");
  const approveSparkMicro = parseSparkToUspark(approveSpark.trim() || "0");
  const approveProblem = !approveTarget
    ? "Pick a project to approve."
    : approveBudgetMicro === null || approveSparkMicro === null
      ? "Enter amounts as numbers."
      : approvalProblem(approveTarget.requested_budget, approveTarget.requested_spark, approveBudgetMicro, approveSparkMicro) ??
        (approveSparkMicro !== "0" && !canSpend ? "This body has no treasury to escrow SPARK from; approve with 0 SPARK." : null);

  // Curation challenge verdict. No chain-wide index of open challenges
  // exists, so the reviews are loaded per collection.
  const [curationCollectionId, setCurationCollectionId] = useState("");
  const [challengedReviews, setChallengedReviews] = useState<CurationReview[] | null>(null);
  const [curationReviewId, setCurationReviewId] = useState("");
  const [curationUpheld, setCurationUpheld] = useState(false);
  const [curationReason, setCurationReason] = useState("");
  useEffect(() => deferEffect(() => {
    const id = curationCollectionId.trim();
    if (type !== "resolve-curation" || !/^\d+$/.test(id)) {
      setChallengedReviews(null);
      return;
    }
    let cancelled = false;
    listCurationReviews(id, { limit: "200" })
      .then((res) => {
        if (cancelled) return;
        // Pending exactly as x/collect isChallengePending: challenged, not
        // overturned, and still carrying its challenger.
        const open = (res.reviews ?? []).filter((r) => r.challenged && !r.overturned && !!r.challenger);
        setChallengedReviews(open);
        setCurationReviewId(open[0]?.id ?? "");
      })
      .catch(() => { if (!cancelled) setChallengedReviews([]); });
    return () => { cancelled = true; };
  }), [type, curationCollectionId]);

  // x/storage proposals: StorageProposalFields owns the fields and reports
  // the message it would send, or what is wrong with the fields.
  const [storageDraft, setStorageDraft] = useState<StorageDraft | null>(null);

  // Lazily load existing categories when the delete-category form is shown.
  useEffect(() => {
    if (type !== "delete-category" || existingCategories.length > 0) return;
    let cancelled = false;
    listCategories()
      .then((res) => {
        if (cancelled) return;
        const cats = res.category || [];
        setExistingCategories(cats);
        if (cats.length > 0) setDeleteCategoryId((prev) => prev || cats[0].category_id);
      })
      .catch(() => { /* leave list empty; submit will surface the error */ });
    return () => { cancelled = true; };
  }, [type, existingCategories.length]);

  // Fetch sibling groups once and derive two relationships from the result:
  //  - childGroups: groups this one oversees via the PARENT relationship
  //    (parent_policy_address points here) — drives the update-config picker.
  //    The chain's MsgUpdateGroupConfig authorizes only the target's parent
  //    policy or x/gov, so the electoral relationship must NOT be included
  //    here (it authorizes membership changes only, via UpdateGroupMembers).
  //  - electoralFor: the group THIS one is the electoral authority for
  //    (i.e. some group's `electoral_policy_address` equals our policy
  //    address) — drives the invite/remove "managed" target toggle.
  //    The `g.policy_address !== group.policy_address` filter skips the
  //    self-electoral loop wired into the genesis bootstrap for the Commons
  //    Operations Committee (`SetElectoralDelegation("Commons Operations
  //    Committee", commOpsPolicy)`, which lets it manage its own members);
  //    that's a single-target case where the toggle would just point at
  //    `group` from both buttons.
  useEffect(() => {
    let cancelled = false;
    async function loadGroups() {
      try {
        const res = await listGroups();
        const groups = res.group || [];
        const children = groups.filter(
          (g) =>
            g.policy_address !== group.policy_address &&
            g.parent_policy_address === group.policy_address
        );
        const managed = groups.find(
          (g) =>
            g.electoral_policy_address === group.policy_address &&
            g.policy_address !== group.policy_address
        ) ?? null;
        if (!cancelled) {
          setChildGroups(children);
          if (children.length > 0) setConfigTargetGroup((prev) => prev || children[0].index);
          setElectoralFor(managed);
        }
      } catch {
        // ignore
      }
    }
    loadGroups();
    return () => { cancelled = true; };
  }, [group.policy_address]);

  // Hide proposal types whose inner message the group's policy isn't
  // authorized for (Technical groups have no MsgCreateCategory, governance
  // committees have no MsgSpendFromCommons, etc.). While permissions are
  // still loading we show every option to avoid a flash. update-config is
  // additionally hidden when there's nothing to configure.
  const visibleProposalTypes = PROPOSAL_TYPES.filter((pt) => {
    if (spendTypes.includes(pt.value) && !canSpend) return false;
    if (pt.value === "update-config" && childGroups.length === 0) return false;
    if (allowedMessages === null) return true;
    const required = REQUIRED_MESSAGES[pt.value];
    return required.every((m) => allowedMessages.includes(m));
  });
  // If the currently-picked type got filtered out (e.g. a deep link landed on
  // unhide-post for a group that can't unhide), drop back to the always-on
  // general signaling vote rather than letting the form render a non-submittable
  // body.
  useEffect(() => deferEffect(() => {
    if (allowedMessages === null) return;
    if (!visibleProposalTypes.find((pt) => pt.value === type)) {
      setType("general");
    }
  }), [allowedMessages, visibleProposalTypes, type]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const innerMessages: { typeUrl: string; value: Uint8Array }[] = [];

      if (type === "invite") {
        if (!inviteAddress.trim()) throw new Error("Address is required");
        const { MsgUpdateGroupMembers } = await import(
          "@sparkdreamnft/sparkdreamjs/sparkdream/commons/v1/tx"
        );
        innerMessages.push({
          typeUrl: CommonsMsgTypeUrls.UpdateGroupMembers,
          value: MsgUpdateGroupMembers.encode(
            MsgUpdateGroupMembers.fromPartial({
              authority: group.policy_address,
              groupPolicyAddress: targetPolicyAddress,
              membersToAdd: [inviteAddress.trim()],
              weightsToAdd: [inviteWeight || "1"],
              membersToRemove: [],
            })
          ).finish(),
        });
      } else if (type === "remove") {
        if (!removeAddress) throw new Error("Select a member to remove");
        const { MsgUpdateGroupMembers } = await import(
          "@sparkdreamnft/sparkdreamjs/sparkdream/commons/v1/tx"
        );
        innerMessages.push({
          typeUrl: CommonsMsgTypeUrls.UpdateGroupMembers,
          value: MsgUpdateGroupMembers.encode(
            MsgUpdateGroupMembers.fromPartial({
              authority: group.policy_address,
              groupPolicyAddress: targetPolicyAddress,
              membersToAdd: [],
              weightsToAdd: [],
              membersToRemove: [removeAddress],
            })
          ).finish(),
        });
      } else if (type === "treasury-spend") {
        if (!spendRecipient.trim()) throw new Error("Recipient is required");
        if (!spendAmount || parseFloat(spendAmount) <= 0) throw new Error("Amount is required");
        const { MsgSpendFromCommons } = await import(
          "@sparkdreamnft/sparkdreamjs/sparkdream/commons/v1/tx"
        );
        const microAmount = (parseFloat(spendAmount) * 1_000_000).toFixed(0);
        innerMessages.push({
          typeUrl: CommonsMsgTypeUrls.SpendFromCommons,
          value: MsgSpendFromCommons.encode(
            MsgSpendFromCommons.fromPartial({
              authority: group.policy_address,
              recipient: spendRecipient.trim(),
              amount: [{ denom: config.denom, amount: microAmount }],
            })
          ).finish(),
        });
      } else if (type === "recurring-spend") {
        if (!recurRecipient.trim()) throw new Error("Recipient is required");
        if (!recurAmount || parseFloat(recurAmount) <= 0) throw new Error("Amount per period is required");
        const period = Math.round(parseFloat(recurPeriodDays) * 86_400);
        if (!(period > 0)) throw new Error("Period is required");
        if (recurBounds && period < recurBounds.minPeriod) {
          throw new Error(`The period must be at least ${formatPeriod(recurBounds.minPeriod)}`);
        }
        if (!recurEndDate) throw new Error("End date is required");
        const end = Math.floor(Date.parse(`${recurEndDate}T00:00:00Z`) / 1000);
        // the schedule starts when the proposal executes: measure from now
        const now = Math.floor(Date.now() / 1000);
        if (end - now < period) throw new Error("The end date must leave room for at least one period");
        if (recurBounds && end - now > recurBounds.maxDuration) {
          throw new Error(`A schedule may run at most ${formatPeriod(recurBounds.maxDuration)}`);
        }
        const { MsgScheduleRecurringSpend } = await import(
          "@sparkdreamnft/sparkdreamjs/sparkdream/commons/v1/tx"
        );
        innerMessages.push({
          typeUrl: CommonsMsgTypeUrls.ScheduleRecurringSpend,
          value: MsgScheduleRecurringSpend.encode(
            MsgScheduleRecurringSpend.fromPartial({
              authority: group.policy_address,
              recipient: recurRecipient.trim(),
              amountPerPeriod: [{ denom: config.denom, amount: (parseFloat(recurAmount) * 1_000_000).toFixed(0) }],
              periodSeconds: BigInt(period),
              // 0: the first window opens when the proposal executes
              startTime: BigInt(0),
              endTime: BigInt(end),
              note: recurNote.trim(),
            })
          ).finish(),
        });
      } else if (type === "cancel-recurring") {
        if (!cancelId) throw new Error("Pick a recurring payment to cancel");
        const { MsgCancelRecurringSpend } = await import(
          "@sparkdreamnft/sparkdreamjs/sparkdream/commons/v1/tx"
        );
        innerMessages.push({
          typeUrl: CommonsMsgTypeUrls.CancelRecurringSpend,
          value: MsgCancelRecurringSpend.encode(
            MsgCancelRecurringSpend.fromPartial({ authority: group.policy_address, id: BigInt(cancelId) })
          ).finish(),
        });
      } else if (type === "update-config") {
        if (!configTargetGroup) throw new Error("Select a child group to configure");
        const { MsgUpdateGroupConfig } = await import(
          "@sparkdreamnft/sparkdreamjs/sparkdream/commons/v1/tx"
        );
        innerMessages.push({
          typeUrl: CommonsMsgTypeUrls.UpdateGroupConfig,
          value: MsgUpdateGroupConfig.encode(
            MsgUpdateGroupConfig.fromPartial({
              authority: group.policy_address,
              groupName: configTargetGroup,
              ...(configVoteThreshold ? { voteThreshold: configVoteThreshold } : {}),
              ...(configVotingPeriod ? { votingPeriod: BigInt(parseInt(configVotingPeriod) * 3600) } : {}),
              ...(configMinExecPeriod ? { minExecutionPeriod: BigInt(parseInt(configMinExecPeriod) * 3600) } : {}),
              ...(configMinMembers ? { minMembers: BigInt(configMinMembers) } : {}),
              ...(configMaxMembers ? { maxMembers: BigInt(configMaxMembers) } : {}),
              ...(configTermDuration ? { termDuration: BigInt(parseInt(configTermDuration) * 86400) } : {}),
              ...(configPolicyType ? { policyType: configPolicyType } : {}),
              ...(configBallotMode ? { ballotMode: BallotModeNumber[configBallotMode] } : {}),
            })
          ).finish(),
        });
      } else if (type === "create-category") {
        if (!categoryTitle.trim()) throw new Error("Category title is required");
        const { MsgCreateCategory } = await import(
          "@sparkdreamnft/sparkdreamjs/sparkdream/commons/v1/tx"
        );
        innerMessages.push({
          typeUrl: CommonsMsgTypeUrls.CreateCategory,
          value: MsgCreateCategory.encode(
            MsgCreateCategory.fromPartial({
              creator: group.policy_address,
              title: categoryTitle.trim(),
              description: categoryDescription.trim(),
              membersOnlyWrite: categoryMembersOnly,
              adminOnlyWrite: categoryAdminOnly,
            })
          ).finish(),
        });
      } else if (type === "delete-category") {
        if (!deleteCategoryId) throw new Error("Pick a category to delete");
        const { MsgDeleteCategory } = await import(
          "@sparkdreamnft/sparkdreamjs/sparkdream/commons/v1/tx"
        );
        innerMessages.push({
          typeUrl: CommonsMsgTypeUrls.DeleteCategory,
          value: MsgDeleteCategory.encode(
            MsgDeleteCategory.fromPartial({
              creator: group.policy_address,
              categoryId: BigInt(deleteCategoryId),
            })
          ).finish(),
        });
      } else if (type === "force-migration") {
        const moves = filledForceRows(forceRows);
        if (moves.length === 0) throw new Error("Add at least one member to move");
        if (moves.length > MAX_PROPOSAL_MESSAGES) {
          throw new Error(`A proposal carries at most ${MAX_PROPOSAL_MESSAGES} moves`);
        }
        if (forceChecks.blocked) throw new Error("Fix the rows marked in red first");
        const { MsgForceMigration } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/rep/v1/tx");
        // One message per member. The proposal executes them all or nothing.
        for (const move of moves) {
          innerMessages.push({
            typeUrl: RepIdentityMsgTypeUrls.ForceMigration,
            value: MsgForceMigration.encode(
              MsgForceMigration.fromPartial({
                authority: group.policy_address,
                member: move.member,
                newAddress: move.newAddress,
                evidenceUri: move.evidence,
              })
            ).finish(),
          });
        }
      } else if (type === "cancel-migration") {
        if (!cancelMigrationId) throw new Error("Pick a migration to cancel");
        const { MsgCancelMigration } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/rep/v1/tx");
        innerMessages.push({
          typeUrl: RepIdentityMsgTypeUrls.CancelMigration,
          value: MsgCancelMigration.encode(
            MsgCancelMigration.fromPartial({ signer: group.policy_address, migrationId: BigInt(cancelMigrationId) })
          ).finish(),
        });
      } else if (type === "complete-project") {
        if (!completeProjectId) throw new Error("Pick a project to complete");
        const { MsgCompleteProject } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/rep/v1/tx");
        innerMessages.push({
          typeUrl: RepMsgTypeUrls.CompleteProject,
          value: MsgCompleteProject.encode(
            MsgCompleteProject.fromPartial({ creator: group.policy_address, projectId: BigInt(completeProjectId) })
          ).finish(),
        });
      } else if (type === "set-project-admins") {
        if (adminsProblem || !adminsProject) throw new Error(adminsProblem ?? "Pick a project.");
        const { MsgSetProjectAdmins } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/rep/v1/tx");
        innerMessages.push({
          typeUrl: RepMsgTypeUrls.SetProjectAdmins,
          value: MsgSetProjectAdmins.encode(
            MsgSetProjectAdmins.fromPartial({
              creator: group.policy_address,
              projectId: BigInt(adminsProject.id),
              admins: adminsList,
            })
          ).finish(),
        });
      } else if (type === "approve-project") {
        if (approveProblem || !approveTarget || approveBudgetMicro === null || approveSparkMicro === null) {
          throw new Error(approveProblem ?? "Pick a project to approve.");
        }
        // The approval must be the proposal's only message (x/commons
        // checkProjectApprovalProposal); this type carries nothing else.
        const { MsgApproveProjectBudget } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/rep/v1/tx");
        innerMessages.push({
          typeUrl: RepMsgTypeUrls.ApproveProjectBudget,
          value: MsgApproveProjectBudget.encode(
            MsgApproveProjectBudget.fromPartial({
              approver: group.policy_address,
              projectId: BigInt(approveTarget.id),
              approvedBudget: approveBudgetMicro,
              approvedSpark: approveSparkMicro,
            })
          ).finish(),
        });
      } else if (type === "sponsor-initiative") {
        const id = sponsorInitiativeId.trim();
        if (!/^\d+$/.test(id)) throw new Error("Initiative ID must be a positive integer");
        const amount = parseSparkToUspark(sponsorAmount.trim());
        if (!amount || amount === "0") throw new Error(`Enter a ${config.displayDenom} amount above zero`);
        const { MsgSponsorInitiative } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/rep/v1/tx");
        innerMessages.push({
          typeUrl: RepMsgTypeUrls.SponsorInitiative,
          value: MsgSponsorInitiative.encode(
            MsgSponsorInitiative.fromPartial({ sponsor: group.policy_address, initiativeId: BigInt(id), amount })
          ).finish(),
        });
      } else if (type === "resolve-curation") {
        if (!curationReviewId) throw new Error("Pick a challenged review");
        const { MsgResolveCurationChallenge } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/collect/v1/tx");
        innerMessages.push({
          typeUrl: CollectMsgTypeUrls.ResolveCurationChallenge,
          value: MsgResolveCurationChallenge.encode(
            MsgResolveCurationChallenge.fromPartial({
              creator: group.policy_address,
              reviewId: BigInt(curationReviewId),
              upheld: curationUpheld,
              reason: curationReason.trim(),
            })
          ).finish(),
        });
      } else if (isStorageProposalKind(type)) {
        if (!storageDraft) throw new Error("The form is still loading. Try again in a moment.");
        if (storageDraft.problem || !storageDraft.msg) throw new Error(storageDraft.problem ?? "Fill in the fields first.");
        innerMessages.push(await packStorageCouncilMsg(storageDraft.msg));
      } else if (type === "unhide-post") {
        const trimmed = unhidePostId.trim();
        if (!trimmed) throw new Error("Post ID is required");
        if (!/^\d+$/.test(trimmed)) throw new Error("Post ID must be a positive integer");
        const { MsgUnhidePost } = await import(
          "@sparkdreamnft/sparkdreamjs/sparkdream/forum/v1/tx"
        );
        innerMessages.push({
          typeUrl: ForumMsgTypeUrls.UnhidePost,
          value: MsgUnhidePost.encode(
            MsgUnhidePost.fromPartial({
              creator: group.policy_address,
              postId: BigInt(trimmed),
            })
          ).finish(),
        });
      }
      // "general" has no inner messages — signaling vote only

      const deletedCategoryTitle =
        existingCategories.find((c) => c.category_id === deleteCategoryId)?.title ?? "";
      const proposalMetadata =
        metadata.trim() ||
        defaultMetadata(type, {
          inviteAddress,
          removeAddress,
          spendRecipient,
          spendAmount,
          displayDenom: config.displayDenom,
          recurRecipient,
          recurAmount,
          recurPeriodDays,
          cancelId,
          categoryTitle,
          deletedCategoryTitle,
          deletedCategoryId: deleteCategoryId,
          unhidePostId: unhidePostId.trim(),
          forceRows: filledForceRows(forceRows),
          cancelMigrationId,
          completeProjectName: activeProjects.find((p) => p.id === completeProjectId)?.name ?? "",
          completeProjectId,
          adminsProjectId: adminsProject?.id ?? "",
          adminsProjectName: adminsProject?.name ?? "",
          adminsCount: adminsList.length,
          approveProjectId: approveTarget?.id ?? "",
          approveProjectName: approveTarget?.name ?? "",
          approveBudget: approveBudget.trim() || "0",
          approveSpark: approveSpark.trim() || "0",
          dreamDenom: dream,
          curationReviewId,
          curationUpheld,
          storageSummary: storageDraft?.summary ?? "",
          sponsorInitiativeId: sponsorInitiativeId.trim(),
          sponsorInitiativeTitle: sponsorTarget?.title ?? "",
          sponsorAmount: sponsorAmount.trim(),
        });

      if (anonymous) {
        await submitAnonymously(CommonsMsgTypeUrls.SubmitAnonymousProposal, (shieldAddress) => ({
          proposer: shieldAddress,
          policyAddress: group.policy_address,
          messages: innerMessages,
          metadata: proposalMetadata,
          secretBallot: ballotMode === BallotMode.PROPOSER_CHOICE && secretBallot,
        }));
      } else {
        await signAndBroadcast([
          {
            typeUrl: CommonsMsgTypeUrls.SubmitProposal,
            value: {
              proposer: address,
              policyAddress: group.policy_address,
              messages: innerMessages,
              metadata: proposalMetadata,
              secretBallot: ballotMode === BallotMode.PROPOSER_CHOICE && secretBallot,
            },
          },
        ]);
      }

      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit proposal");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-5 rounded-xl sd-hull-tile p-5"
    >
      <h3 className="text-lg font-semibold text-white">New proposal</h3>

      {/* Proposal type selector */}
      <div>
        <label className="mb-1.5 block text-sm font-medium text-zinc-300">
          Proposal type
        </label>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {visibleProposalTypes.map((pt) => (
            <button
              key={pt.value}
              type="button"
              onClick={() => setType(pt.value)}
              className={`rounded-lg border px-3 py-2 text-left text-sm transition-colors ${
                type === pt.value
                  ? "border-indigo-500/50 bg-indigo-600/15 text-indigo-400"
                  : "border-zinc-700 bg-zinc-800/30 text-zinc-400 hover:border-zinc-600 hover:text-zinc-300"
              }`}
            >
              <div className="font-medium">{pt.label}</div>
              <div className="mt-0.5 text-xs text-zinc-500">{pt.description}</div>
            </button>
          ))}
        </div>
      </div>

      {/* Target group selector for member changes */}
      {electoralFor && (type === "invite" || type === "remove") && (
        <div>
          <label className="mb-1.5 block text-sm font-medium text-zinc-300">
            Target group
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMemberTarget("managed")}
              className={`rounded-lg border px-3 py-2 text-left text-sm transition-colors ${
                memberTarget === "managed"
                  ? "border-indigo-500/50 bg-indigo-600/15 text-indigo-400"
                  : "border-zinc-700 bg-zinc-800/30 text-zinc-400 hover:border-zinc-600 hover:text-zinc-300"
              }`}
            >
              <div className="font-medium">{electoralFor.index}</div>
              <div className="mt-0.5 text-xs text-zinc-500">Manage members of the main council</div>
            </button>
            <button
              type="button"
              onClick={() => setMemberTarget("self")}
              className={`rounded-lg border px-3 py-2 text-left text-sm transition-colors ${
                memberTarget === "self"
                  ? "border-indigo-500/50 bg-indigo-600/15 text-indigo-400"
                  : "border-zinc-700 bg-zinc-800/30 text-zinc-400 hover:border-zinc-600 hover:text-zinc-300"
              }`}
            >
              <div className="font-medium">This committee</div>
              <div className="mt-0.5 text-xs text-zinc-500">Manage own members</div>
            </button>
          </div>
        </div>
      )}

      {/* Type-specific fields */}
      {type === "invite" && (
        <div className="space-y-3">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-zinc-300">
              Address to invite
            </label>
            <input
              type="text"
              value={inviteAddress}
              onChange={(e) => setInviteAddress(e.target.value)}
              placeholder="sprkdrm1..."
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-4 py-2.5 font-mono text-sm text-white placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium text-zinc-300">
              Voting weight
            </label>
            <NumberInput
              min="1"
              value={inviteWeight}
              onChange={(e) => setInviteWeight(e.target.value)}
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-4 py-2.5 text-sm text-white focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
        </div>
      )}

      {type === "remove" && (
        <div>
          <label className="mb-1.5 block text-sm font-medium text-zinc-300">
            Member to remove
          </label>
          <select
            value={removeAddress}
            onChange={(e) => setRemoveAddress(e.target.value)}
            className="sd-select w-full"
          >
            <option value="">Select a member...</option>
            {displayedMembers.map((m) => (
              <option key={m.address} value={m.address}>
                {m.metadata && m.metadata !== "N/A"
                  ? `${m.metadata} (${truncateAddress(m.address)})`
                  : truncateAddress(m.address)}{" "}
                — weight: {m.weight}
              </option>
            ))}
          </select>
        </div>
      )}

      {type === "treasury-spend" && (
        <div className="space-y-3">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-zinc-300">
              Recipient address
            </label>
            <input
              type="text"
              value={spendRecipient}
              onChange={(e) => setSpendRecipient(e.target.value)}
              placeholder="sprkdrm1..."
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-4 py-2.5 font-mono text-sm text-white placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium text-zinc-300">
              Amount ({config.displayDenom})
            </label>
            <NumberInput
              step="any"
              min="0"
              value={spendAmount}
              onChange={(e) => setSpendAmount(e.target.value)}
              placeholder="0.00"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
        </div>
      )}

      {type === "recurring-spend" && (
        <div className="space-y-3">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-zinc-300">Recipient address</label>
            <input
              type="text"
              value={recurRecipient}
              onChange={(e) => setRecurRecipient(e.target.value)}
              placeholder="sprkdrm1..."
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 font-mono"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-zinc-300">
                Amount per period ({config.displayDenom})
              </label>
              <NumberInput
                step="any"
                min="0"
                value={recurAmount}
                onChange={(e) => setRecurAmount(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-zinc-300">Every (days)</label>
              <NumberInput
                step="any"
                min="1"
                value={recurPeriodDays}
                onChange={(e) => setRecurPeriodDays(e.target.value)}
                className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-zinc-300">Ends on (UTC)</label>
              <input
                type="date"
                value={recurEndDate}
                onChange={(e) => setRecurEndDate(e.target.value)}
                className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-zinc-300">Note</label>
              <input
                type="text"
                maxLength={256}
                value={recurNote}
                onChange={(e) => setRecurNote(e.target.value)}
                placeholder="e.g. content-scanner operator pay"
                className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>
          </div>
          <p className="text-xs text-zinc-500">
            The first period starts when the proposal executes. The recipient claims each period, one claim per period (missed
            ones can be claimed later), from the Permissions page.
            {recurBounds &&
              ` The chain allows a period of at least ${formatPeriod(recurBounds.minPeriod)} and a schedule of at most ${formatPeriod(recurBounds.maxDuration)}.`}
            {group.max_spend_per_epoch && group.max_spend_per_epoch !== "0" &&
              ` Claims count toward this council's ${(Number(group.max_spend_per_epoch) / 1_000_000).toLocaleString()} ${config.displayDenom} daily spend cap, and pause if its term lapses.`}
          </p>
        </div>
      )}

      {type === "cancel-recurring" && (
        <div className="space-y-2">
          <label className="mb-1.5 block text-sm font-medium text-zinc-300">Recurring payment</label>
          {schedules.length === 0 ? (
            <div className="rounded-lg border border-zinc-700 bg-zinc-800/30 px-3 py-3 text-sm text-zinc-500">
              This council has no active recurring payments.
            </div>
          ) : (
            <select value={cancelId} onChange={(e) => setCancelId(e.target.value)} className="sd-select w-full">
              <option value="">Choose a payment</option>
              {schedules.map((g) => (
                <option key={g.id} value={g.id}>
                  #{g.id}: {(Number(g.recurring_pull?.amount_per_period?.amount || 0) / 1_000_000).toLocaleString()}{" "}
                  {config.displayDenom} every {formatPeriod(int(g.recurring_pull?.period_seconds))} to {truncateAddress(g.grantee)}
                  {g.note ? ` (${g.note})` : ""}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {type === "update-config" && childGroups.length === 0 && (
        <div className="rounded-lg border border-zinc-700 bg-zinc-800/30 px-3 py-3 text-sm text-zinc-500">
          This group has no child committees to configure.
        </div>
      )}

      {type === "update-config" && childGroups.length > 0 && (
        <div className="space-y-3">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-zinc-300">
              Target committee
            </label>
            <select
              value={configTargetGroup}
              onChange={(e) => setConfigTargetGroup(e.target.value)}
              className="sd-select w-full"
            >
              {childGroups.map((g) => (
                <option key={g.index} value={g.index}>{g.index}</option>
              ))}
            </select>
          </div>
          <p className="text-xs text-zinc-500">
            Leave fields blank to keep their current values.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-400">
                Vote threshold
              </label>
              <input
                type="text"
                value={configVoteThreshold}
                onChange={(e) => setConfigVoteThreshold(e.target.value)}
                placeholder="e.g. 0.51"
                className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-400">
                Policy type
              </label>
              <select
                value={configPolicyType}
                onChange={(e) => setConfigPolicyType(e.target.value)}
                className="sd-select w-full"
              >
                <option value="">No change</option>
                <option value="percentage">Percentage</option>
                <option value="threshold">Threshold</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-400">
                Ballot mode
              </label>
              <select
                value={configBallotMode}
                onChange={(e) => setConfigBallotMode(e.target.value)}
                className="sd-select w-full"
              >
                <option value="">No change</option>
                <option value={BallotMode.OPEN}>Open votes</option>
                <option value={BallotMode.SECRET}>Secret ballot for every proposal</option>
                <option value={BallotMode.PROPOSER_CHOICE}>Proposer chooses</option>
              </select>
              {configBallotMode && configBallotMode !== BallotMode.OPEN && (
                <p className="mt-1 text-xs text-zinc-500">
                  Secret ballots need equal member weights and at least 5 members with an anonymous identity, or proposals can&apos;t open.
                </p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-400">
                Voting period (hours)
              </label>
              <NumberInput
                value={configVotingPeriod}
                onChange={(e) => setConfigVotingPeriod(e.target.value)}
                placeholder="e.g. 48"
                className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-400">
                Min execution period (hours)
              </label>
              <NumberInput
                value={configMinExecPeriod}
                onChange={(e) => setConfigMinExecPeriod(e.target.value)}
                placeholder="e.g. 0"
                className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-400">
                Min members
              </label>
              <NumberInput
                min="1"
                value={configMinMembers}
                onChange={(e) => setConfigMinMembers(e.target.value)}
                className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-400">
                Max members
              </label>
              <NumberInput
                min="1"
                value={configMaxMembers}
                onChange={(e) => setConfigMaxMembers(e.target.value)}
                className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-zinc-400">
                Term duration (days)
              </label>
              <NumberInput
                value={configTermDuration}
                onChange={(e) => setConfigTermDuration(e.target.value)}
                placeholder="e.g. 365"
                className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>
        </div>
      )}

      {type === "create-category" && (
        <div className="space-y-3">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-zinc-300">
              Category title
            </label>
            <input
              type="text"
              value={categoryTitle}
              onChange={(e) => setCategoryTitle(e.target.value)}
              placeholder="e.g. Technical, Off-Topic"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium text-zinc-300">
              Description
            </label>
            <input
              type="text"
              value={categoryDescription}
              onChange={(e) => setCategoryDescription(e.target.value)}
              placeholder="What this category is for..."
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
          <div className="flex gap-4">
            <label className="flex items-center gap-2 text-sm text-zinc-300">
              <input
                type="checkbox"
                checked={categoryMembersOnly}
                onChange={(e) => setCategoryMembersOnly(e.target.checked)}
                className="rounded border-zinc-600 bg-zinc-800"
              />
              Members only write
            </label>
            <label className="flex items-center gap-2 text-sm text-zinc-300">
              <input
                type="checkbox"
                checked={categoryAdminOnly}
                onChange={(e) => setCategoryAdminOnly(e.target.checked)}
                className="rounded border-zinc-600 bg-zinc-800"
              />
              Admin only write
            </label>
          </div>
        </div>
      )}

      {type === "delete-category" && (
        <div className="space-y-3">
          {existingCategories.length === 0 ? (
            <div className="rounded-lg border border-zinc-700 bg-zinc-800/30 px-3 py-3 text-sm text-zinc-500">
              No categories exist yet.
            </div>
          ) : (
            <div>
              <label className="mb-1.5 block text-sm font-medium text-zinc-300">
                Category to delete
              </label>
              <select
                value={deleteCategoryId}
                onChange={(e) => setDeleteCategoryId(e.target.value)}
                className="sd-select w-full"
              >
                {existingCategories.map((c) => (
                  <option key={c.category_id} value={c.category_id}>
                    #{c.category_id} — {c.title}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-zinc-500">
                The chain refuses to delete a category that still has forum posts. Move or
                archive any remaining threads first.
              </p>
            </div>
          )}
        </div>
      )}

      {type === "sponsor-initiative" && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-zinc-300">Initiative ID</label>
              <input
                type="text"
                inputMode="numeric"
                value={sponsorInitiativeId}
                onChange={(e) => setSponsorInitiativeId(e.target.value)}
                placeholder="e.g. 12"
                className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-4 py-2.5 font-mono text-sm text-white placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-zinc-300">
                Amount ({config.displayDenom})
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={sponsorAmount}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === "" || /^\d*\.?\d*$/.test(v)) setSponsorAmount(v);
                }}
                placeholder="e.g. 100"
                className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-4 py-2.5 font-mono text-sm text-white placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>
          </div>
          {sponsorTarget === null && (
            <p className="text-xs text-red-400">No initiative with that ID.</p>
          )}
          {sponsorTarget && (
            <p className="text-xs text-zinc-400">
              #{sponsorTarget.id} {sponsorTarget.title} ·{" "}
              {INITIATIVE_STATUS_LABELS[sponsorTarget.status] ?? sponsorTarget.status}
              {sponsorTarget.status !== InitiativeStatus.OPEN &&
                sponsorTarget.status !== InitiativeStatus.ASSIGNED && (
                  <span className="text-red-400"> · only open or assigned work can be sponsored</span>
                )}
            </p>
          )}
          <p className="text-xs leading-relaxed text-zinc-500">
            Moved from this body&apos;s treasury into escrow when the proposal executes. Paid to the
            assignee in full if the initiative completes, and refunded here if it is closed or
            rejected. It counts against this body&apos;s spend limit and the tier&apos;s treasury
            {" "}{config.displayDenom}{" "}
            cap. The chain refuses it if one of this body&apos;s members is the assignee,
            the initiative creator, or the project&apos;s creator or one of its admins.
          </p>
        </div>
      )}

      {type === "unhide-post" && (
        <div className="space-y-3">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-zinc-300">
              Post ID to unhide
            </label>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              value={unhidePostId}
              onChange={(e) => setUnhidePostId(e.target.value)}
              placeholder="e.g. 42"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-4 py-2.5 font-mono text-sm text-white placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
            <p className="mt-1 text-xs text-zinc-500">
              Council override of a sentinel hide. Use this for hides past the
              sentinel self-correct window. The chain refuses if the post&apos;s
              category was deleted while it was hidden.
            </p>
          </div>
        </div>
      )}

      {type === "force-migration" && (
        <ForceMigrationBatch
          rows={forceRows}
          onChange={setForceRows}
          checks={forceChecks}
          prefix={config.bech32Prefix}
        />
      )}

      {type === "cancel-migration" && (
        <div className="space-y-2">
          <label className="mb-1.5 block text-sm font-medium text-zinc-300">Pending migration</label>
          {cancellableMigrations.length === 0 ? (
            <div className="rounded-lg border border-zinc-700 bg-zinc-800/30 px-3 py-3 text-sm text-zinc-500">
              No pending key changes or committee moves.
            </div>
          ) : (
            <select value={cancelMigrationId} onChange={(e) => setCancelMigrationId(e.target.value)} className="sd-select w-full">
              <option value="">Choose a migration</option>
              {cancellableMigrations.map((m) => (
                <option key={m.id} value={m.id}>
                  #{m.id}: {MIGRATION_PATH_LABELS[m.path ?? ""] ?? m.path}, {truncateAddress(m.from_address)} to {truncateAddress(m.to_address)}
                </option>
              ))}
            </select>
          )}
          <p className="text-xs text-zinc-500">Only a governance proposal can cancel a recovery.</p>
        </div>
      )}

      {type === "approve-project" && (
        <div className="space-y-3">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-zinc-300">Project</label>
            {approvableProjects === null ? (
              <p className="text-sm text-zinc-500">Loading proposed projects...</p>
            ) : approvableProjects.length === 0 ? (
              <p className="text-sm text-zinc-500">No proposed projects are waiting for this body&apos;s approval.</p>
            ) : (
              <select
                value={approveTarget?.id ?? ""}
                onChange={(e) => setApproveProjectId(e.target.value)}
                className="sd-select w-full"
              >
                {approvableProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    #{p.id} {p.name} ({councilLabel(p.council)})
                  </option>
                ))}
              </select>
            )}
          </div>
          {approveTarget && (
            <>
              <p className="text-xs text-zinc-400">
                Requested {microToPlainAmount(approveTarget.requested_budget) || "0"} {dream}
                {approveTarget.requested_spark && approveTarget.requested_spark !== "0" &&
                  ` and ${microToPlainAmount(approveTarget.requested_spark)} ${config.displayDenom}`}
                {" "}by <span className="font-mono">{truncateAddress(approveTarget.creator)}</span>
                {approveTarget.expiry_block_height && approveTarget.expiry_block_height !== "0" &&
                  `, expires at block ${approveTarget.expiry_block_height}`}
                .
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-zinc-300">Approved budget ({dream})</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={approveBudget}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v === "" || /^\d*\.?\d*$/.test(v)) setApproveBudget(v);
                    }}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-4 py-2.5 font-mono text-sm text-white placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-zinc-300">
                    Approved {config.displayDenom}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={approveSpark}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v === "" || /^\d*\.?\d*$/.test(v)) setApproveSpark(v);
                    }}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-4 py-2.5 font-mono text-sm text-white placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
              </div>
              {approveProblem && <p className="text-xs text-red-400">{approveProblem}</p>}
              {address && approveTarget.creator === address && members.length > 1 && (
                <p className="text-xs text-amber-400">
                  You created this project, so you are left out of this vote: the other members decide it.
                </p>
              )}
            </>
          )}
          <p className="text-xs leading-relaxed text-zinc-500">
            Executing the proposal activates the project. The approval may be lower than the request, never
            higher. Any {config.displayDenom} approved moves from this body&apos;s treasury into the project
            escrow at once and counts against its spend limit; it is paid to assignees as initiatives complete,
            and the rest comes back when the project ends. The project&apos;s creator is left out of the vote
            (a body with a single member is exempt), and the proposal can carry no other action.
          </p>
        </div>
      )}

      {type === "set-project-admins" && (
        <div className="space-y-3">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-zinc-300">Project</label>
            {recoverableProjects.length === 0 ? (
              <p className="text-sm text-zinc-500">No active project of this body&apos;s council.</p>
            ) : (
              <select
                value={adminsProject?.id ?? ""}
                onChange={(e) => setAdminsProjectId(e.target.value)}
                className="sd-select w-full"
              >
                {recoverableProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    #{p.id} {p.name} ({councilLabel(p.council)})
                  </option>
                ))}
              </select>
            )}
          </div>
          {adminsProject && (
            <p className="text-xs text-zinc-500">
              Creator: <NameOrAddress address={adminsProject.creator} />
              {(adminsProject.admins?.length ?? 0) > 0 && <> · {adminsProject.admins!.length} admin(s) now</>}
              {(adminsProject.invited_admins?.length ?? 0) > 0 && <> · {adminsProject.invited_admins!.length} invited</>}
            </p>
          )}
          <div>
            <label htmlFor="recoverAdmins" className="mb-1.5 block text-sm font-medium text-zinc-300">
              Admins
            </label>
            <textarea
              id="recoverAdmins"
              value={adminsText}
              onChange={(e) => setAdminsText(e.target.value)}
              rows={4}
              placeholder="One member address per line"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 font-mono text-xs text-white placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <p className="text-xs text-zinc-500">
            This is the whole list: a current admin left out is removed, a new address is invited and takes the seat
            only by accepting. It works only for an active project of this body&apos;s council whose creator is no
            longer an active member, and gives this body no power to edit the project.
          </p>
          {adminsProblem && <p className="text-xs text-amber-400">{adminsProblem}</p>}
        </div>
      )}

      {type === "complete-project" && (
        <div className="space-y-2">
          <label className="mb-1.5 block text-sm font-medium text-zinc-300">Project</label>
          {activeProjects.length === 0 ? (
            <p className="text-sm text-zinc-500">No active projects.</p>
          ) : (
            <select
              value={completeProjectId}
              onChange={(e) => setCompleteProjectId(e.target.value)}
              className="sd-select w-full"
            >
              {activeProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  #{p.id} {p.name} ({councilLabel(p.council)})
                </option>
              ))}
            </select>
          )}
          <p className="text-xs text-zinc-500">
            Completion pays stakers their completion bonus and releases every project stake. The chain refuses it
            while any of the project&apos;s initiatives is still open or a challenge on it is active, and only the
            project&apos;s council or its Operations Committee may complete it.
          </p>
        </div>
      )}

      {type === "resolve-curation" && (
        <div className="space-y-3">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-zinc-300">Collection ID</label>
            <input
              type="text"
              inputMode="numeric"
              value={curationCollectionId}
              onChange={(e) => setCurationCollectionId(e.target.value)}
              placeholder="The collection whose review was challenged"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
            />
          </div>
          {challengedReviews !== null &&
            (challengedReviews.length === 0 ? (
              <p className="text-sm text-zinc-500">No open challenges on this collection&apos;s reviews.</p>
            ) : (
              <div>
                <label className="mb-1.5 block text-sm font-medium text-zinc-300">Challenged review</label>
                <select
                  value={curationReviewId}
                  onChange={(e) => setCurationReviewId(e.target.value)}
                  className="sd-select w-full"
                >
                  {challengedReviews.map((r) => (
                    <option key={r.id} value={r.id}>
                      #{r.id} by {truncateAddress(r.curator)}, challenged by {truncateAddress(r.challenger)}
                    </option>
                  ))}
                </select>
                {challengedReviews.find((r) => r.id === curationReviewId)?.comment && (
                  <p className="mt-1 text-xs text-zinc-400">
                    {challengedReviews.find((r) => r.id === curationReviewId)?.comment}
                  </p>
                )}
              </div>
            ))}
          <div className="flex flex-wrap gap-2">
            {[
              [true, "Uphold (overturn the review)"],
              [false, "Reject (the review stands)"],
            ].map(([val, label]) => (
              <button
                key={String(val)}
                type="button"
                onClick={() => setCurationUpheld(val as boolean)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  curationUpheld === val
                    ? "bg-indigo-600/20 text-indigo-300"
                    : "border border-zinc-700 text-zinc-400 hover:bg-zinc-800/50"
                }`}
              >
                {label as string}
              </button>
            ))}
          </div>
          <p className="text-xs text-zinc-500">
            Upholding slashes the curator&apos;s committed bond. Rejecting lets the review stand and burns the
            challenge deposit.
          </p>
          <input
            type="text"
            value={curationReason}
            onChange={(e) => setCurationReason(e.target.value)}
            placeholder="Reason"
            className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
          />
        </div>
      )}

      {isStorageProposalKind(type) && (
        <StorageProposalFields
          kind={type}
          policyAddress={group.policy_address}
          prefix={config.bech32Prefix}
          displayDenom={config.displayDenom}
          onDraft={setStorageDraft}
        />
      )}

      {/* Metadata / description — hide when update-config has no children */}
      {!(type === "update-config" && childGroups.length === 0) && <div>
        <label className="mb-1.5 block text-sm font-medium text-zinc-300">
          {type === "general" ? "Description" : "Proposal note (optional)"}
        </label>
        <textarea
          value={metadata}
          onChange={(e) => setMetadata(e.target.value)}
          placeholder={
            type === "general"
              ? "Describe what this vote is about..."
              : "Reason for this proposal..."
          }
          rows={type === "general" ? 4 : 2}
          className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
        />
        {type === "general" && !metadata.trim() && (
          <p className="mt-1 text-xs text-yellow-500/70">
            A description is recommended for general votes.
          </p>
        )}
      </div>}

      {ballotMode === BallotMode.SECRET && (
        <p className="rounded-lg border border-violet-900/50 bg-violet-950/20 px-4 py-3 text-xs text-violet-200">
          {"This group votes every proposal by secret ballot. Members vote with their anonymous identity, and the tally shows counts, never who voted what."}
        </p>
      )}
      {ballotMode === BallotMode.PROPOSER_CHOICE && (
        <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-zinc-800 bg-zinc-900/30 px-4 py-3">
          <input type="checkbox" className="mt-1" checked={secretBallot} onChange={(e) => setSecretBallot(e.target.checked)} />
          <span>
            <span className="block text-sm font-medium text-zinc-200">Secret ballot</span>
            <span className="block text-xs text-zinc-500">
              {"Members vote with their anonymous identity against a snapshot of the group taken now. Needs equal member weights and at least 5 members with an anonymous identity."}
            </span>
          </span>
        </label>
      )}

      {anonymousOnly ? (
        <p className="text-xs text-zinc-500">
          {"You're not on this council, so this proposal is submitted anonymously. It shows as Anonymous, and you can submit one anonymous proposal per epoch (a few minutes)."}
        </p>
      ) : (
        <AnonymousToggle
          typeUrl={CommonsMsgTypeUrls.SubmitAnonymousProposal}
          checked={anonymousChoice}
          onChange={setAnonymous}
          shield={shield}
          label="Submit anonymously"
          note="One anonymous proposal per epoch (a few minutes)."
        />
      )}

      {error && (
        <div className="rounded-lg border border-red-800 bg-red-900/20 px-4 py-3 text-sm text-red-400">
          {error}
        </div>
      )}

      <ContentLicenseNotice what="Your proposal" />
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={
            submitting ||
            (type === "update-config" && childGroups.length === 0) ||
            (type === "delete-category" && existingCategories.length === 0) ||
            (type === "unhide-post" && !unhidePostId.trim()) ||
            (type === "force-migration" && forceChecks.blocked) ||
            (type === "cancel-migration" && !cancelMigrationId) ||
            (type === "complete-project" && !completeProjectId) ||
            (type === "approve-project" && !!approveProblem) ||
            (type === "set-project-admins" && !!adminsProblem) ||
            (type === "resolve-curation" && !curationReviewId) ||
            (type === "sponsor-initiative" && (!sponsorInitiativeId.trim() || !sponsorAmount.trim() || sponsorTarget === null))
          }
          className="sd-btn sd-btn-primary"
        >
          {anonPhase ? SHIELD_PHASE_LABELS[anonPhase] : submitting ? "Submitting..." : anonymous ? "Submit anonymously" : "Submit proposal"}
        </button>
        <button
          type="button"
          onClick={onClose}
          className="sd-btn sd-btn-secondary"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

function defaultMetadata(
  type: ProposalType,
  ctx: {
    inviteAddress: string;
    removeAddress: string;
    spendRecipient: string;
    spendAmount: string;
    displayDenom: string;
    recurRecipient?: string;
    recurAmount?: string;
    recurPeriodDays?: string;
    cancelId?: string;
    categoryTitle?: string;
    deletedCategoryTitle?: string;
    deletedCategoryId?: string;
    unhidePostId?: string;
    forceRows?: ForceRow[];
    cancelMigrationId?: string;
    completeProjectName?: string;
    completeProjectId?: string;
    adminsProjectId?: string;
    adminsProjectName?: string;
    adminsCount?: number;
    approveProjectId?: string;
    approveProjectName?: string;
    approveBudget?: string;
    approveSpark?: string;
    dreamDenom?: string;
    curationReviewId?: string;
    curationUpheld?: boolean;
    storageSummary?: string;
    sponsorInitiativeId?: string;
    sponsorInitiativeTitle?: string;
    sponsorAmount?: string;
  }
): string {
  switch (type) {
    case "general":
      return "General signaling vote";
    case "invite":
      return `Invite ${truncateAddress(ctx.inviteAddress.trim())} as member`;
    case "remove":
      return `Remove ${truncateAddress(ctx.removeAddress)} from council`;
    case "treasury-spend":
      return `Spend ${ctx.spendAmount} ${ctx.displayDenom} to ${truncateAddress(ctx.spendRecipient.trim())}`;
    case "recurring-spend":
      return `Pay ${ctx.recurAmount} ${ctx.displayDenom} every ${ctx.recurPeriodDays} days to ${truncateAddress((ctx.recurRecipient || "").trim())}`;
    case "cancel-recurring":
      return `Cancel recurring payment #${ctx.cancelId || "?"}`;
    case "update-config":
      return "Update council configuration";
    case "create-category":
      return `Create Swarm category "${ctx.categoryTitle || ""}"`;
    case "delete-category":
      return `Delete Swarm category "${ctx.deletedCategoryTitle || ""}" (#${ctx.deletedCategoryId || "?"})`;
    case "unhide-post":
      return `Council override: unhide Swarm post #${ctx.unhidePostId || "?"}`;
    case "force-migration":
      return forceBatchSummary(ctx.forceRows ?? [], truncateAddress);
    case "cancel-migration":
      return `Cancel membership move #${ctx.cancelMigrationId || "?"}`;
    case "complete-project":
      return `Complete project #${ctx.completeProjectId || "?"} ${ctx.completeProjectName || ""}`.trim();
    case "set-project-admins":
      return `Name ${ctx.adminsCount ?? 0} admin(s) for project #${ctx.adminsProjectId || "?"} ${ctx.adminsProjectName || ""}`.trim();
    case "approve-project": {
      const spark = ctx.approveSpark && ctx.approveSpark !== "0" ? ` and ${ctx.approveSpark} ${ctx.displayDenom}` : "";
      return `Approve project #${ctx.approveProjectId || "?"}${ctx.approveProjectName ? ` "${ctx.approveProjectName}"` : ""} with ${ctx.approveBudget || "0"} ${ctx.dreamDenom || "DREAM"}${spark}`;
    }
    case "sponsor-initiative":
      return `Sponsor initiative #${ctx.sponsorInitiativeId || "?"}${ctx.sponsorInitiativeTitle ? ` "${ctx.sponsorInitiativeTitle}"` : ""} with ${ctx.sponsorAmount || "?"} ${ctx.displayDenom}`;
    case "resolve-curation":
      return `${ctx.curationUpheld ? "Uphold" : "Reject"} the challenge on curation review #${ctx.curationReviewId || "?"}`;
    default:
      // The x/storage kinds: StorageProposalFields writes the summary.
      return ctx.storageSummary || "";
  }
}
