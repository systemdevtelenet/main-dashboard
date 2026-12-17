import { configured } from "../auth/config";
import { redirect } from "next/navigation";
import { currentExecutive } from "../auth/access";

import LoginForm from "./login-form";

export const metadata = { title: "Sign In" };

export const dynamic = "force-dynamic";

// Redirect approved sessions and disable the form when server settings are incomplete.
export default async function LoginPage() {
  if (await currentExecutive()) redirect("/dashboard");
  return <LoginForm enabled={configured()} />;
}
