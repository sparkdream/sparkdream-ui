"use client";

import { useEffect, useState } from "react";
import { useVerdict } from "@/hooks/useVerdict";
import { arweaveGateway } from "@/lib/contentScan/media";
import {
  copyFailed, copyMade, copyStage, findArweaveUpload, findCopyRequest, operatorWallets,
  type ArweaveUpload, type CopyRequest, type CopyStage,
} from "@/lib/storageCopy";
import { RequestStatus, requestId } from "@/types/storage";

// A copy in progress is looked at again by itself, so nobody reloads a page
// to see it move. The chain reads are cached for 15 seconds (storageApi).
const POLL_MS = 20_000;
// A file nobody has asked a copy of yet: the request appears once the dream
// that links it is published, so it is worth another look now and then.
const POLL_NONE_MS = 60_000;
const POLL_UPLOAD_MS = 30_000;

export interface CopyState {
  /** undefined while the first read is on its way; null when no request names the file. */
  copy: CopyRequest | null | undefined;
  /** null until there is a request. */
  stage: CopyStage | null;
  /** The operator's upload on Arweave, once the gateway shows it. */
  upload: ArweaveUpload | null;
  /** Whether content scanners have cleared the request's file: null while that is not known. */
  scannersCleared: boolean | null;
  /** The scanners hold or removed the file, or images are off on this site. */
  refused: boolean;
}

const NONE: CopyState = { copy: undefined, stage: null, upload: null, scannersCleared: null, refused: false };

/**
 * The permanent copy of the file with this hash, kept current while it is in
 * progress. Pass "" to skip.
 */
export function useStorageCopy(sha256: string): CopyState {
  const [found, setFound] = useState<{ sha256: string; copy: CopyRequest | null } | null>(null);
  const [upload, setUpload] = useState<{ key: string; upload: ArweaveUpload | null } | null>(null);

  useEffect(() => {
    if (!sha256) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const run = () => {
      findCopyRequest(sha256)
        .then((copy) => {
          if (!live) return;
          setFound({ sha256, copy });
          const r = copy?.request;
          // A made or failed copy only changes by a void or a lifted flag,
          // which a reload shows; everything else is still moving.
          if (!r) timer = setTimeout(run, POLL_NONE_MS);
          else if (!copyFailed(r) && !copyMade(r) && r.status !== RequestStatus.SETTLED) timer = setTimeout(run, POLL_MS);
        })
        .catch(() => {
          if (live) timer = setTimeout(run, POLL_MS);
        });
    };
    run();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [sha256]);

  const copy = found && found.sha256 === sha256 ? found.copy : undefined;
  const r = copy?.request;
  const verdict = useVerdict(r ? { record: `storage/request/${requestId(r)}`, sha256: r.sha256 } : null);

  // The upload leaves no trace on the chain until the operator completes the
  // request, so while the request is claimed it is looked up on Arweave.
  const claimed = r?.status === RequestStatus.CLAIMED ? r : null;
  const uploadKey = claimed ? `${claimed.sha256}|${claimed.operator}|${claimed.claimed_at}` : "";
  const serviceType = copy?.backend.service_type || "";
  const operator = claimed?.operator || "";
  useEffect(() => {
    if (!uploadKey || !operator || !serviceType) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const run = async () => {
      const wallets = await operatorWallets(operator, serviceType);
      const got = wallets.length > 0 ? await findArweaveUpload(sha256, wallets, await arweaveGateway()) : null;
      if (!live) return;
      // A lookup that failed keeps what was last seen: the count never goes back.
      setUpload((prev) => (got || prev?.key !== uploadKey ? { key: uploadKey, upload: got } : prev));
      timer = setTimeout(run, POLL_UPLOAD_MS);
    };
    void run();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [uploadKey, operator, serviceType, sha256]);

  if (!sha256 || copy === undefined) return NONE;
  if (!r) return { ...NONE, copy: null };
  const seen = upload && upload.key === uploadKey ? upload.upload : null;
  const refused = verdict.state === "removed" || verdict.state === "held" || !!verdict.imagesDisabled || !!copy.withheld;
  // "loading" says nothing yet about the scanners, so it is not "still being checked".
  const scannersCleared = verdict.state === "clean" ? true : verdict.state === "unchecked" && verdict.reason !== "loading" ? false : null;
  return {
    copy,
    stage: copyStage(r, { scannersCleared, upload: seen }),
    upload: seen,
    scannersCleared,
    refused,
  };
}
