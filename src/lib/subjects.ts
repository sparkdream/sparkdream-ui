// Discussion subjects (chain docs/x-forum-spec.md §19): the content
// references a forum thread says it is about. A reference is spelled
// `module/kind/id` in lower case with canonical decimal ids, the chain-wide
// spelling shared with x/season nominations, so one piece of content has
// exactly one reference. Kept free of React so it can be tested alone.

export interface SubjectKind {
  /** `module/kind`, the reference without its id. */
  prefix: string;
  /** Shown in the picker and on chips. */
  label: string;
  /** How many numeric ids follow the prefix (a token is class/token). */
  ids: 1 | 2;
  /** Placeholders for the id inputs. */
  idLabels: string[];
}

// The kinds the chain has a subject source for (x/forum/types/subjects.go).
// Members, challenges, forum threads and private content are deliberately
// not subjects.
export const SUBJECT_KINDS: SubjectKind[] = [
  { prefix: "rep/project", label: "Project", ids: 1, idLabels: ["Project id"] },
  { prefix: "rep/initiative", label: "Initiative", ids: 1, idLabels: ["Initiative id"] },
  { prefix: "blog/post", label: "Dream", ids: 1, idLabels: ["Dream id"] },
  { prefix: "collect/collection", label: "Collection", ids: 1, idLabels: ["Collection id"] },
  { prefix: "artifact/class", label: "Artifact class", ids: 1, idLabels: ["Class id"] },
  { prefix: "artifact/token", label: "Artifact token", ids: 2, idLabels: ["Class id", "Token id"] },
  { prefix: "commons/proposal", label: "Council proposal", ids: 1, idLabels: ["Proposal id"] },
  { prefix: "commons/poll", label: "Council poll", ids: 1, idLabels: ["Poll id"] },
  { prefix: "gov/proposal", label: "Chain proposal", ids: 1, idLabels: ["Proposal id"] },
  { prefix: "reveal/contribution", label: "Reveal contribution", ids: 1, idLabels: ["Contribution id"] },
];

export interface ParsedSubject {
  kind: SubjectKind;
  ids: string[];
}

// Canonical decimal: no sign, no leading zeros ("0" itself is a spelling the
// chain accepts, e.g. commons/proposal/0).
const CANONICAL_ID = /^(0|[1-9]\d*)$/;

/** Parses a reference, or returns null when it is not a known kind or is not
 * in canonical spelling. */
export function parseSubject(ref: string): ParsedSubject | null {
  const parts = ref.split("/");
  if (parts.length < 3) return null;
  const prefix = `${parts[0]}/${parts[1]}`;
  const kind = SUBJECT_KINDS.find((k) => k.prefix === prefix);
  if (!kind) return null;
  const ids = parts.slice(2);
  if (ids.length !== kind.ids || !ids.every((id) => CANONICAL_ID.test(id))) return null;
  return { kind, ids };
}

/** Builds the reference for a kind from typed ids; null while any id is
 * missing or not a number. Leading zeros are dropped to keep it canonical. */
export function buildSubject(prefix: string, ids: string[]): string | null {
  const kind = SUBJECT_KINDS.find((k) => k.prefix === prefix);
  if (!kind || ids.length < kind.ids) return null;
  const clean: string[] = [];
  for (const raw of ids.slice(0, kind.ids)) {
    const t = raw.trim();
    if (!/^\d+$/.test(t)) return null;
    clean.push(t.replace(/^0+(?=\d)/, ""));
  }
  return `${prefix}/${clean.join("/")}`;
}

/** "Project #5", "Artifact token #3/7"; the raw reference when unknown. */
export function subjectLabel(ref: string): string {
  const parsed = parseSubject(ref);
  if (!parsed) return ref;
  return `${parsed.kind.label} #${parsed.ids.join("/")}`;
}

/** Where the subject lives in this app; null when the reference is not
 * understood. */
export function subjectHref(ref: string): string | null {
  const parsed = parseSubject(ref);
  if (!parsed) return null;
  const [a, b] = parsed.ids;
  switch (parsed.kind.prefix) {
    case "rep/project":
      return `/contribute?view=projects&project=${a}`;
    case "rep/initiative":
      return `/contribute?view=initiatives&initiative=${a}`;
    case "blog/post":
      return `/imaginarium/${a}`;
    case "collect/collection":
      return `/wonders?collection=${a}`;
    case "artifact/class":
      return `/artifacts?class=${a}`;
    case "artifact/token":
      return `/artifacts?token=${a}/${b}`;
    case "commons/proposal":
      return `/governance?view=community-proposals&proposal=${a}`;
    case "commons/poll":
      return `/governance?view=community-polls&poll=${a}`;
    case "gov/proposal":
      return `/governance?view=chain-proposals&proposal=${a}`;
    case "reveal/contribution":
      return `/reveal?contribution=${a}`;
    default:
      return null;
  }
}

/** Link that opens the new-spark form with this subject already attached. */
export function startDiscussionHref(ref: string): string {
  return `/swarm?new=1&subject=${encodeURIComponent(ref)}`;
}

/** Whether two subject lists name the same set (the chain refuses a
 * MsgSetThreadSubjects that changes nothing). */
export function sameSubjects(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((s) => set.has(s));
}
