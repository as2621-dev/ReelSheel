import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";

/**
 * Next middleware — refreshes the Supabase session cookie on every matched request and
 * gates `/studio` behind authentication (reference/integrations.md: single-user magic-link).
 *
 * Following the `@supabase/ssr` App-Router pattern: the request/response cookie jars are
 * kept in sync so a refreshed token is written back to the browser. `auth.getUser()` is
 * called (not `getSession()`) because it revalidates the token with the auth server, which
 * is the trustworthy check for a route guard.
 *
 * Signed-out access to `/studio` → 307 redirect to `/login`. Everything else passes through.
 */
export async function middleware(request: NextRequest): Promise<NextResponse> {
  let supabaseResponse = NextResponse.next({ request });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // Reason: fail loud (Rule 12) — without env vars the guard would silently let traffic
  // through. Better to surface the misconfiguration immediately.
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY in middleware env.",
    );
  }

  const supabaseClient = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        supabaseResponse = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          supabaseResponse.cookies.set(name, value, options);
        }
      },
    },
  });

  const {
    data: { user },
  } = await supabaseClient.auth.getUser();

  const isStudioRoute = request.nextUrl.pathname.startsWith("/studio");

  if (isStudioRoute && !user) {
    logger.info("studio_access_redirected_to_login", {
      pathname: request.nextUrl.pathname,
    });
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    return NextResponse.redirect(loginUrl);
  }

  return supabaseResponse;
}

/**
 * Run the middleware on `/studio` (the gated route) and refresh the session on all app
 * routes except Next internals and static assets. Excluding `_next` and common static file
 * extensions keeps the auth check off asset requests.
 */
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
