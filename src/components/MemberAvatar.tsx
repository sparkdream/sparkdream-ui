"use client";

import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDisplayName } from "@/hooks/useDisplayName";
import { useMemberAvatar } from "@/hooks/useMemberAvatar";
import { isAnonymousAddress } from "@/lib/shield";

const AVATAR_GRADIENTS = [
  "linear-gradient(135deg, #6366f1, #f472b6)",
  "linear-gradient(135deg, #34d399, #6366f1)",
  "linear-gradient(135deg, #f59e0b, #f472b6)",
  "linear-gradient(135deg, #60a5fa, #34d399)",
  "linear-gradient(135deg, #f472b6, #f59e0b)",
  "linear-gradient(135deg, #7c7fff, #60a5fa)",
];

function gradientFor(addr: string): string {
  let h = 0;
  for (let i = 0; i < addr.length; i++) h = (h * 31 + addr.charCodeAt(i)) >>> 0;
  return AVATAR_GRADIENTS[h % AVATAR_GRADIENTS.length];
}

function initialFor(name: string, addr: string): string {
  // Skip the shared bech32 prefix so unnamed members don't all read "S".
  const src = name || addr.slice(addr.indexOf("1") + 1);
  const match = src.match(/[A-Za-z]/);
  return (match ? match[0] : "•").toUpperCase();
}

export function memberHref(address: string): string {
  return `/member/${address}`;
}

interface MemberAvatarProps {
  address: string;
  size?: "sm" | "lg";
  /**
   * The avatar sits inside an interactive parent (a row that is itself a link
   * or button). A link cannot nest in one, so the avatar navigates from its
   * own click handler and leaves the parent's action alone.
   */
  nested?: boolean;
  /** Render the avatar without the link to the member page. */
  noLink?: boolean;
}

/**
 * A member's avatar. When their x/season profile names an artifact token and
 * its image has been cleared to load (useMemberAvatar), that image; otherwise
 * a gradient and initial derived from the address and name, so the same
 * member looks the same everywhere. Clicking it opens the member page.
 * Anonymous content has no member behind it and never links.
 */
export default function MemberAvatar({ address, size, nested = false, noLink = false }: MemberAvatarProps) {
  const router = useRouter();
  const { name } = useDisplayName(address);
  const cls = `sd-avatar${size ? ` ${size}` : ""}`;
  const anonymous = isAnonymousAddress(address);

  // The profile is only read once the avatar is on screen, so a long member
  // list asks for the rows the reader actually sees.
  const [seen, setSeen] = useState(false);
  const observer = useRef<IntersectionObserver | null>(null);
  const watch = useCallback((el: HTMLElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(true);
          obs.disconnect();
        }
      },
      { rootMargin: "200px" }
    );
    obs.observe(el);
    observer.current = obs;
  }, []);
  const { src } = useMemberAvatar(seen && !anonymous ? address : null);

  if (anonymous) {
    return (
      <div className={cls} style={{ background: "var(--panel-2)" }}>
        ?
      </div>
    );
  }

  const style = { background: gradientFor(address), ...(src ? { overflow: "hidden" as const } : {}) };
  const content = src ? (
    // A verified blob URL (scanner-cleared bytes), so next/image has nothing
    // to optimise. Cropped to the circle.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" style={{ width: "100%", height: "100%", maxWidth: "none", objectFit: "cover", borderRadius: "inherit" }} />
  ) : (
    initialFor(name, address)
  );

  if (noLink) {
    return (
      <div ref={watch} className={cls} style={style}>
        {content}
      </div>
    );
  }

  if (nested) {
    return (
      <span
        ref={watch}
        className={`${cls} sd-avatar-link`}
        style={style}
        title="View profile"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          router.push(memberHref(address));
        }}
      >
        {content}
      </span>
    );
  }

  return (
    <Link
      ref={watch}
      href={memberHref(address)}
      className={`${cls} sd-avatar-link`}
      style={style}
      title="View profile"
      aria-label="View profile"
    >
      {content}
    </Link>
  );
}
