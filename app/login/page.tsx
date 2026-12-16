import { configured } from "../auth/config";
import { redirect } from "next/navigation";
import { currentExecutive } from "../auth/access";

import LoginForm from "./login-form";

export const metadata = { title: "Central Admin | Sign In" };

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await currentExecutive()) redirect("/dashboard");
  return <LoginForm enabled={configured()} />;
}
