import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

/**
 * Server-side Supabase client for ReelSheel (App Router, `@supabase/ssr`).
 *
 * Reads and writes the session through Next's request cookie store so server components,
 * route handlers, and middleware share one authenticated session. Uses the anon key (RLS
 * still applies); the service-role key is reserved for Trigger tasks / generation writes
 * (reference/integrations.md) and is never used here.
 *
 * `cookies()` is async in Next 15, so this factory is async too. The `setAll` writes are
 * wrapped in a try/catch because cookie mutation is only permitted from Server Actions and
 * Route Handlers — calling from a plain Server Component throws, which `@supabase/ssr`
 * tolerates as long as middleware refreshes the session.
 *
 * @returns A cookie-bound server Supabase client.
 *
 * @example
 *   const supabaseServerClient = await createSupabaseServerClient();
 *   const { data: { user } } = await supabaseServerClient.auth.getUser();
 */
export async function createSupabaseServerClient(): Promise<SupabaseClient> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // Reason: fail loud (Rule 12) rather than emit opaque SDK errors at runtime.
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY. Set them in .env.local.",
    );
  }

  const cookieStore = await cookies();

  return createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Reason: Server Components cannot mutate cookies; middleware handles session
          // refresh, so swallowing here is the documented @supabase/ssr pattern.
        }
      },
    },
  });
}
