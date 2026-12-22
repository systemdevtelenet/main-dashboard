import { configured } from "./app/auth/config";
import { NextResponse, type NextRequest } from "next/server";
import { sessionClient } from "./app/auth/session";

// Refresh session cookies here. Protected pages and API handlers check executive access separately.
export async function proxy(request: NextRequest) {
  if (!configured()) return NextResponse.next();
  let response = NextResponse.next({ request });
  const client = sessionClient({
    getAll: () => request.cookies.getAll(),
    setAll(changes, headers) {
      // Make refreshed cookies available both to this request and to the next browser request.
      for (const { name, value } of changes) request.cookies.set(name, value);
      response = NextResponse.next({ request });
      for (const { name, value, options } of changes)
        response.cookies.set(name, value, options);
      for (const [key, value] of Object.entries(headers ?? {}))
        response.headers.set(key, value);
    },
  });
  // Refresh expiring cookies only. Never use session data for authorization.
  // currentExecutive verifies the token and current user on every protected read.
  await client.auth.getSession();
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

// Limit session processing to the sign-in, dashboard and reporting routes.
export const config = {
  matcher: [
    "/login",
    "/dashboard",
    "/api/dashboard/:path*",
    "/api/ai-insights/:path*",
  ],
};
