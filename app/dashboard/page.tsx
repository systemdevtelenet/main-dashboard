import { redirect } from "next/navigation";
import { currentExecutive } from "../auth/access";
import DashboardClient from "../dashboard-client";
import { manilaDay } from "../data/report";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  // Check access before passing the executive profile and Manila business date to the browser.
  const user = await currentExecutive();
  if (!user) redirect("/login");
  return <DashboardClient user={user} today={manilaDay()} />;
}
