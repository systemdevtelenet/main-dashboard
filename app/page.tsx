import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { proofCookie } from "./auth/proof";

export const dynamic = "force-dynamic";

// Route by cookie presence only. The destination verifies the session and role.
export default async function Home() {
  redirect((await cookies()).has(proofCookie) ? "/dashboard" : "/login");
}
