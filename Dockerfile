# Use the same Node release for the build, web process and background worker.
FROM node:26.13.0-bookworm-slim@sha256:add5c17c14752c54d2f3d519ec46a3815684d41c33f198bcb09fb998f7dcbf68 AS base
WORKDIR /dashboard
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build -- --webpack && rm -r .next/cache
RUN npm prune --omit=dev --no-audit --no-fund

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /dashboard/node_modules ./node_modules
COPY --from=build --chown=node:node /dashboard/.next ./.next
COPY public ./public
COPY package.json tsconfig.json ./
# The independent production worker shares these report helpers with the web app.
COPY insights ./insights
COPY app/data/report.ts app/data/source.ts ./app/data/
USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start"]
