import { currentExecutive } from "../../../auth/access";
import { hash } from "../../../../insights/engine";
import { postgres, type Store } from "../../../../insights/db";
import { localReader } from "../../../../insights/local-path";
import { serve } from "../../../../insights/api";

import { serverDatabase } from "../../../data/client";
import { manualReview } from "../../../../insights/on-demand";

export const maxDuration = 120;
const analyze = manualReview(serverDatabase);

// Reuse the configured reader pool across requests. Development can use the worker's local socket.
let pool: Store | undefined;
function database() {
  const url = process.env.INSIGHTS_READ_URL;
  if (url) return (pool ??= postgres(url));
  const dir = localReader();
  return dir ? (pool ??= postgres({ socketDirectory: dir })) : null;
}
async function handle(
  request: Request,
  context: { params: Promise<{ path?: string[] }> },
) {
  const { path = [] } = await context.params;
  // The shared route handler authenticates before opening storage and receives a hashed audit identifier.
  return serve(
    request,
    path,
    async () => {
      const executive = await currentExecutive();
      return executive ? hash([executive.name, executive.position]) : null;
    },
    database,
    process.env.INSIGHTS_AI_ENABLED === "true" &&
      process.env.GROQ_API_KEY?.trim() &&
      process.env.INSIGHTS_LOCAL_MODEL?.trim() &&
      !process.env.INSIGHTS_DATABASE_URL
      ? analyze
      : undefined,
  );
}
export { handle as GET, handle as POST };
