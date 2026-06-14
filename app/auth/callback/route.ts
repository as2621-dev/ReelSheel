import type { EmailOtpType } from "@supabase/supabase-js";
import { type NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * `/auth/callback` — completes the email magic-link flow.
 *
 * A Supabase magic link lands here with one of two payloads:
 *   - PKCE flow: a `code` query param → exchanged for a session via `exchangeCodeForSession`.
 *   - OTP/verify flow: `token_hash` + `type` → verified via `auth.verifyOtp`.
 * On success the server client sets the session cookie (through `@supabase/ssr`'s cookie
 * adapter) and we redirect to the post-login destination (`next`, default `/studio`).
 *
 * On failure we redirect back to `/login?error=...` rather than 500ing, so a stale or reused
 * link degrades to a clear "request a new link" UX.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const requestUrl = new URL(request.url);
  const authorizationCode = requestUrl.searchParams.get("code");
  const tokenHash = requestUrl.searchParams.get("token_hash");
  const otpType = requestUrl.searchParams.get("type") as EmailOtpType | null;
  const nextDestination = requestUrl.searchParams.get("next") ?? "/studio";

  const supabaseClient = await createSupabaseServerClient();

  if (authorizationCode) {
    const { error } = await supabaseClient.auth.exchangeCodeForSession(authorizationCode);
    if (error) {
      logger.error("auth_callback_code_exchange_failed", {
        error_message: error.message,
        fix_suggestion: "Request a fresh magic link; the code may be expired or already used.",
      });
      return NextResponse.redirect(new URL("/login?error=auth_failed", requestUrl.origin));
    }
    logger.info("auth_callback_session_established", { flow: "pkce" });
    return NextResponse.redirect(new URL(nextDestination, requestUrl.origin));
  }

  if (tokenHash && otpType) {
    const { error } = await supabaseClient.auth.verifyOtp({ type: otpType, token_hash: tokenHash });
    if (error) {
      logger.error("auth_callback_otp_verify_failed", {
        error_message: error.message,
        fix_suggestion: "Request a fresh magic link; the token may be expired or already used.",
      });
      return NextResponse.redirect(new URL("/login?error=auth_failed", requestUrl.origin));
    }
    logger.info("auth_callback_session_established", { flow: "otp" });
    return NextResponse.redirect(new URL(nextDestination, requestUrl.origin));
  }

  logger.error("auth_callback_missing_credentials", {
    fix_suggestion: "The callback URL had neither `code` nor `token_hash`+`type`; resend the link.",
  });
  return NextResponse.redirect(new URL("/login?error=missing_code", requestUrl.origin));
}
