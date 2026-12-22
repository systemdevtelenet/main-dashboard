import "server-only";
import { cookies } from "next/headers";
import { matchesProof, sessionProof } from "./proof";
import { configured } from "./config";
import { serverDatabase } from "../data/client";
import type { User } from "@supabase/supabase-js";
import { authClient } from "./session";

import { avatarSources } from "./avatar";
import { lookupExecutive } from "./directory";

// Only pass a user verified by Supabase Auth. Never read position from user metadata.
export async function executiveFor(user: User | null) {
  const email = user?.email?.trim().toLowerCase();
  if (!user?.email_confirmed_at || !email || user.is_anonymous) return null;

  const directory = serverDatabase();
  return lookupExecutive(directory, email);
}

export const proofCookie = "ctnp-dashboard-approval";

// Each protected read verifies the session, directory eligibility and dashboard approval.
export async function currentExecutive() {
  if (!configured()) return null;
  const proof = (await cookies()).get(proofCookie)?.value;
  if (!proof) return null;
  const client = await authClient();
  const { data: claims } = await client.auth.getClaims();
  const sessionId = claims?.claims.session_id;
  if (!sessionId) return null;
  // Match the server-confirmed user to the subject of the current session.
  const { data, error } = await client.auth.getUser();
  if (error || data.user.id !== claims.claims.sub) return null;
  // Recheck the directory so role, status and employee code changes affect existing sessions.
  const executive = await executiveFor(data.user);
  if (
    !executive ||
    !matchesProof(proof, sessionProof(sessionId, data.user.id, executive.code))
  )
    return null;
  return {
    ...executive.profile,
    avatars: avatarSources(executive.avatarUrl, data.user, process.env.SUPABASE_URL!),
  };
}
