import { type NextRequest, NextResponse } from "next/server";

const COOKIE = "holdfast";
const KEY = /^[\w-]{16}$/;
const YEAR = 60 * 60 * 24 * 365;

/**
 * Gives each visitor their own space, so nobody needs an account to try this
 * and two people testing at once don't see each other's updates.
 * A link with ?w=… opens the same space on another device.
 */
export function proxy(request: NextRequest) {
  const shared = request.nextUrl.searchParams.get("w");
  const current = request.cookies.get(COOKIE)?.value;
  const options = { httpOnly: true, sameSite: "lax", secure: request.nextUrl.protocol === "https:", maxAge: YEAR, path: "/" } as const;

  if (shared && KEY.test(shared)) {
    const clean = request.nextUrl.clone();
    clean.searchParams.delete("w");
    const response = NextResponse.redirect(clean);
    response.cookies.set(COOKIE, shared, options);
    return response;
  }
  if (current && KEY.test(current)) return NextResponse.next();

  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const key = btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_");
  request.cookies.set(COOKIE, key);
  const response = NextResponse.next({ request: { headers: request.headers } });
  response.cookies.set(COOKIE, key, options);
  return response;
}

// Senders, test apps and the health check have no cookies and don't need a space.
export const config = { matcher: ["/((?!in/|api/|_next/|favicon|icon).*)"] };
