FROM node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS base
WORKDIR /app
RUN npm install --global pnpm@11.25.0 --no-audit --no-fund
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/package.json
COPY apps/admin-web/package.json apps/admin-web/package.json
COPY examples/workbench-client/package.json examples/workbench-client/package.json
COPY sdk/typescript/package.json sdk/typescript/package.json
COPY examples/mini-program/package.json examples/mini-program/package.json

FROM base AS build
RUN pnpm --filter @authsys/server --filter @authsys/admin-web install --frozen-lockfile
COPY apps/server/ apps/server/
COPY apps/admin-web/ apps/admin-web/
RUN pnpm --filter @authsys/server build && pnpm --filter @authsys/admin-web build

FROM base AS server-deps
# Keep the Prisma CLI/toolchain for first-install migration and verification.
# The test workspace is excluded and the frontend is not linked in this stage.
# pnpm also installs root-level tooling from the locked workspace.
RUN pnpm --filter @authsys/server install --frozen-lockfile

FROM server-deps AS runtime
ENV NODE_ENV=production \
    PORT=3100 \
    HOST=0.0.0.0 \
    ADMIN_WEB_ROOT=/app/apps/admin-web/dist \
    API_DOCS_ENABLED=false
COPY --from=build /app/apps/server/dist /app/apps/server/dist
COPY --from=build /app/apps/server/src/prisma/contract.prisma /app/apps/server/src/prisma/contract.prisma
COPY --from=build /app/apps/server/src/prisma/contract.json /app/apps/server/src/prisma/contract.json
COPY --from=build /app/apps/server/prisma.config.ts /app/apps/server/prisma.config.ts
COPY --from=build /app/apps/server/migrations /app/apps/server/migrations
COPY --from=build /app/apps/admin-web/dist /app/apps/admin-web/dist
WORKDIR /app/apps/server
USER node
EXPOSE 3100
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(async r=>{if(!r.ok||(await r.json()).code!==0)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
