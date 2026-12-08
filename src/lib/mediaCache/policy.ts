// The site's own copies of external images (docs: README "External images").
//
// An image at an ipfs:// or https:// address is shown from a copy this site
// keeps in its image bucket, made once the content scanners have cleared the
// file. The reader's browser then contacts only this site's storage, never a
// gateway or a host the address's author picked, and the image keeps showing
// when its host is slow or gone. The browser still checks the bytes against
// the hash the scanners signed, so the copy needs no trust.
//
// This file is shared by the server and the browser.

/** How this site shows images at one kind of address. */
export type ExternalMode =
  | "cache" // from this site's copy
  | "direct" // from the address itself (https only: no copy storage is set up)
  | "off"; // not shown

export interface ExternalPolicy {
  ipfs: ExternalMode;
  https: ExternalMode;
  /** Public address of the site's image bucket; images under it are the site's own. */
  image_base: string;
  /** Whether a reader can ask for an https:// image to be checked again. */
  rescan: boolean;
}

/** What a browser assumes when the policy can't be read: as before there was a cache. */
export const EXTERNAL_DEFAULT: ExternalPolicy = { ipfs: "off", https: "direct", image_base: "", rescan: false };

// A CID (v0 base58 or v1 base32/base36, both alphanumeric), then an optional
// path of plain segments. No query, no fragment, no dot segments.
const IPFS_RE = /^ipfs:\/\/([A-Za-z0-9]{32,128})((?:\/[A-Za-z0-9._~%!$&'()*+,;=:@-]+)*)$/;

/** The `<cid>[/path]` of an ipfs:// address this site can read, or null. */
export function ipfsId(uri: string): string | null {
  const m = IPFS_RE.exec(uri);
  if (!m) return null;
  if (m[2].split("/").some((seg) => seg === "." || seg === "..")) return null;
  return m[1] + m[2];
}

/** Which kind of external address this is, for the policy above. */
export function externalKind(uri: string, imageBase: string): "ipfs" | "https" | null {
  if (/^ipfs:\/\//i.test(uri)) return "ipfs";
  if (/^https:\/\//i.test(uri)) {
    // The site's own uploads are not external.
    if (imageBase && uri.startsWith(imageBase.replace(/\/+$/, "") + "/")) return null;
    return "https";
  }
  return null;
}

/** How this site shows the image at `uri`; null for addresses the policy doesn't cover (ar://, own uploads). */
export function externalMode(uri: string, policy: ExternalPolicy): ExternalMode | null {
  const kind = externalKind(uri, policy.image_base);
  return kind ? policy[kind] : null;
}

/** Where a cached copy is kept in the bucket. */
export function cacheKey(sha256: string, ext: string): string {
  return `ext/${sha256}.${ext}`;
}

export const DEFAULT_CACHE_MAX_BYTES = 10 * 1024 * 1024;
