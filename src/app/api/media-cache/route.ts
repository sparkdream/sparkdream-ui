import { NextRequest, NextResponse } from "next/server";
import { cacheConfig, cachedImage, externalPolicy } from "@/lib/mediaCache/server";

// This site's copy of an external image (lib/mediaCache/policy.ts).
//
//   GET ?uri=<ipfs:// or https:// address>
//       -> { url, sha256 }: where the copy is, and the hash the content
//          scanners cleared, which the browser checks the bytes against.
//
// A copy exists only for an address whose combined scanner verdict is clean,
// so asking never makes this server fetch a file nobody has checked.
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const uri = request.nextUrl.searchParams.get("uri") || "";
  const cfg = cacheConfig();
  if (!cfg) {
    return NextResponse.json({ code: 503, reason: "off" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  const res = await cachedImage(cfg, externalPolicy(), uri);
  if (!res.ok) {
    return NextResponse.json({ code: res.status, reason: res.reason }, { status: res.status, headers: { "Cache-Control": "no-store" } });
  }
  // Short: a removal should reach readers within a minute or so.
  return NextResponse.json({ url: res.url, sha256: res.sha256 }, { headers: { "Cache-Control": "public, max-age=60" } });
}
