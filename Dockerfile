# prompt-bench — single-image deployment (web UI + harness + CLI)
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/harness/package.json packages/harness/
COPY packages/sandbox/package.json packages/sandbox/
COPY packages/cli/package.json packages/cli/
COPY apps/web/package.json apps/web/
RUN npm ci || npm install

COPY . .
RUN npm run build && npm run build:web

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/packages ./packages
COPY --from=build /app/apps/web/.next ./apps/web/.next
COPY --from=build /app/apps/web/package.json ./apps/web/package.json
COPY --from=build /app/apps/web/next.config.mjs ./apps/web/next.config.mjs
COPY --from=build /app/apps/web/public ./apps/web/public
COPY --from=build /app/benchmarks ./benchmarks
RUN mkdir -p /data
EXPOSE 3000
CMD ["sh", "-c", "cd /app/apps/web && npx next start -p 3000"]
