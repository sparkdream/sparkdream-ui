"use client";

import { useEffect, useState } from "react";
import { useAvatarImage } from "@/hooks/useAvatarImage";
import { isAnonymousAddress } from "@/lib/shield";
import { loadMemberAvatar, onProfileChanged, type MemberAvatarInfo } from "@/lib/profilePointers";

/**
 * A member's avatar: the artifact token their x/season profile names, and its
 * image once it may load. The chain holds no image, only the token's media
 * URI, so the picture follows the rules for any external image (useCardImage:
 * a clean scanner verdict, bytes that hash to what was checked, the reader's
 * image settings). An inscription is read from the chain instead
 * (useAvatarImage). Until then, and for members without an avatar, `src` is
 * null and the caller keeps its fallback.
 *
 * Pass null to skip the lookup (e.g. a row that is not on screen yet).
 */
export function useMemberAvatar(address: string | null | undefined): {
  src: string | null;
  token: MemberAvatarInfo | null;
} {
  const key = address && !isAnonymousAddress(address) ? address : "";
  const [loaded, setLoaded] = useState<{ key: string; token: MemberAvatarInfo | null } | null>(null);

  // Bumped when this member saves their profile, to read the new avatar.
  const [rev, setRev] = useState(0);

  useEffect(() => {
    if (!key) return;
    return onProfileChanged((changed) => {
      if (changed === key) setRev((n) => n + 1);
    });
  }, [key]);

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    loadMemberAvatar(key).then((token) => {
      if (!cancelled) setLoaded({ key, token });
    });
    return () => {
      cancelled = true;
    };
  }, [key, rev]);

  const token = loaded && loaded.key === key ? loaded.token : null;
  const src = useAvatarImage(token?.uri || "");
  return { src, token };
}
