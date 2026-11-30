import { dropTitleHeading, markdownPreviewText } from "@/lib/markdownPreview";

// Images inside a text body (docs/content-scanning.md §5.1, §6 "external URL
// inside a rendered body"). An author embeds an image as a Markdown image
// link, `![description](https://host/file.png)`. The chain does not label
// these; scanner workers find them with ExtractURLs (tools/contentscan
// detect.go) and publish a verdict per URI. The renderer shows each one as an
// unloaded image that the reader can load once its URI has a clean verdict.

/**
 * The permanent copy an image links to (x/storage). `target` is where the
 * copied file is: its ar:// address once the copy was made before the dream
 * was published, or the https address it is being copied from. `sha256` is
 * the copied file's hash, which is what finds its request on chain and what
 * its bytes are checked against.
 */
export interface CopyLink {
  target: string;
  sha256: string;
}

export type BodySegment =
  | { type: "text"; text: string }
  | { type: "image"; uri: string; alt: string; copy?: CopyLink };

// The Markdown half of the scanner's urlRe:
//   (?i)!\[[^\]]*\]\(\s*((?:https?|ipfs|ar)://[^\s"'()<>]+)
// The URI captured here must be byte-for-byte the one the workers signed, or
// its verdict is never found (the image then just stays unloaded). As in
// mediaLabels.ts: RE2's \s is ASCII-only, so the class is spelled out, and
// the `u` flag gives (?i) the same Unicode case folding.
const IMAGE_SOURCE = "!\\[([^\\]]*)\\]\\([\\t\\n\\f\\r ]*((?:https?|ipfs|ar)://[^\\t\\n\\f\\r \"'()<>]+)";

// What may follow the URI before the link closes: an optional "title".
const IMAGE_TAIL = /^[\t\n\f\r ]*(?:"[^"\n]*"[\t\n\f\r ]*)?\)/;

// An image that links to its permanent copy is a Markdown linked image whose
// link title carries the copied file's hash:
//   [![description](https://host/img/small.webp)](ar://<id> "sha256:<hex>")
// The image inside is found by the scanners' pattern like any other. This is
// what follows it: the link's target and the hash. A linked image without
// that title is not one of these and is left as it was written.
const COPY_LINK_TAIL = /^\]\([\t\n\f\r ]*((?:https:\/\/|ar:\/\/)[^\t\n\f\r "'()<>]+)[\t\n\f\r ]+"sha256:([0-9a-f]{64})"[\t\n\f\r ]*\)/;

/**
 * Split a body into text and image segments. Only a complete image link
 * becomes an image; anything else stays text. One line break on each side of
 * an image is dropped, since the image renders as its own block.
 */
export function splitBodyImages(text: string): BodySegment[] {
  const out: BodySegment[] = [];
  const re = new RegExp(IMAGE_SOURCE, "giu");
  let last = 0;
  let afterImage = false;
  const pushText = (raw: string, beforeImage: boolean) => {
    let t = raw;
    if (afterImage) t = t.replace(/^\r?\n/, "");
    if (beforeImage) t = t.replace(/\r?\n$/, "");
    if (t) out.push({ type: "text", text: t });
  };
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const tail = IMAGE_TAIL.exec(text.slice(re.lastIndex));
    if (!tail) continue;
    let start = m.index;
    let end = re.lastIndex + tail[0].length;
    let copy: CopyLink | undefined;
    if (start > last && text[start - 1] === "[") {
      const link = COPY_LINK_TAIL.exec(text.slice(end));
      if (link) {
        copy = { target: link[1], sha256: link[2] };
        start -= 1;
        end += link[0].length;
      }
    }
    pushText(text.slice(last, start), true);
    out.push(copy ? { type: "image", uri: m[2], alt: m[1].trim(), copy } : { type: "image", uri: m[2], alt: m[1].trim() });
    last = end;
    re.lastIndex = last;
    afterImage = true;
  }
  pushText(text.slice(last), false);
  return out;
}

/** Whether a body embeds at least one image. */
export function hasBodyImages(text: string): boolean {
  return splitBodyImages(text).some((s) => s.type === "image");
}

/** The first image a body embeds, or null. */
export function firstBodyImage(text: string): { uri: string; alt: string } | null {
  for (const s of splitBodyImages(text)) if (s.type === "image") return { uri: s.uri, alt: s.alt };
  return null;
}

/**
 * A body for one-line previews: each image becomes "[image: description]".
 * `skipFirstImage` leaves the first one out, for a card that shows it as a
 * picture. `markdown` drops the Markdown markup of a body that is rendered
 * formatted in full, and with `title`, an opening heading that repeats it.
 */
export function bodyPreviewText(
  body: string,
  opts: { skipFirstImage?: boolean; markdown?: boolean; title?: string } = {}
): string {
  const text = opts.markdown && opts.title ? dropTitleHeading(body, opts.title) : body;
  let skip = !!opts.skipFirstImage;
  const parts: string[] = [];
  for (const s of splitBodyImages(text)) {
    if (s.type === "text") parts.push(opts.markdown ? markdownPreviewText(s.text) : s.text);
    else if (skip) skip = false;
    else parts.push(s.alt ? `[image: ${s.alt}]` : "[image]");
  }
  return parts.join(" ").trim();
}

/**
 * Build the image link for a composer. Returns null if the address can't be
 * embedded: only http(s) addresses load in a browser. Parentheses in the
 * address are percent-encoded so they don't end the link early.
 */
export function buildImageMarkdown(url: string, description: string): string | null {
  const uri = url.trim().replace(/\(/g, "%28").replace(/\)/g, "%29");
  if (!/^https?:\/\/[^\t\n\f\r "'()<>]+$/i.test(uri)) return null;
  try {
    if (!new URL(uri).hostname) return null;
  } catch {
    return null;
  }
  const alt = description.replace(/[\[\]\s]+/g, " ").trim();
  return `![${alt}](${uri})`;
}

/**
 * The image link for an image that has, or is getting, a permanent copy:
 * the image, linked to the copied file, with that file's hash as the link's
 * title. Returns null if either address can't be used.
 */
export function buildCopyImageMarkdown(url: string, description: string, copy: CopyLink): string | null {
  const image = buildImageMarkdown(url, description);
  if (!image || !/^[0-9a-f]{64}$/.test(copy.sha256)) return null;
  const target = copy.target.trim().replace(/\(/g, "%28").replace(/\)/g, "%29");
  if (!/^(?:https:\/\/|ar:\/\/)[^\t\n\f\r "'()<>]+$/.test(target)) return null;
  return `[${image}](${target} "sha256:${copy.sha256}")`;
}

/**
 * `body` with the copy link of the file hashing to `sha256` pointed at
 * `target` instead: a dream written while a copy was being made names the
 * copy's own address once it exists. Other links are left alone.
 */
export function retargetCopyLink(body: string, sha256: string, target: string): string {
  if (!/^[0-9a-f]{64}$/.test(sha256) || !/^(?:https:\/\/|ar:\/\/)[^\t\n\f\r "'()<>]+$/.test(target)) return body;
  const re = new RegExp(`(\\]\\([\\t\\n\\f\\r ]*)(?:https:\\/\\/|ar:\\/\\/)[^\\t\\n\\f\\r "'()<>]+([\\t\\n\\f\\r ]+"sha256:${sha256}"[\\t\\n\\f\\r ]*\\))`, "g");
  return body.replace(re, (_all, open: string, close: string) => `${open}${target}${close}`);
}

/** The permanent copies a body's images link to, in order, one per file. */
export function bodyCopyLinks(text: string): (CopyLink & { uri: string })[] {
  const out: (CopyLink & { uri: string })[] = [];
  for (const s of splitBodyImages(text)) {
    if (s.type === "image" && s.copy && !out.some((c) => c.sha256 === s.copy!.sha256)) out.push({ ...s.copy, uri: s.uri });
  }
  return out;
}
