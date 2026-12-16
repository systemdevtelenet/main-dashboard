import { configured } from "./app/auth/config";
import { NextResponse, type NextRequest } from "next/server";
import { sessionClient } from "./app/auth/session";

export async function proxy(request: NextRequest) {
  if (!configured()) return NextResponse.next();
  let response = NextResponse.next({ request });
  const client = sessionClient({
    getAll: () => request.cookies.getAll(),
    setAll(changes, headers) {
      for (const { name, value } of changes) request.cookies.set(name, value);
      response = NextResponse.next({ request });
      for (const { name, value, options } of changes)
        response.cookies.set(name, value, options);
      for (const [key, value] of Object.entries(headers ?? {}))
        response.headers.set(key, value);
    },
  });
  await client.auth.getClaims();
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: [
    "/",
    "/login",
    "/dashboard",
    "/api/dashboard/:path*",
    "/api/ai-insights/:path*",
  ],
};
