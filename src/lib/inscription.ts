// x/artifact inscriptions: images stored on chain and shown by the uri
// "inscription:<id>" (docs/x-artifact-spec.md §3.17 in the chain repo).
//
// The bytes come from this chain's own node, so loading one tells no third
// party anything. They are still checked before they are shown: the file must
// hash to the record's hash, which is also the hash the scanners judged.

import { getInscriptionBody } from "./artifactApi";
import { fileProfileProblem } from "./fileProfile";
import { sha256Hex, sniffProfileType } from "./imagePrepare";

export const INSCRIPTION_SCHEME = "inscription";

/** The longest side the chain accepts (x/artifact MaxInscriptionDimension). */
export const MAX_INSCRIPTION_DIMENSION = 2048;

/** The uri that shows inscription `id`. */
export function inscriptionUri(id: string | bigint): string {
  return `${INSCRIPTION_SCHEME}:${id}`;
}

/**
 * The inscription id a uri names, or null. Mirrors the chain's
 * ParseInscriptionURI: exactly "inscription:" and a decimal id with no
 * leading zero.
 */
export function parseInscriptionUri(uri: string | undefined | null): string | null {
  const m = /^inscription:([1-9][0-9]{0,19})$/.exec(uri ?? "");
  if (!m) return null;
  try {
    return BigInt(m[1]) <= BigInt("18446744073709551615") ? m[1] : null;
  } catch {
    return null;
  }
}

/** The scanner record key of an inscription (cmd/contentscan). */
export function inscriptionRecord(id: string): string {
  return `artifact/inscription/${id}`;
}

/** What inscribing `byteSize` bytes burns, in base units. */
export function inscriptionFee(feePerByte: string | undefined, byteSize: number): bigint {
  try {
    return BigInt(feePerByte || "0") * BigInt(byteSize);
  } catch {
    return BigInt(0);
  }
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export type InscriptionLoad =
  | { ok: true; url: string }
  | { ok: false; reason: "withheld" | "mismatch" | "error" };

// Verified blob URLs by inscription id. An inscription never changes, so an
// entry is good until the page goes away.
const loaded = new Map<string, string>();

/**
 * Fetch an inscription's bytes and make a blob URL of them, only if they hash
 * to `hash` (the record's) and sit inside the file profile the chain enforced.
 */
export async function loadInscriptionImage(id: string, hash: string): Promise<InscriptionLoad> {
  const key = `${id}|${hash}`;
  const hit = loaded.get(key);
  if (hit) return { ok: true, url: hit };
  let body;
  try {
    body = await getInscriptionBody(id);
  } catch {
    return { ok: false, reason: "error" };
  }
  if (body.withheld || !body.data) return { ok: false, reason: "withheld" };
  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(body.data);
  } catch {
    return { ok: false, reason: "error" };
  }
  const type = sniffProfileType(bytes);
  if (!type || (await sha256Hex(bytes)) !== hash.toLowerCase() || fileProfileProblem(type, bytes) !== null) {
    return { ok: false, reason: "mismatch" };
  }
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  loaded.set(key, url);
  return { ok: true, url };
}
