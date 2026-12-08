"use client";

import { useState } from "react";
import { ImageLoadBar } from "@/components/content/ScannedMedia";
import type { FederatedImage, FederatedMedia } from "@/lib/federationMedia";

// The images a federated post brought with it (lib/federationMedia.ts),
// under the display policy of every other external image: nothing is fetched
// until the content scanners have cleared the file, and then only as bytes
// that hash to what the record names. The hash is fixed by the record, so a
// file changed at its address simply stops showing; there is nothing to
// check again, and no refresh symbol. Where the site keeps copies of
// external images (lib/mediaCache), the image is read from the copy and goes
// on showing after the origin instance deletes it.

function FederatedImageView({ image }: { image: FederatedImage }) {
  const [shown, setShown] = useState<{ url: string; src: string } | null>(null);
  const src = shown && shown.url === image.url ? shown.src : null;
  return (
    <figure className="min-w-0">
      {src ? (
        // A verified blob URL, so next/image has nothing to optimise.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={image.alt} title={image.alt || undefined} className="block max-h-72 max-w-full rounded-lg" />
      ) : (
        <ImageLoadBar
          uri={image.url}
          pinnedSha256={image.sha256}
          lowTrust
          onLoaded={(blob) => setShown({ url: image.url, src: blob })}
        />
      )}
      {image.alt && <figcaption className="mt-1 text-xs text-zinc-500 [overflow-wrap:anywhere]">{image.alt}</figcaption>}
    </figure>
  );
}

export default function FederatedImages({ media }: { media: FederatedMedia }) {
  if (media.images.length === 0 && media.others === 0) return null;
  return (
    <div className="space-y-2">
      {media.images.map((image) => (
        <FederatedImageView key={image.url} image={image} />
      ))}
      {media.others > 0 && (
        <p className="text-xs text-zinc-500">
          {media.images.length > 0 ? "+ " : ""}
          {media.others} other attachment{media.others === 1 ? "" : "s"} not shown here (video, audio, or a file the
          record doesn&apos;t vouch for). See the original post.
        </p>
      )}
    </div>
  );
}
