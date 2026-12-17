import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { lstatSync } from "node:fs";

// Isolate development worktrees and Supabase projects, outside Next's tree.
export function localDirectory() {
  const id = createHash("sha256")
    .update(JSON.stringify([process.cwd(), process.env.SUPABASE_URL]))
    .digest("hex")
    .slice(0, 16);
  return join(homedir(), ".ctnp-insights-" + id);
}
// Check the directory itself for ownership and group or public permissions before trusting its socket.
export function privateDirectory(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  return (
    stat?.isDirectory() &&
    stat.uid === process.getuid?.() &&
    (stat.mode & 0o077) === 0
  );
}
export const socketName = ".s.PGSQL.5432";
// Only a development web process may discover the local worker through this path.
export function localReader() {
  if (process.env.NODE_ENV !== "development" || !process.env.SUPABASE_URL)
    return;
  const dir = localDirectory();
  if (
    privateDirectory(dir) &&
    lstatSync(join(dir, socketName), { throwIfNoEntry: false })?.isSocket()
  )
    return dir;
}
