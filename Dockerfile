# The DesignHub review app on any host that runs containers. Cloudflare Pages stays the main host; see /docs/self-hosting.
#   docker build -t designhub .
#   docker run -p 8787:8787 --env-file .env designhub

FROM node:22-slim AS build
WORKDIR /repo
RUN corepack enable
# Dependencies first, so a code change doesn't download them again.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
RUN pnpm fetch
COPY . .
RUN pnpm install --offline --frozen-lockfile
# /api/health reports these; pass --build-arg GITHUB_SHA=$(git rev-parse HEAD) to fill them in.
ARG GITHUB_SHA
ARG GITHUB_REF_NAME
RUN pnpm build:review && pnpm --filter @designhub/review build:node

# The runtime image: Node, the built site and one bundled server file. No node_modules, no source.
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8787 DESIGNHUB_MODE=app
LABEL org.opencontainers.image.source=https://github.com/bezdock/designhub \
      org.opencontainers.image.description="DesignHub review app" \
      org.opencontainers.image.licenses=Apache-2.0
COPY --from=build /repo/apps/review/dist ./dist
COPY --from=build /repo/apps/review/dist-node ./dist-node
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "--enable-source-maps", "dist-node/server.mjs"]
