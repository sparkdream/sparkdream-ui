"use client";

import { useState } from "react";
import { useWallet } from "@/contexts/WalletContext";
import { useDisplayName } from "@/hooks/useDisplayName";
import { truncateAddress } from "@/lib/utils";
import type { Session } from "@/types/session";

const DISMISS_KEY = "session_offer_dismissed";

function readDismissed(): string | null {
  try {
    return sessionStorage.getItem(DISMISS_KEY);
  } catch {
    return null;
  }
}

function ActAs({ session, onUse }: { session: Session; onUse: () => void }) {
  const { name } = useDisplayName(session.granter);
  return (
    <button type="button" onClick={onUse} className="mx-1 underline hover:text-white">
      Act as {name || truncateAddress(session.granter)}
    </button>
  );
}

/**
 * Site-wide offer to switch session mode on. A wallet that holds a session
 * key is nearly always here to act for the member who granted it; signing as
 * itself, every action fails on what the key's own address lacks (membership,
 * trust level, funds) with an error that never mentions session mode. Shown on
 * every page while the connected wallet has a usable session and session mode
 * is off, until dismissed for this browser session.
 */
export default function SessionKeyBanner() {
  const { signerAddress, sessionActive, availableSessions, activateSession } = useWallet();
  // The dismissal names the wallet it was made for, so another key asks again.
  const [dismissed, setDismissed] = useState<string | null>(null);

  if (!signerAddress || sessionActive || availableSessions.length === 0) return null;
  if (dismissed === signerAddress || readDismissed() === signerAddress) return null;

  const dismiss = () => {
    try {
      sessionStorage.setItem(DISMISS_KEY, signerAddress);
    } catch {
      // In-memory dismissal still covers this page.
    }
    setDismissed(signerAddress);
  };

  return (
    <div
      role="status"
      className="px-4 py-2 text-center text-xs"
      style={{
        background: "var(--amber-soft)",
        borderBottom: "1px solid rgba(245, 158, 11, 0.3)",
        color: "var(--ink-soft)",
      }}
    >
      This wallet holds {availableSessions.length === 1 ? "a session key" : "session keys"}, and session mode is off,
      so it signs as itself.
      {availableSessions.map((s) => (
        <ActAs key={s.granter} session={s} onUse={() => activateSession(s)} />
      ))}
      <button type="button" onClick={dismiss} className="ml-1 opacity-70 hover:opacity-100">
        Not now
      </button>
    </div>
  );
}
