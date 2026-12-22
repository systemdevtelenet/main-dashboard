# Dashboard CI/CD

The [GitHub Actions workflow](../.github/workflows/ci-cd.yml) verifies pushes to branches, pull requests and manual runs. A successful push to `main` also publishes the tested Linux image to GitHub Container Registry (GHCR). The existing Vercel Git integration deploys the website independently of these checks. This workflow does not gate Vercel deployment.

## Pipeline

```mermaid
flowchart LR
  A[Lint and types] --> C[Docker build]
  B[Unit and integration tests] --> C
  C --> D[Worker and Chrome smoke tests]
  D --> E[Publish to GHCR on main]
```

Lint and tests start in parallel. Both must pass before the build starts. Each build uploads one Linux AMD64 image archive for one day. The smoke test and publish jobs verify the image ID against the build output before using it.

## Verification

The runner uses Node 26.13.0 and the npm lockfile. It checks ESLint, generated Next.js route types, TypeScript and the isolated test suite. Tests run serially to reduce contention during embedded database startup.

The [Dockerfile](../Dockerfile) builds the Next.js application with webpack and removes development dependencies from the runtime image. CI checks worker imports without network access and starts the packaged dashboard against temporary login and analytics fixtures. Browser tests use the runner's Chrome installation. No production settings, live database or Groq key are needed.

To reproduce on Linux with Docker, Node 26.13.0, Chrome and agent-browser 0.41.2 available, run these commands from a clean checkout. The browser test needs ports 3198, 3199 and 5498 free. If Chrome is installed separately, set `AGENT_BROWSER_EXECUTABLE_PATH` to the browser executable.

```sh
npm ci --no-audit --no-fund
npm run lint
node_modules/.bin/next typegen
node_modules/.bin/tsc --noEmit
node --import tsx --test --test-concurrency=1 tests/*.test.mjs tests/*.test.ts
docker build -t main-dashboard:check .
docker run --rm --network none main-dashboard:check node --import tsx -e '
  for (const name of ["db", "sources", "service", "reasoning"]) require("./insights/" + name + ".ts");
'
INSIGHTS_TEST_IMAGE=main-dashboard:check bash tests/insights-browser.sh
```

## Delivery

The first four jobs have read-only repository access. Only the publish job gets `packages: write` and signs in to GHCR using the workflow’s built-in `GITHUB_TOKEN`. Each tag gets up to three attempts with 10 and 30 second delays. The job checks the remote image configuration digest against the tested archive. The repository must allow Actions to publish the package. If a package with this name already exists, grant this repository write access in the package settings.

- Use `ghcr.io/systemdevtelenet/main-dashboard:sha-<full-commit-sha>` to select a particular build. The workflow summary lists the published tag.
- The `main` tag follows a passing build when its commit is still the head of `main`.
- A manual run checks the selected revision without publishing. To retry delivery after the one-day artifact expires, rerun all jobs on the original push workflow.

## Running a release

Use the same image for two separate services. Supply runtime variables from the host's secret manager following the [AI Insights deployment guide](ai-insights.md). Keep the web reader credentials separate from worker credentials. The workflow does not apply SQL migrations, enable AI or provision hosting.

| Service | Container command | Network |
| --- | --- | --- |
| Web | Default image command | Listen on port 3000 behind the HTTPS proxy |
| AI worker | `node --import tsx insights/worker.ts` | No inbound port required |

For rollback, redeploy a previously verified commit image or recorded image digest to both services after checking schema compatibility. The image does not contain database backups.
