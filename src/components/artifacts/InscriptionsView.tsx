"use client";

import { useCallback, useEffect, useState } from "react";
import { useWallet } from "@/contexts/WalletContext";
import BlockTime from "@/components/BlockTime";
import {
  invalidateArtifacts,
  listInscriptionsByInscriber,
} from "@/lib/artifactApi";
import { deferEffect } from "@/lib/deferEffect";
import { inscriptionUri } from "@/lib/inscription";
import type { Inscription } from "@/types/artifact";
import { InscribeImage, InscriptionMedia } from "./Inscriptions";

const PAGE = 24;

/** The connected member's inscriptions, newest first, with a way to add one. */
export default function InscriptionsView() {
  const { address } = useWallet();
  const [items, setItems] = useState<Inscription[]>([]);
  const [nextKey, setNextKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(
    async (key: string | null) => {
      if (!address) return;
      setLoading(true);
      try {
        const page = { limit: String(PAGE), key: key || undefined, reverse: true };
        const res = await listInscriptionsByInscriber(address, page);
        setItems((prev) => (key ? [...prev, ...(res.inscriptions || [])] : res.inscriptions || []));
        setNextKey(res.pagination?.next_key || null);
        setFailed(false);
      } catch {
        setFailed(true);
      } finally {
        setLoading(false);
      }
    },
    [address]
  );

  useEffect(() => deferEffect(() => {
    void load(null);
  }), [load]);

  const reload = () => {
    invalidateArtifacts();
    void load(null);
  };

  const copy = (id: string) => {
    void navigator.clipboard?.writeText(inscriptionUri(id)).then(() => {
      setCopied(id);
      setTimeout(() => setCopied((c) => (c === id ? null : c)), 1500);
    });
  };

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <p className="text-sm text-zinc-400">
          An inscription is a small image stored on the chain itself. Any class, token or edition can show it by using
          its address, for example <span className="font-mono text-zinc-300">inscription:1</span>, as the media URI.
          An inscription can&apos;t be edited or deleted.
        </p>
        <InscribeImage onInscribed={reload} />
      </div>
      {failed && <p className="text-sm text-red-400">The inscriptions couldn&apos;t be loaded.</p>}
      {!loading && !failed && items.length === 0 && (
        <p className="text-sm text-zinc-500">You haven&apos;t inscribed anything yet.</p>
      )}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((rec) => (
          <li key={rec.id} className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900/40 p-3">
            <InscriptionMedia id={rec.id} />
            <div className="flex items-center gap-2 text-xs">
              <span className="font-mono text-zinc-300">{inscriptionUri(rec.id)}</span>
              <button type="button" onClick={() => copy(rec.id)} className="text-zinc-500 hover:text-zinc-200">
                {copied === rec.id ? "Copied" : "Copy"}
              </button>
              <span className="ml-auto text-zinc-600">
                <BlockTime height={rec.created_at || ""} relative />
              </span>
            </div>
          </li>
        ))}
      </ul>
      {nextKey && (
        <button type="button" onClick={() => void load(nextKey)} disabled={loading} className="sd-btn sd-btn-secondary">
          {loading ? "Loading…" : "Load more"}
        </button>
      )}
    </div>
  );
}
