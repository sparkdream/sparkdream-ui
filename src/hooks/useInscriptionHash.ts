"use client";

import { useEffect, useRef, useState } from "react";
import { getInscription } from "@/lib/artifactApi";
import { parseInscriptionUri } from "@/lib/inscription";

/** How long the uri must stay unchanged before the inscription is looked up. */
const LOOKUP_DELAY_MS = 300;

/**
 * Keep a form's media hash in step with an inscription uri. When `uri` names
 * an inscription that exists, `setHash` is called with that inscription's
 * SHA-256 unless the form already holds it, so a uri typed by hand carries
 * the same hash as one picked with "Inscribe an image". The chain accepts
 * only that hash or none beside an inscription uri, so a different value in
 * the field is replaced.
 *
 * The lookup waits for a pause in typing. When the uri stops naming that
 * inscription (another id, an id that does not exist, another kind of uri or
 * none), a hash that is still the inscription's is cleared, so it never stays
 * beside a uri it does not belong to; a hash the user typed is left alone.
 * Pass `enabled = false` for a form that cannot be saved (frozen metadata).
 */
export function useInscriptionHash(
  uri: string,
  uriHash: string,
  setHash: (hash: string) => void,
  enabled = true
): void {
  const id = enabled ? parseInscriptionUri(uri.trim()) : null;
  const [found, setFound] = useState<{ id: string; hash: string } | null>(null);

  useEffect(() => {
    if (!id) return;
    let live = true;
    const timer = setTimeout(() => {
      getInscription(id)
        .then((rec) => {
          if (live && rec?.hash) setFound({ id, hash: rec.hash });
        })
        .catch(() => {});
    }, LOOKUP_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [id]);

  // The setter usually closes over the form's current value: call the newest.
  const latest = useRef(setHash);
  useEffect(() => {
    latest.current = setHash;
  });

  const want = id && found && found.id === id ? found.hash : "";
  const current = uriHash.trim().toLowerCase();
  // The inscription hash the field last held for its uri, however it got
  // there (filled here, by "Inscribe an image" or loaded from the chain).
  const held = useRef("");
  useEffect(() => {
    if (want) {
      held.current = want;
      if (current !== want) latest.current(want);
      return;
    }
    const stale = held.current;
    held.current = "";
    if (stale && current === stale) latest.current("");
  }, [want, current]);
}
