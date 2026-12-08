// The media a federated post brought with it. The bridge that submitted the
// post lists its attachments in the record's protocol_metadata (JSON, base64
// in LCD responses): type, alt text, layout hints, and, for a file whose
// bytes it hashed (ap-canonical-v2), the file's address and SHA-256. That
// hash is part of what the record's verifiers attested, so an image is shown
// only as bytes that hash to it.

export interface FederatedImage {
  url: string;
  /** Lowercase hex SHA-256 of the file, from the record. */
  sha256: string;
  /** The author's description of the image (alt text). */
  alt: string;
  width?: number;
  height?: number;
}

export interface FederatedMedia {
  /** Images this site can show: linked, hashed, and an image type. */
  images: FederatedImage[];
  /** Attachments it can't: video, audio, files too large to be hashed, or left out of the record for space. */
  others: number;
}

const NONE: FederatedMedia = { images: [], others: 0 };

function decode(b64: string): unknown {
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

/** The attachments a federated record lists. Anything unreadable is no media. */
export function federatedMedia(protocolMetadata: string | undefined | null): FederatedMedia {
  if (!protocolMetadata) return NONE;
  let meta: { attachments?: unknown; attachments_omitted?: unknown };
  try {
    const v = decode(protocolMetadata);
    if (!v || typeof v !== "object") return NONE;
    meta = v as typeof meta;
  } catch {
    return NONE;
  }
  const list = Array.isArray(meta.attachments) ? meta.attachments : [];
  const omitted = Number(meta.attachments_omitted);
  const images: FederatedImage[] = [];
  let others = Number.isFinite(omitted) && omitted > 0 ? Math.floor(omitted) : 0;
  for (const item of list) {
    const a = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const url = typeof a.url === "string" ? a.url : "";
    const type = typeof a.media_type === "string" ? a.media_type.toLowerCase() : "";
    const sha256 = /^sha256:([0-9a-f]{64})$/.exec(typeof a.digest === "string" ? a.digest : "")?.[1] || "";
    // SVG never loads (scanners refuse to judge it), so it is not offered.
    const image = type.startsWith("image/") && type !== "image/svg+xml";
    if (!image || !sha256 || !/^https:\/\//i.test(url) || url.length > 2048) {
      others++;
      continue;
    }
    const side = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : undefined);
    images.push({ url, sha256, alt: typeof a.name === "string" ? a.name : "", width: side(a.width), height: side(a.height) });
  }
  return { images, others };
}
