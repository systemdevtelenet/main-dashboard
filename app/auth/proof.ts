import { createHmac, timingSafeEqual } from "node:crypto";

export const proofCookie = "ctnp-dashboard-approval";

// Preserve the employee code as text so leading zeros remain significant.
export function matchesPassword(password: string, code: string) {
  if (!code.trim()) return false;
  const submitted = Buffer.from(password);
  const expected = Buffer.from(`CTNP-${code}`);
  return (
    submitted.length === expected.length && timingSafeEqual(submitted, expected)
  );
}

// A session from a different app in the shared Supabase project must not
// bypass the dashboard's password rule. Bind approval to the session and code.
export function sessionProof(sessionId: string, userId: string, code: string) {
  return createHmac("sha256", process.env.SUPABASE_SERVICE_ROLE_KEY!)
    .update(
      JSON.stringify(["ctnp-dashboard-password-v1", sessionId, userId, code]),
    )
    .digest("base64url");
}

// The timing-safe comparison requires equal byte lengths.
export function matchesProof(provided: string, expected: string) {
  const bytes = Buffer.from(provided);
  const target = Buffer.from(expected);
  return bytes.length === target.length && timingSafeEqual(bytes, target);
}
