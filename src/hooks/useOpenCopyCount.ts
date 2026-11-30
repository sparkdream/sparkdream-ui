"use client";

import { useEffect, useState } from "react";
import { listStorageRequestsByRequester, subscribeStorageChanges } from "@/lib/storageApi";
import { RequestStatus } from "@/types/storage";

// How many of this member's permanent copies are still being made, for the
// header. It is read when the member connects and after any storage
// transaction from this page, and then again only while something is in
// progress: a member with no copy on its way costs one read.
const POLL_MS = 60_000;
// The newest requests are enough: older ones are long finished.
const PAGE = 30;

export function useOpenCopyCount(address: string | null | undefined): number {
  const [count, setCount] = useState<{ address: string; n: number } | null>(null);

  useEffect(() => {
    if (!address) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const run = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      listStorageRequestsByRequester(address, { limit: String(PAGE), reverse: true })
        .then((res) => {
          if (!live) return;
          const n = (res.requests || []).filter(
            (r) => r.status === RequestStatus.PENDING || r.status === RequestStatus.CLAIMED
          ).length;
          setCount({ address, n });
          if (n > 0) timer = setTimeout(run, POLL_MS);
        })
        .catch(() => {
          // A chain without x/storage, or one that didn't answer: nothing to show.
        });
    };
    run();
    const unsubscribe = subscribeStorageChanges(run);
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [address]);

  return count && count.address === address ? count.n : 0;
}
