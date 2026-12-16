import "server-only";
import { createServerClient, type CookieMethodsServer } from "@supabase/ssr";
import { cookies } from "next/headers";

import { authKey } from "./config";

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
