"use client";

import { useEffect, useState } from "react";
import { useCardImage } from "@/hooks/useCardImage";
import { useVerdict } from "@/hooks/useVerdict";
import { getInscription } from "@/lib/artifactApi";
import { inscriptionRecord, loadInscriptionImage, parseInscriptionUri } from "@/lib/inscription";
import type { Inscription } from "@/types/artifact";

/**
 * An inscription's verified blob URL once the scanners have cleared it, else
 * null. The rules are InscriptionMedia's without its "Show image" button: an
 * avatar has no room to ask, so an unchecked or flagged one stays hidden.
 * Pass null for no inscription.
 */
function useInscriptionImage(id: string | null): string | null {
  const [found, setFound] = useState<{ id: string; rec: Inscription | null } | null>(null);

  useEffect(() => {
    if (!id) return;
    let live = true;
    getInscription(id)
      .then((rec) => live && setFound({ id, rec }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [id]);

  const rec = id && found && found.id === id ? found.rec : null;
  const verdict = useVerdict(
    id && rec ? { record: inscriptionRecord(id), sha256: rec.hash, author: rec.inscriber } : null
  );
  const hash = rec && verdict.state === "clean" && !verdict.imagesDisabled ? rec.hash : "";
  const key = id && hash ? `${id}|${hash}` : "";
  const [loaded, setLoaded] = useState<{ key: string; url: string } | null>(null);

  useEffect(() => {
    if (!key || !id) return;
    let cancelled = false;
    loadInscriptionImage(id, hash).then((res) => {
      if (!cancelled && res.ok) setLoaded({ key, url: res.url });
    });
    return () => {
      cancelled = true;
    };
  }, [key, id, hash]);

  return loaded && loaded.key === key ? loaded.url : null;
}

/**
 * The image an avatar token names, once it may load, else null. An
 * inscription (inscription:<id>) is read from the chain; any other address
 * follows useCardImage. `uri` may be "" for no image.
 */
export function useAvatarImage(uri: string): string | null {
  const inscription = parseInscriptionUri(uri.trim());
  const external = useCardImage(inscription ? "" : uri);
  const inscribed = useInscriptionImage(inscription);
  return inscription ? inscribed : external;
}
