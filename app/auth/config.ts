import "server-only";

// Accept a bare HTTPS origin, with HTTP allowed for local development.
function safeOrigin(value?: string) {
  if (!value || !URL.canParse(value)) return null;
  const url = new URL(value);
  if (
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    return null;
  const local = ["localhost", "127.0.0.1"].includes(url.hostname);
  if (url.protocol === "https:" || (local && url.protocol === "http:"))
    return url.origin;
  return null;
}

// Retain compatibility with projects using the older anonymous key setting.
export function authKey() {
  return (
    process.env.SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.SUPABASE_ANON_KEY?.trim()
  );
}

// Reject missing credentials or a server secret configured as the public auth key.
export function configured() {
  const key = authKey();
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return Boolean(
    safeOrigin(process.env.SUPABASE_URL) &&
    key &&
    secret &&
    key !== secret &&
    !key.startsWith("sb_secret_"),
  );
}
