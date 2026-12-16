import { redirect } from "next/navigation";
import { currentExecutive } from "./auth/access";

export const dynamic = "force-dynamic";

export default async function Home() {
  redirect((await currentExecutive()) ? "/dashboard" : "/login");
}
