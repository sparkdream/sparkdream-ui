"use client";

import { useEffect, useState } from "react";
import { initiativesByProject } from "@/lib/api";
import { InitiativeStatus } from "@/types/rep";
import { useWallet } from "@/contexts/WalletContext";
import { useMyAliases } from "@/hooks/useMyAliases";
import { useTxAction } from "@/hooks/useTxAction";
import { useIsActiveMember } from "@/hooks/useIsActiveMember";
import ActionBanner from "@/components/ActionBanner";
import NameOrAddress from "@/components/NameOrAddress";
import TagPicker from "@/components/contribute/TagPicker";
import { AddressInput, useResolvedAddress } from "@/components/permissions/fields";
import { buildCreateTagMsgs } from "@/lib/tags";
import { RepMsgTypeUrls } from "@/lib/tx";
import { findProjectCouncil } from "@/lib/projectCouncil";
import type { ProjectCouncil } from "@/lib/projectCouncil";
import type { RepProject } from "@/types/rep";
import {
  MAX_PROJECT_ADMINS,
  MAX_PROJECT_COUNCIL_CHANGES,
  ProjectStatus,
  projectCategoryLabel,
} from "@/types/rep";

// Compiled limits on a project's text (x/rep/types/project_fields.go). The
// chain checks them again on MsgUpdateProject, as it does at proposal time.
export const MAX_PROJECT_NAME_LEN = 128;
export const MAX_PROJECT_DESCRIPTION_LEN = 4000;
export const MAX_PROJECT_TAGS = 10;
export const MAX_PROJECT_LIST_ENTRIES = 20;
export const MAX_PROJECT_LIST_ENTRY_LEN = 280;

/** One deliverable or milestone per line; blank lines are dropped. */
export function parseProjectLines(text: string): string[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

/** Why the chain would refuse a deliverables or milestones list, or null. */
export function projectLinesProblem(label: string, lines: string[]): string | null {
  if (lines.length > MAX_PROJECT_LIST_ENTRIES) {
    return `${label}: at most ${MAX_PROJECT_LIST_ENTRIES} entries.`;
  }
  if (lines.some((l) => l.length > MAX_PROJECT_LIST_ENTRY_LEN)) {
    return `${label}: each entry is at most ${MAX_PROJECT_LIST_ENTRY_LEN} characters.`;
  }
  return null;
}

const INPUT =
  "w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none";

type Editor = "admins" | "amend" | "text";

interface Props {
  project: RepProject;
  /** x/rep params.project_categories. */
  categories: string[];
  /** Councils whose group exists on this chain. */
  councils: readonly ProjectCouncil[];
  availableTags: string[];
  loadingTags: boolean;
  canCreateTags: boolean;
  refreshTags: () => void;
  onChanged: () => void;
}

/**
 * Who runs a project and what it promised (chain v1.1.3): admins and invited
 * admins, deliverables and milestones, and the actions each role has.
 *
 * The creator names admins (MsgSetProjectAdmins), amends the council or
 * category of a proposal (MsgAmendProject) and, with the admins, edits the
 * text (MsgUpdateProject). A named member is only invited: they accept
 * (MsgAcceptProjectAdmin) or decline, and an admin may resign
 * (MsgResignProjectAdmin removes the signer from either list).
 */
export default function ProjectManagePanel({
  project,
  categories,
  councils,
  availableTags,
  loadingTags,
  canCreateTags,
  refreshTags,
  onChanged,
}: Props) {
  const { address, signAndBroadcast } = useWallet();
  const { isMine } = useMyAliases();
  const tx = useTxAction();
  const [notice, setNotice] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);

  const admins = project.admins || [];
  const invited = project.invited_admins || [];
  const deliverables = project.deliverables || [];
  const milestones = project.milestones || [];

  const isCreator = !!address && isMine(project.creator);
  const isAdmin = !!address && admins.some((a) => isMine(a));
  const isInvited = !!address && invited.some((a) => isMine(a));
  // Only an active member runs a project: a zeroed or inactive creator or
  // admin stays on the record with none of the power. Stepping down is still
  // allowed. Unknown (null) keeps the controls and lets the chain decide.
  const inactive = useIsActiveMember(address) === false;
  const runs = !inactive;
  const proposed = project.status === ProjectStatus.PROPOSED;
  // Read only for those the rule can stop: an invitee, an admin, or the
  // creator editing the list.
  const needsWork = isInvited || isAdmin || (isCreator && editor === "admins");
  const [work, setWork] = useState<{ projectId: string; holders: string[] } | null>(null);
  useEffect(() => {
    if (!needsWork) return;
    let live = true;
    loadWorkHolders(project.id)
      .then((holders) => { if (live) setWork({ projectId: project.id, holders }); })
      .catch(() => { /* unknown: let the chain decide */ });
    return () => { live = false; };
  }, [needsWork, project.id]);
  const workHolders = work?.projectId === project.id ? work.holders : [];
  const iHoldWork = workHolders.some((a) => isMine(a));
  // MsgSetProjectAdmins and MsgUpdateProject need PROPOSED or ACTIVE.
  const manageable = proposed || project.status === ProjectStatus.ACTIVE;
  const textEdited = !!project.text_updated_at && project.text_updated_at !== "0";

  const send = async (key: string, typeUrl: string, done: string) => {
    if (!address) return;
    setNotice(null);
    const ok = await tx.run(key, async () => {
      await signAndBroadcast([
        // project_id is uint64: BigInt, so a zero is omitted the way the
        // chain's amino JSON omits it.
        { typeUrl, value: { creator: address, projectId: BigInt(project.id) } },
      ]);
    });
    if (ok) {
      setNotice(done);
      onChanged();
    }
  };

  const openEditor = (e: Editor) => {
    tx.clearError();
    setNotice(null);
    setEditor(e);
  };

  const hasPeople = admins.length > 0 || invited.length > 0;
  const hasActions = isInvited || isAdmin || ((isCreator || isAdmin) && manageable);
  if (!hasPeople && !hasActions && deliverables.length === 0 && milestones.length === 0 && !textEdited) {
    // Nothing to add to the card except who created the project.
    return (
      <div className="mt-3 text-xs text-zinc-500">
        Created by <NameOrAddress address={project.creator} className="text-zinc-300" />
      </div>
    );
  }

  return (
    <div className="mt-3 space-y-3">
      {(deliverables.length > 0 || milestones.length > 0) && (
        <div className="grid gap-3 sm:grid-cols-2">
          {deliverables.length > 0 && (
            <div>
              <div className="text-xs text-zinc-500">Deliverables</div>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-zinc-300">
                {deliverables.map((d, i) => (
                  <li key={i} className="break-words">{d}</li>
                ))}
              </ul>
            </div>
          )}
          {milestones.length > 0 && (
            <div>
              <div className="text-xs text-zinc-500">Milestones</div>
              <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-zinc-300">
                {milestones.map((m, i) => (
                  <li key={i} className="break-words">{m}</li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}

      {/* text_updated_at is a block height: the text on screen is not the one
          first proposed, which a reviewing council or a staker should know. */}
      {textEdited && (
        <p className="text-xs text-amber-400/90">
          The name, description, tags, deliverables or milestones were edited after this project
          was proposed (last at block {project.text_updated_at}).
        </p>
      )}

      <dl className="flex flex-wrap gap-x-8 gap-y-2">
        <div className="min-w-0">
          <dt className="text-xs text-zinc-500">Creator</dt>
          <dd className="text-zinc-300">
            <NameOrAddress address={project.creator} />
          </dd>
        </div>
        {admins.length > 0 && (
          <div className="min-w-0">
            <dt className="text-xs text-zinc-500">Admins</dt>
            <dd className="flex flex-wrap gap-x-3 gap-y-0.5 text-zinc-300">
              {admins.map((a) => (
                <NameOrAddress key={a} address={a} />
              ))}
            </dd>
          </div>
        )}
        {invited.length > 0 && (
          <div className="min-w-0">
            <dt className="text-xs text-zinc-500">Invited admins (not yet accepted)</dt>
            <dd className="flex flex-wrap gap-x-3 gap-y-0.5 text-zinc-400">
              {invited.map((a) => (
                <NameOrAddress key={a} address={a} />
              ))}
            </dd>
          </div>
        )}
      </dl>

      {/* Nobody is made an admin without agreeing, because the role makes
          them an insider on the project's work. */}
      {isInvited && (
        <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/[0.07] p-3">
          <p className="text-xs leading-relaxed text-zinc-300">
            You are invited to help run this project as an admin. Admins can create, offer, close
            and fund its initiatives and edit its text. As an insider you could no longer review,
            approve or judge this project&apos;s work, fund its bounties or sponsor it, and taking
            one of its initiatives yourself would need the self-assign bond. You cannot accept
            while you are the assignee of one of its open initiatives.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => send("accept", RepMsgTypeUrls.AcceptProjectAdmin, "You are now an admin of this project.")}
              disabled={tx.busy || iHoldWork}
              title={iHoldWork ? "You are assigned to open work of this project. Finish or release it first." : undefined}
              className="sd-btn sd-btn-primary"
            >
              {tx.pending === "accept" ? "Accepting..." : "Accept"}
            </button>
            <button
              type="button"
              onClick={() => send("resign", RepMsgTypeUrls.ResignProjectAdmin, "Invitation declined.")}
              disabled={tx.busy}
              className="sd-btn sd-btn-secondary"
            >
              {tx.pending === "resign" ? "Declining..." : "Decline"}
            </button>
          </div>
        </div>
      )}

      {(isAdmin || ((isCreator || isAdmin) && manageable)) && (
        <div className="flex flex-wrap items-center gap-2">
          {inactive && (isCreator || isAdmin) && manageable && (
            <p className="w-full text-xs text-zinc-500">
              Your membership is not active, so you can&apos;t manage this project right now.
              {isCreator && project.status === ProjectStatus.ACTIVE
                ? " Its council can name admins to run it in the meantime."
                : ""}
            </p>
          )}
          {runs && (isCreator || isAdmin) && manageable && editor !== "text" && (
            <button type="button" onClick={() => openEditor("text")} className="sd-btn sd-btn-secondary">
              Edit text
            </button>
          )}
          {runs && isCreator && manageable && editor !== "admins" && (
            <button type="button" onClick={() => openEditor("admins")} className="sd-btn sd-btn-secondary">
              Manage admins
            </button>
          )}
          {runs && isCreator && proposed && editor !== "amend" && (
            <button type="button" onClick={() => openEditor("amend")} className="sd-btn sd-btn-secondary">
              Amend council or category
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={() => send("resign", RepMsgTypeUrls.ResignProjectAdmin, "You resigned as an admin of this project.")}
              disabled={tx.busy || iHoldWork}
              title={
                iHoldWork
                  ? "You are assigned to open work of this project. Finish or release it before you resign."
                  : "Refused while you are the assignee of one of this project's open initiatives"
              }
              className="rounded-lg border border-amber-700 px-3 py-1.5 text-xs font-medium text-amber-400 transition-colors hover:bg-amber-900/20 disabled:opacity-50"
            >
              {tx.pending === "resign" ? "Resigning..." : "Resign as admin"}
            </button>
          )}
        </div>
      )}

      <ActionBanner message={tx.error} onDismiss={tx.clearError} />
      <ActionBanner message={notice} tone="success" onDismiss={() => setNotice(null)} />

      {editor === "admins" && isCreator && (
        <AdminsEditor
          project={project}
          workHolders={workHolders}
          busy={tx.busy}
          onCancel={() => setEditor(null)}
          onSave={async (list) => {
            if (!address) return;
            setNotice(null);
            const ok = await tx.run("admins", async () => {
              await signAndBroadcast([
                {
                  typeUrl: RepMsgTypeUrls.SetProjectAdmins,
                  value: { creator: address, projectId: BigInt(project.id), admins: list },
                },
              ]);
            });
            if (ok) {
              setEditor(null);
              setNotice("Admin list saved. New names are invited and become admins once they accept.");
              onChanged();
            }
          }}
        />
      )}

      {editor === "amend" && isCreator && proposed && (
        <AmendEditor
          project={project}
          categories={categories}
          councils={councils}
          busy={tx.busy}
          onCancel={() => setEditor(null)}
          onSave={async (council, categoryName) => {
            if (!address) return;
            setNotice(null);
            const ok = await tx.run("amend", async () => {
              await signAndBroadcast([
                {
                  typeUrl: RepMsgTypeUrls.AmendProject,
                  // An empty field keeps the stored value.
                  value: { creator: address, projectId: BigInt(project.id), council, categoryName },
                },
              ]);
            });
            if (ok) {
              setEditor(null);
              setNotice("Proposal amended.");
              onChanged();
            }
          }}
        />
      )}

      {editor === "text" && (isCreator || isAdmin) && manageable && (
        <TextEditor
          project={project}
          availableTags={availableTags}
          loadingTags={loadingTags}
          canCreateTags={canCreateTags}
          busy={tx.busy}
          onProblem={(msg) => tx.setError(msg)}
          onCancel={() => setEditor(null)}
          onSave={async (text) => {
            if (!address) return;
            setNotice(null);
            const tagMsgs = buildCreateTagMsgs(address, text.tags, availableTags);
            const ok = await tx.run("text", async () => {
              await signAndBroadcast([
                ...tagMsgs,
                {
                  typeUrl: RepMsgTypeUrls.UpdateProject,
                  // The message carries the whole new text: a field left
                  // empty is stored empty.
                  value: { creator: address, projectId: BigInt(project.id), ...text },
                },
              ]);
            });
            if (ok) {
              if (tagMsgs.length > 0) refreshTags();
              setEditor(null);
              setNotice("Project text updated.");
              onChanged();
            }
          }}
        />
      )}
    </div>
  );
}

// Statuses in which an initiative is open work for its assignee (x/rep
// memberHoldsProjectWork).
const OPEN_WORK = new Set<string>([
  InitiativeStatus.ASSIGNED,
  InitiativeStatus.SUBMITTED,
  InitiativeStatus.IN_REVIEW,
  InitiativeStatus.CHALLENGED,
]);

// Assignees of the project's open initiatives. Such a member can neither take
// nor leave an admin seat until the work is finished or released
// (ErrAdminHoldsProjectWork): work taken as an insider is judged as one's.
// Best effort over at most 1000 initiatives; on failure nothing is blocked
// and the chain decides.
async function loadWorkHolders(projectId: string): Promise<string[]> {
  const holders = new Set<string>();
  let key: string | undefined;
  for (let page = 0; page < 5; page++) {
    const res = await initiativesByProject(projectId, { limit: "200", ...(key ? { key } : {}) });
    for (const ini of res.initiatives || []) {
      if (ini.assignee && OPEN_WORK.has(ini.status)) holders.add(ini.assignee);
    }
    key = res.pagination?.next_key || undefined;
    if (!key) break;
  }
  return [...holders];
}

// The whole wanted list is sent: an address already an admin stays one, a new
// address is invited, an address left out is removed. At most
// MAX_PROJECT_ADMINS, admins and invitations together, none the creator.
function AdminsEditor({
  project,
  workHolders,
  busy,
  onSave,
  onCancel,
}: {
  project: RepProject;
  /** Assignees of the project's open initiatives: a seated admin among them
   * cannot be removed. */
  workHolders: string[];
  busy: boolean;
  onSave: (admins: string[]) => void;
  onCancel: () => void;
}) {
  const { isMine } = useMyAliases();
  const seated = project.admins || [];
  const invited = project.invited_admins || [];
  const stored = [...seated, ...invited];
  const [draft, setDraft] = useState<string[]>(stored);
  const [input, setInput] = useState("");
  const resolved = useResolvedAddress(input);

  const full = draft.length >= MAX_PROJECT_ADMINS;
  const candidate = resolved.address;
  const candidateProblem = !candidate
    ? null
    : draft.includes(candidate)
    ? "Already on the list"
    : candidate === project.creator || isMine(candidate)
    ? "The creator cannot be an admin"
    : null;
  const changed = draft.length !== stored.length || draft.some((a, i) => a !== stored[i]);

  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Admins</h4>
      <p className="mt-1 text-xs leading-relaxed text-zinc-500">
        Up to {MAX_PROJECT_ADMINS}{" "}
        active members, counting invitations. A new name is invited
        and has no power until they accept. An admin who is the assignee of one of this
        project&apos;s open initiatives cannot be removed until that work is finished or released.
      </p>
      {draft.length === 0 ? (
        <p className="mt-2 text-xs text-zinc-500">No admins. Saving an empty list removes every admin and invitation.</p>
      ) : (
        <ul className="mt-2 space-y-1">
          {draft.map((a) => (
            <li key={a} className="flex items-center justify-between gap-3 rounded border border-zinc-800 px-2 py-1.5 text-xs">
              <span className="flex min-w-0 items-center gap-2 text-zinc-300">
                <NameOrAddress address={a} />
                <span className="shrink-0 text-zinc-500">
                  {seated.includes(a) ? "Admin" : invited.includes(a) ? "Invited" : "Will be invited"}
                </span>
              </span>
              {seated.includes(a) && workHolders.includes(a) ? (
                <span className="shrink-0 text-zinc-500" title="Assigned to open work of this project. The seat ends once it is finished or released.">
                  Has open work
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setDraft((prev) => prev.filter((x) => x !== a))}
                  className="shrink-0 text-zinc-500 transition-colors hover:text-red-400"
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3">
        <label htmlFor={`admin-add-${project.id}`} className="mb-1.5 block text-xs text-zinc-400">
          Add a member ({draft.length} of {MAX_PROJECT_ADMINS})
        </label>
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <AddressInput id={`admin-add-${project.id}`} value={input} onChange={setInput} resolved={resolved} />
            {candidateProblem && <p className="mt-1 text-xs text-red-400">{candidateProblem}</p>}
            {full && <p className="mt-1 text-xs text-zinc-500">The list is full. Remove someone to add another.</p>}
          </div>
          <button
            type="button"
            onClick={() => {
              if (!candidate) return;
              setDraft((prev) => [...prev, candidate]);
              setInput("");
            }}
            disabled={!candidate || !!candidateProblem || full}
            className="sd-btn sd-btn-secondary"
          >
            Add
          </button>
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={() => onSave(draft)} disabled={busy || !changed} className="sd-btn sd-btn-primary">
          {busy ? "Saving..." : "Save admin list"}
        </button>
        <button type="button" onClick={onCancel} className="sd-btn sd-btn-secondary">
          Cancel
        </button>
      </div>
    </div>
  );
}

// MsgAmendProject: PROPOSED only. An empty field keeps the stored value, an
// amendment that changes nothing is refused, and the council may be changed
// MAX_PROJECT_COUNCIL_CHANGES times in all.
function AmendEditor({
  project,
  categories,
  councils,
  busy,
  onSave,
  onCancel,
}: {
  project: RepProject;
  categories: string[];
  councils: readonly ProjectCouncil[];
  busy: boolean;
  onSave: (council: string, categoryName: string) => void;
  onCancel: () => void;
}) {
  const storedCouncil = findProjectCouncil(project.council)?.key ?? "";
  const storedCategory = project.category_name || "";
  const [council, setCouncil] = useState(storedCouncil);
  const [category, setCategory] = useState(storedCategory);

  const changesLeft = Math.max(MAX_PROJECT_COUNCIL_CHANGES - Number(project.council_changes || 0), 0);
  const councilChanged = council !== "" && council !== storedCouncil;
  const categoryChanged = category !== "" && category !== storedCategory;
  // A category removed from the param stays on the projects that carry it.
  const categoryOptions = storedCategory && !categories.includes(storedCategory)
    ? [storedCategory, ...categories]
    : categories;

  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Amend proposal</h4>
      <p className="mt-1 text-xs leading-relaxed text-zinc-500">
        Corrects the council or category without withdrawing the proposal and paying the fee
        again. Changing the council closes the current committee&apos;s review and opens one with
        the new council&apos;s Operations Committee. The proposal keeps its expiry.
      </p>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1.5 block text-xs text-zinc-400">Council</label>
          <select
            value={council}
            onChange={(e) => setCouncil(e.target.value)}
            disabled={changesLeft === 0}
            className="sd-select w-full"
          >
            {!storedCouncil && <option value="">{project.council || "Pick a council..."}</option>}
            {councils.map((c) => (
              <option key={c.key} value={c.key}>
                {c.group} (reviewed by the {c.committee})
              </option>
            ))}
          </select>
          <p className={`mt-1 text-xs ${changesLeft === 0 ? "text-amber-400" : "text-zinc-500"}`}>
            {changesLeft === 0
              ? `This proposal has used all ${MAX_PROJECT_COUNCIL_CHANGES} of its council changes.`
              : `${changesLeft} of ${MAX_PROJECT_COUNCIL_CHANGES} council changes left.`}
          </p>
        </div>
        <div>
          <label className="mb-1.5 block text-xs text-zinc-400">Category</label>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="sd-select w-full">
            {categoryOptions.map((name) => (
              <option key={name} value={name}>{projectCategoryLabel(name)}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={() => onSave(councilChanged ? council : "", categoryChanged ? category : "")}
          disabled={busy || (!councilChanged && !categoryChanged)}
          className="sd-btn sd-btn-primary"
        >
          {busy ? "Amending..." : "Amend proposal"}
        </button>
        <button type="button" onClick={onCancel} className="sd-btn sd-btn-secondary">
          Cancel
        </button>
      </div>
    </div>
  );
}

interface ProjectText {
  name: string;
  description: string;
  tags: string[];
  deliverables: string[];
  milestones: string[];
}

// MsgUpdateProject replaces the text: every field is written as sent, so the
// form starts from the stored values. It cannot change the council, the
// category or the amounts.
function TextEditor({
  project,
  availableTags,
  loadingTags,
  canCreateTags,
  busy,
  onSave,
  onProblem,
  onCancel,
}: {
  project: RepProject;
  availableTags: string[];
  loadingTags: boolean;
  canCreateTags: boolean;
  busy: boolean;
  onSave: (text: ProjectText) => void;
  onProblem: (message: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(project.name || "");
  const [description, setDescription] = useState(project.description || "");
  const [tags, setTags] = useState<string[]>(project.tags || []);
  const [deliverables, setDeliverables] = useState((project.deliverables || []).join("\n"));
  const [milestones, setMilestones] = useState((project.milestones || []).join("\n"));

  const submit = () => {
    const d = parseProjectLines(deliverables);
    const m = parseProjectLines(milestones);
    const problem =
      (tags.length > MAX_PROJECT_TAGS ? `At most ${MAX_PROJECT_TAGS} tags.` : null) ||
      projectLinesProblem("Deliverables", d) ||
      projectLinesProblem("Milestones", m);
    if (problem) {
      onProblem(problem);
      return;
    }
    onSave({ name: name.trim(), description: description.trim(), tags, deliverables: d, milestones: m });
  };

  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Edit text</h4>
      <p className="mt-1 text-xs leading-relaxed text-zinc-500">
        Replaces the project&apos;s text. Whatever you leave empty is stored empty. The project
        is marked as edited after proposal, and the earlier text stays in the chain&apos;s
        history.
      </p>
      <div className="mt-2 space-y-3">
        <input
          type="text"
          placeholder="Project name"
          value={name}
          maxLength={MAX_PROJECT_NAME_LEN}
          onChange={(e) => setName(e.target.value)}
          className={INPUT}
        />
        <textarea
          placeholder="Description"
          value={description}
          maxLength={MAX_PROJECT_DESCRIPTION_LEN}
          onChange={(e) => setDescription(e.target.value)}
          rows={4}
          className={INPUT}
        />
        <TagPicker
          options={availableTags}
          value={tags}
          onChange={setTags}
          placeholder={canCreateTags ? "Select or create tags..." : "Select tags..."}
          loading={loadingTags}
          allowCreate={canCreateTags}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs text-zinc-400">Deliverables, one per line</label>
            <textarea value={deliverables} onChange={(e) => setDeliverables(e.target.value)} rows={4} className={INPUT} />
          </div>
          <div>
            <label className="mb-1.5 block text-xs text-zinc-400">Milestones, one per line</label>
            <textarea value={milestones} onChange={(e) => setMilestones(e.target.value)} rows={4} className={INPUT} />
          </div>
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={submit} disabled={busy || !name.trim()} className="sd-btn sd-btn-primary">
          {busy ? "Saving..." : "Save text"}
        </button>
        <button type="button" onClick={onCancel} className="sd-btn sd-btn-secondary">
          Cancel
        </button>
      </div>
    </div>
  );
}
