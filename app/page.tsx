import { redirect } from "next/navigation";
import { currentExecutive } from "./auth/access";

export const dynamic = "force-dynamic";

// Resolve the landing route from the current request's dashboard approval.
export default async function Home() {
  redirect((await currentExecutive()) ? "/dashboard" : "/login");
  }
