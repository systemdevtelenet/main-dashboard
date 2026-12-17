import "server-only";
import { createServerClient, type CookieMethodsServer } from "@supabase/ssr";
import { cookies } from "next/headers";

import { authKey } from "./config";

// Use the same cookie name and flags for requests handled by the proxy and server actions.
export function sessionClient(storage: CookieMethodsServer) {
  return createServerClient(process.env.SUPABASE_URL!, authKey()!, {
    cookieOptions: {
      name: "ctnp-dashboard",
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    },
    cookies: storage,
  });
}

// Only callers in a writable request context may persist refreshed cookies here.
export async function authClient(writable = false) {
  const store = await cookies();
  return sessionClient({
    getAll: () => store.getAll(),
    setAll(changes) {
      // Proxy persists refreshes for read-only page renders.
      if (writable)
        for (const { name, value, options } of changes)
          store.set(name, value, options);
    },
  });
}
