"use client";

import { useEffect } from "react";
import { useWallet } from "@/contexts/WalletContext";
import { useDisplayName } from "@/hooks/useDisplayName";
import { truncateAddress } from "@/lib/utils";
import type { Session } from "@/types/session";

function Offer({ session, action, onUse }: { session: Session; action: string; onUse: () => void }) {
  const { name } = useDisplayName(session.granter);
  const who = name || truncateAddress(session.granter);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-800/50 bg-amber-900/15 px-3 py-2 text-xs text-amber-200">
      <span>
        This wallet holds a session key from {who} that can {action}. Switch it on to sign as them.
      </span>
      <button type="button" onClick={onUse} className="sd-btn sd-btn-secondary">
        Act as {who}
      </button>
    </div>
  );
}

/**
 * Offers to switch session mode on, next to an action the connected wallet
 * holds a session key for. Without it a session key signs as itself, and the
 * chain refuses on whatever the key's own address lacks (membership, trust
 * level, funds), which says nothing about session mode. Renders nothing while
 * session mode is on or no granted session allows the message type.
 */
export default function SessionKeyOffer({ typeUrl, action }: { typeUrl: string; action: string }) {
  const { signerAddress, sessionActive, availableSessions, activateSession, refreshSessions } = useWallet();

  // A key granted after the wallet connected is not in the list yet.
  useEffect(() => {
    if (signerAddress && !sessionActive) void refreshSessions();
  }, [signerAddress, sessionActive, refreshSessions]);

  if (!signerAddress || sessionActive) return null;
  const usable = availableSessions.filter((s) => s.allowed_msg_types?.includes(typeUrl));
  if (usable.length === 0) return null;
  return (
    <div className="space-y-2">
      {usable.map((s) => (
        <Offer key={s.granter} session={s} action={action} onUse={() => activateSession(s)} />
      ))}
    </div>
  );
}
