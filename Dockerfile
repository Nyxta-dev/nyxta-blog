# Multi-stage build for nyxta-blog (ghcr.io/nyxta-dev/nyxta-blog)
# Runs as non-root UID 1000 and works with readOnlyRootFilesystem: true when DATABASE_URL is set.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:22-alpine
LABEL org.opencontainers.image.source="https://github.com/Nyxta-dev/nyxta-blog" \
      org.opencontainers.image.description="Minimal Swiss-editorial blog and Markdown CMS for nyxta.dev"
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0
WORKDIR /app
# Patch OS packages and remove bundled package managers (npm/yarn/corepack) not needed at runtime.
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules /opt/yarn* \
           /usr/local/bin/npm /usr/local/bin/npx \
           /usr/local/bin/yarn /usr/local/bin/yarnpkg \
           /usr/local/bin/corepack
COPY --from=prod-deps /app/package.json ./
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/build ./build
USER 1000:1000
EXPOSE 3000
CMD ["node", "build"]
