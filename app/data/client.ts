import "server-only";
import { createClient } from "@supabase/supabase-js";
export function serverDatabase() {
  return createClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      global: {
        fetch: (url, init) =>
          fetch(url, { ...init, cache: "no-store", redirect: "error" }),
      },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    },
  );
}
