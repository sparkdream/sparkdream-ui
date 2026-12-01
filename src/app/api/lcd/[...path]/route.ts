import { NextRequest, NextResponse } from "next/server";

// A plain CORS proxy to the LCD. It filters nothing: the chain withholds
// media-labelled bodies itself, and scanner verdicts are combined in the
// browser (lib/contentScan, docs/content-scanning.md §6). It stores nothing
// either: upstream fetches skip Next's data cache and responses are no-store,
// so an onchain hide applies on the next request.
//
// Runtime LCD_ENDPOINT wins over the build-time NEXT_PUBLIC_* fallback so the
// proxy target tracks the same source as /api/config without a rebuild.
const LCD_ENDPOINT =
  process.env.LCD_ENDPOINT || process.env.NEXT_PUBLIC_LCD_ENDPOINT || "https://api-test.sparkdream.io";

// Matches the client-side ceiling in lib/api.ts: a sentry that accepts the
// connection but never answers must not hold a proxy request open forever.
const UPSTREAM_TIMEOUT_MS = 15_000;

const HEIGHT_HEADER = "x-cosmos-block-height";

// The proxy answers JSON or nothing. When the node is down, the thing in front
// of it (Cloudflare, a load balancer, Next's own error page) replies with an
// HTML document; forwarding that under a JSON content type is what used to put
// a wall of markup on screen. Anything unparseable is replaced here.
const NO_STORE = { "Cache-Control": "no-store" };

function errorBody(status: number, message: string) {
  return NextResponse.json({ code: status, message }, { status, headers: NO_STORE });
}

// The two POST calls the proxy forwards: the node turns a transaction written
// as JSON into bytes and back (lib/proposalJson). Neither signs, simulates or
// broadcasts anything, and no other POST path is let through.
const POST_PATHS = new Set(["cosmos/tx/v1beta1/encode", "cosmos/tx/v1beta1/decode"]);

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params;
  const joined = path.join("/");
  if (!POST_PATHS.has(joined)) return errorBody(405, "Method not allowed");

  let res: Response;
  try {
    res = await fetch(`${LCD_ENDPOINT.replace(/\/+$/, "")}/${joined}`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: await request.text(),
      cache: "no-store",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (err) {
    const timedOut = err instanceof Error && err.name === "TimeoutError";
    return errorBody(503, timedOut ? "Chain node did not respond in time" : "Chain node unreachable");
  }
  const body = await res.text();
  try {
    JSON.parse(body);
  } catch {
    return errorBody(res.status === 200 ? 502 : res.status, `Chain node unreachable (${res.status})`);
  }
  return new NextResponse(body, {
    status: res.status,
    headers: { "Content-Type": "application/json", ...NO_STORE },
  });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params;
  const upstream = `${LCD_ENDPOINT.replace(/\/+$/, "")}/${path.join("/")}`;
  const qs = request.nextUrl.searchParams.toString();
  const url = qs ? `${upstream}?${qs}` : upstream;

  // A read of past state (lib/chainHistory): the node answers from the block
  // height in this header. The LCD's own CORS policy refuses the header from a
  // browser, so this proxy is the only way a page can ask.
  const headers: Record<string, string> = { Accept: "application/json" };
  const height = request.headers.get(HEIGHT_HEADER);
  if (height && /^[1-9]\d{0,18}$/.test(height)) headers[HEIGHT_HEADER] = height;

  let res: Response;
  try {
    res = await fetch(url, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (err) {
    const timedOut = err instanceof Error && err.name === "TimeoutError";
    return errorBody(
      503,
      timedOut ? "Chain node did not respond in time" : "Chain node unreachable"
    );
  }

  // The name module returns 404 when an address has no registered name.
  // That's an expected outcome, not a failure — translate to 200 with an
  // empty name so it doesn't surface as a network error in the browser.
  if (res.status === 404 && path[0] === "sparkdream" && path[1] === "name" && path[3] === "reverse_resolve") {
    return NextResponse.json({ name: "" }, { headers: NO_STORE });
  }

  const body = await res.text();
  try {
    JSON.parse(body);
  } catch {
    return errorBody(
      res.status === 200 ? 502 : res.status,
      `Chain node unreachable (${res.status})`
    );
  }
  return new NextResponse(body, {
    status: res.status,
    headers: { "Content-Type": "application/json", ...NO_STORE },
  });
}
