import { NextRequest, NextResponse } from "next/server";
import { externalPolicy, requestRescan, rescanConfig } from "@/lib/mediaCache/server";

// A reader asks for an https:// image to be checked again by the content
// scanners (lib/mediaCache/server.ts): POST { "uri": "https://..." }.
// The site passes the request on; when the scanners find another file at the
// address, their new verdict replaces the old one and the image follows it.
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

export async function POST(request: NextRequest) {
  let uri = "";
  try {
    const raw = await request.text();
    if (raw.length <= 8192) uri = String((JSON.parse(raw) as { uri?: unknown }).uri || "");
  } catch {
    // Handled as a bad address below.
  }
  const res = await requestRescan(rescanConfig(), externalPolicy(), uri);
  if (res.ok) return NextResponse.json({ accepted: true }, { status: 202, headers: noStore });
  return NextResponse.json(
    { code: res.status, reason: res.reason, ...(res.retryAfter ? { retry_after: res.retryAfter } : {}) },
    { status: res.status, headers: noStore }
  );
}
