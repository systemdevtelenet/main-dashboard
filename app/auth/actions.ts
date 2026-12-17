"use server";
import { configured } from "./config";
import { redirect } from "next/navigation";
import { authClient } from "./session";
import { cookies } from "next/headers";
import { matchesPassword, sessionProof } from "./proof";
import { executiveFor, proofCookie } from "./access";

const unavailable =
  "Sign-in is unavailable. Please contact your administrator.";

export async function signIn(email: string, password: string) {
  if (!configured()) return unavailable;
  if (
    typeof email !== "string" ||
    typeof password !== "string" ||
    !email.trim() ||
    !password ||
    email.length > 320 ||
    password.length > 4096
  )
    return "Enter your email and password.";
  // Discard any previous approval before attempting a new sign-in.
  const store = await cookies();
  store.delete(proofCookie);
  const client = await authClient(true);
  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error?.status === 429)
    return "Too many attempts. Please try again later.";
  if (error || !data.user)
    return "Unable to sign in. Check your email and password.";
  // Confirm the directory entry and session identity before issuing dashboard approval.
  const executive = await executiveFor(data.user);
  const { data: claims } = await client.auth.getClaims();
  const sessionId = claims?.claims.session_id;
  if (
    !executive ||
    !sessionId ||
    claims.claims.sub !== data.user.id ||
    !matchesPassword(password, executive.code)
  ) {
    await client.auth.signOut({ scope: "local" });
    return "Unable to sign in. Check your email and password.";
  }
  // Bind approval to the verified session and keep the proof inaccessible to browser scripts.
  store.set(
    proofCookie,
    sessionProof(sessionId, data.user.id, executive.code),
    {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
    },
  );
  return null;
}

export async function logout() {
  // Clear dashboard approval even when the external auth client is unavailable.
  (await cookies()).delete(proofCookie);

  if (configured()) {
    const client = await authClient(true);
    await client.auth.signOut({ scope: "local" });
  }
  redirect("/login");
}
