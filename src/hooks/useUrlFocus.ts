"use client";

import { useEffect, useRef } from "react";
import { deferEffect } from "@/lib/deferEffect";

/**
 * Lets a card in a list be addressed by URL, e.g. `?proposal=12`: when the
 * page was opened with `param` equal to `id`, the card scrolls into view and
 * `onFocus` runs once (typically opening its details). Read from the address
 * bar on mount only, so later navigation inside the page does not re-fire it.
 * Attach the returned ref to the card's root element.
 */
export function useUrlFocus<T extends HTMLElement>(param: string, id: string, onFocus?: () => void) {
  const ref = useRef<T>(null);
  const latest = useRef(onFocus);
  useEffect(() => {
    latest.current = onFocus;
  });
  useEffect(() => deferEffect(() => {
    if (new URLSearchParams(window.location.search).get(param) !== id) return;
    ref.current?.scrollIntoView({ block: "center" });
    latest.current?.();
  }), [param, id]);
  return ref;
}
