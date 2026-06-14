import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Browser-side Supabase client for ReelSheel (App Router, `@supabase/ssr`).
 *
 * Used in client components for auth UI (requesting the magic link) and, later, Realtime
 * subscriptions. Reads the public URL + anon key from `NEXT_PUBLIC_*` env vars — never the
 * service-role key, which bypasses RLS and must stay server-only (reference/integrations.md).
 *
 * @returns A browser Supabase client wired to cookie-based session storage.
 *
 * @example
 *   const supabaseBrowserClient = createSupabaseBrowserClient();
 *   await supabaseBrowserClient.auth.signInWithOtp({ email });
 */
export function createSupabaseBrowserClient(): SupabaseClient {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // Reason: fail loud (Rule 12) — a missing public env var would otherwise produce a
  // confusing runtime auth error deep inside the SDK rather than at the call site.
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY. Set them in .env.local.",
    );
  }

  return createBrowserClient(supabaseUrl, supabaseAnonKey);
}
