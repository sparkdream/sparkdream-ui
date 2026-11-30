// The permanent copy of one file, as the pages that show an image need it:
// the request for the file's hash, the stage the copy is at in plain words,
// and how far the upload has got on Arweave before the chain says anything.
//
// The chain knows four states: waiting, claimed, completed, settled. Between
// "claimed" and "completed" the operator's worker uploads the file and waits
// for confirmations, which takes most of the time and leaves no trace on the
// chain. The worker tags its upload with the file's hash
// (cmd/storageworker), so the upload is looked up on Arweave by that tag,
// from the wallets the operator published.

import { getServiceOperator } from "@/lib/api";
import { parseArchiverMetadata } from "@/lib/chainArchiver";
import { getStorageRequestByHash, listStorageBackends } from "@/lib/storageApi";
import { DEFAULT_ARWEAVE_GATEWAY, locatorTarget } from "@/lib/storageRules";
import { RequestStatus, requestId, type StorageBackend, type StorageRequest } from "@/types/storage";

export interface CopyRequest {
  request: StorageRequest;
  backend: StorageBackend;
  /** The hash is flagged as removed content. */
  withheld: boolean;
}

/** The request for the file with this hash on any backend, or null. */
export async function findCopyRequest(sha256: string): Promise<CopyRequest | null> {
  if (!/^[0-9a-f]{64}$/.test(sha256)) return null;
  for (const backend of await listStorageBackends()) {
    const res = await getStorageRequestByHash(backend.name, sha256);
    if (res?.request) return { request: res.request, backend, withheld: !!res.withheld };
  }
  return null;
}

/** Whether the copy exists: the operator named it and nobody has undone that. */
export function copyMade(r: StorageRequest | null | undefined): boolean {
  return !!r && !!r.locator && (r.status === RequestStatus.COMPLETED || r.status === RequestStatus.SETTLED);
}

/** Whether the request is over without a copy. */
export function copyFailed(r: StorageRequest | null | undefined): boolean {
  return (
    !!r &&
    (r.status === RequestStatus.REJECTED || r.status === RequestStatus.EXPIRED || r.status === RequestStatus.CANCELLED)
  );
}

/** The ar:// address of a made copy, or null. */
export function copyArweaveUri(c: CopyRequest | null | undefined): string | null {
  if (!c || !copyMade(c.request) || c.backend.locator_format !== "LOCATOR_FORMAT_ARWEAVE_TX") return null;
  return /^[A-Za-z0-9_-]{43}$/.test(c.request.locator || "") ? `ar://${c.request.locator}` : null;
}

/** Where a made copy's bytes are fetched from, or null. */
export function copyFetchTarget(c: CopyRequest | null | undefined, gateway: string = DEFAULT_ARWEAVE_GATEWAY): string | null {
  return c && copyMade(c.request) ? locatorTarget(c.backend.locator_format, c.request.locator, gateway) : null;
}

// ---- Stages -----------------------------------------------------------------------

export type CopyStageKey = "checking" | "waiting" | "uploading" | "confirming" | "copied" | "failed";

/** The steps a copy goes through, in order, as a member reads them. */
export const COPY_STEPS: { key: Exclude<CopyStageKey, "failed">; label: string; usual: string }[] = [
  { key: "checking", label: "Being checked by content scanners", usual: "a minute or two" },
  { key: "waiting", label: "Waiting for an operator", usual: "a few minutes" },
  { key: "uploading", label: "Uploading to Arweave", usual: "a few minutes" },
  { key: "confirming", label: "Confirming on Arweave", usual: "20 to 30 minutes" },
  { key: "copied", label: "Copied", usual: "" },
];

/** What is known about the operator's upload on Arweave. */
export interface ArweaveUpload {
  id: string;
  /** 0 while the transaction waits to be mined. */
  confirmations: number;
}

export interface CopyStage {
  key: CopyStageKey;
  /** One line for under an image or on a card. */
  line: string;
}

/** How many confirmations the reference worker waits for before it completes a request. */
export const USUAL_CONFIRMATIONS = 10;

/**
 * The stage a copy is at. `scannersCleared` is whether the content scanners
 * have a clean verdict for the request's file (operators wait for it);
 * `upload` is what Arweave shows of the operator's upload, when it was found.
 */
export function copyStage(
  r: StorageRequest,
  opts: { scannersCleared?: boolean | null; upload?: ArweaveUpload | null } = {}
): CopyStage {
  if (copyMade(r)) return { key: "copied", line: "Permanent copy made" };
  if (copyFailed(r)) return { key: "failed", line: "The permanent copy was not made" };
  if (r.status === RequestStatus.CLAIMED) {
    const up = opts.upload;
    if (!up) return { key: "uploading", line: "Permanent copy: uploading to Arweave" };
    if (up.confirmations <= 0) return { key: "confirming", line: "Permanent copy: uploaded, waiting for Arweave to confirm" };
    return {
      key: "confirming",
      line: `Permanent copy: uploaded, ${Math.min(up.confirmations, USUAL_CONFIRMATIONS)} of ${USUAL_CONFIRMATIONS} confirmations`,
    };
  }
  if (r.scanned && opts.scannersCleared === false) return { key: "checking", line: "Permanent copy: being checked by content scanners" };
  return { key: "waiting", line: "Permanent copy: waiting for an operator" };
}

// ---- The upload on Arweave --------------------------------------------------------

const ARWEAVE_ADDRESS = /^[A-Za-z0-9_-]{43}$/;

/** The gateway's origin, from its {id} template: its GraphQL and /info live there. */
export function gatewayOrigin(template: string): string | null {
  try {
    const u = new URL(template.replace("{id}", "x"));
    return u.protocol === "https:" ? u.origin : null;
  } catch {
    return null;
  }
}

interface TagEdge {
  node?: { id?: string; tags?: { name?: string; value?: string }[]; block?: { height?: number } | null };
}

/**
 * The file upload among a tag search's results and its confirmations at
 * `tipHeight`. The worker posts two transactions with the file's hash: the
 * file, and the scanners' verdicts (tagged Type: verdicts), which is skipped.
 * A mined transaction is preferred to one still waiting.
 */
export function pickUpload(edges: TagEdge[], tipHeight: number): ArweaveUpload | null {
  let best: ArweaveUpload | null = null;
  for (const e of edges) {
    const n = e.node;
    if (!n?.id || !ARWEAVE_ADDRESS.test(n.id)) continue;
    if ((n.tags || []).some((t) => t.name === "Type")) continue;
    const h = n.block?.height;
    const confirmations = typeof h === "number" && h > 0 && tipHeight >= h ? tipHeight - h + 1 : 0;
    if (!best || confirmations > best.confirmations) best = { id: n.id, confirmations };
  }
  return best;
}

const UPLOAD_QUERY =
  "query($h:[String!]!,$o:[String!]){transactions(owners:$o,tags:[{name:\"SHA-256\",values:$h},{name:\"App-Name\",values:[\"SparkDream\"]}],first:10){edges{node{id tags{name value} block{height}}}}}";

/**
 * The operator's upload of the file with this hash, as the gateway shows it,
 * or null when it shows none or can't be asked (not every gateway offers a
 * tag search). Only uploads from `wallets`, the addresses the operator
 * published, count: anyone can tag a transaction with any hash.
 */
export async function findArweaveUpload(sha256: string, wallets: string[], gatewayTemplate: string): Promise<ArweaveUpload | null> {
  const origin = gatewayOrigin(gatewayTemplate);
  const owners = wallets.filter((w) => ARWEAVE_ADDRESS.test(w));
  if (!origin || owners.length === 0 || !/^[0-9a-f]{64}$/.test(sha256)) return null;
  try {
    const opts = { credentials: "omit" as const, referrerPolicy: "no-referrer" as const, signal: AbortSignal.timeout(15_000) };
    const [found, info] = await Promise.all([
      fetch(`${origin}/graphql`, {
        ...opts,
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: UPLOAD_QUERY, variables: { h: [sha256], o: owners } }),
      }),
      fetch(`${origin}/info`, opts),
    ]);
    if (!found.ok || !info.ok) return null;
    const edges = ((await found.json()) as { data?: { transactions?: { edges?: TagEdge[] } } }).data?.transactions?.edges;
    const tip = Number(((await info.json()) as { height?: number }).height);
    if (!Array.isArray(edges) || !Number.isFinite(tip)) return null;
    return pickUpload(edges, tip);
  } catch {
    return null;
  }
}

const walletCache = new Map<string, Promise<string[]>>();

/** The Arweave wallets a request's operator published in its x/service metadata. */
export function operatorWallets(operator: string, serviceType: string): Promise<string[]> {
  const key = `${operator}|${serviceType}`;
  let hit = walletCache.get(key);
  if (!hit) {
    hit = getServiceOperator(operator, serviceType)
      .then((r) => parseArchiverMetadata(r.operator?.metadata || "")?.wallets ?? [])
      .catch(() => {
        walletCache.delete(key);
        return [] as string[];
      });
    walletCache.set(key, hit);
  }
  return hit;
}

/** The storage page's address for a request. */
export function requestHref(r: StorageRequest): string {
  return `/storage?request=${requestId(r)}`;
}
