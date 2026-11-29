import { NextResponse, type NextRequest } from "next/server";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const PROTECTED_PREFIXES = ["/dashboard", "/trips", "/settings"];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // 1. Cross-Origin CSRF protection on state-changing requests
  if (MUTATING_METHODS.has(request.method)) {
    const originHeader = request.headers.get("origin");
    const hostHeader = request.headers.get("x-forwarded-host") || request.headers.get("host");

    if (originHeader && hostHeader) {
      try {
        const originHost = new URL(originHeader).host;
        if (originHost !== hostHeader) {
          return NextResponse.json(
            { error: "Forbidden: cross-site request origin rejected." },
            { status: 403 }
          );
        }
      } catch {
        return NextResponse.json(
          { error: "Bad Request: invalid Origin header." },
          { status: 400 }
        );
      }
    }

    const fetchSite = request.headers.get("sec-fetch-site");
    if (fetchSite === "cross-site") {
      return NextResponse.json(
        { error: "Forbidden: cross-site mutation blocked." },
        { status: 403 }
      );
    }
  }

  // 2. Optimistic cookie check for protected workspace pages (authoritative DB session check runs on server)
  const isProtectedPage = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );

  if (isProtectedPage) {
    const hasCookie = Boolean(request.cookies.get("tm_session")?.value);
    if (!hasCookie) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("next", pathname);
      return NextResponse.redirect(loginUrl);
    }
  }

  const response = NextResponse.next();

  // 3. Prevent public/CDN caching of private pages and API responses
  if (isProtectedPage || pathname.startsWith("/api/")) {
    response.headers.set("Cache-Control", "private, no-store, max-age=0");
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|images/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
