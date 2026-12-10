FROM node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530
WORKDIR /app
RUN npm install --global pnpm@11.25.0 --no-audit --no-fund
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/package.json
COPY apps/admin-web/package.json apps/admin-web/package.json
COPY examples/workbench-client/package.json examples/workbench-client/package.json
COPY sdk/typescript/package.json sdk/typescript/package.json
COPY examples/mini-program/package.json examples/mini-program/package.json
RUN pnpm --filter @authsys/workbench-client install --frozen-lockfile --prod
COPY examples/workbench-client/server.mjs examples/workbench-client/main.mjs examples/workbench-client/
ENV NODE_ENV=production HOST=0.0.0.0 PORT=5180
WORKDIR /app/examples/workbench-client
USER node
EXPOSE 5180
CMD ["node", "main.mjs"]
