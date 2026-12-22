import type { User } from "@supabase/supabase-js";

// Photo metadata is display-only. The verified employee record takes precedence.
export function avatarSources(
  employeePhoto: string | null,
  user: Pick<User, "id" | "user_metadata" | "identities">,
  origin: string,
) {
  const sources = new Set<string>();
  function add(value: unknown) {
    if (typeof value !== "string" || !URL.canParse(value)) return;
    const url = new URL(value);
    if (url.username || url.password) return;
    if (url.protocol === "https:" || (url.protocol === "http:" && url.origin === origin))
      sources.add(url.href);
  }
  add(employeePhoto);
  for (const metadata of [
    user.user_metadata,
    ...(user.identities ?? []).map((identity) => identity.identity_data),
  ]) {
    for (const key of ["avatar_url", "picture", "avatar", "photo"])
      add(metadata?.[key]);
  }
  // QA profile uploads use the authenticated subject as their object name.
  add(new URL(`/storage/v1/object/public/avatar/${encodeURIComponent(user.id)}.jpg`, origin).href);
  return [...sources];
}
