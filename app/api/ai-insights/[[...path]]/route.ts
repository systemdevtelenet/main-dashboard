import { currentExecutive } from "../../../auth/access";
import { hash } from "../../../../insights/engine";
import { postgres, type Store } from "../../../../insights/db";
import { localReader } from "../../../../insights/local-path";
import { serve } from "../../../../insights/api";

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
  return serve(
    request,
    path,
    async () => {
      const executive = await currentExecutive();
      return executive ? hash([executive.name, executive.position]) : null;
    },
    database,
  );
}
export { handle as GET, handle as POST };
