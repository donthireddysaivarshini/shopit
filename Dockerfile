# One image, three commands:
#   web      node server.js            (default)
#   worker   npm run worker
#   migrate  npx prisma migrate deploy
FROM node:22-alpine AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
RUN apk add --no-cache libc6-compat

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Fixed into the browser code when the image is built, so it needs one image per environment.
ARG NEXT_PUBLIC_ROOT_DOMAIN
ENV NEXT_PUBLIC_ROOT_DOMAIN=$NEXT_PUBLIC_ROOT_DOMAIN
# Names this version, and lets forms in open browser tabs work after a release. Same key for every image.
ARG DEPLOYMENT_VERSION=dev
ENV DEPLOYMENT_VERSION=$DEPLOYMENT_VERSION
ARG NEXT_SERVER_ACTIONS_ENCRYPTION_KEY
ENV NEXT_SERVER_ACTIONS_ENCRYPTION_KEY=$NEXT_SERVER_ACTIONS_ENCRYPTION_KEY
# Not a real database: nothing connects during the build.
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
RUN test -n "$NEXT_PUBLIC_ROOT_DOMAIN" || (echo "Pass --build-arg NEXT_PUBLIC_ROOT_DOMAIN=..." && exit 1)
RUN npx prisma generate && npm run build

FROM base AS runner
ENV NODE_ENV=production
RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 nextjs
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
# Needed by the worker (tsx, path aliases) and by the migration command.
COPY --from=builder /app/src ./src
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/package.json /app/tsconfig.json /app/prisma.config.ts ./

USER nextjs
EXPOSE 3000
ENV PORT=3000 HOSTNAME=0.0.0.0
CMD ["node", "server.js"]
