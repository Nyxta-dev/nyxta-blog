# Multi-stage build for nyxta-blog (ghcr.io/nyxta-dev/nyxta-blog)
# Runs as non-root UID 1000 and works with readOnlyRootFilesystem: true when DATABASE_URL is set.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
LABEL org.opencontainers.image.source="https://github.com/Nyxta-dev/nyxta-blog" \
      org.opencontainers.image.description="Minimal Swiss-editorial blog and Markdown CMS for nyxta.dev"
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0
WORKDIR /app
RUN apk upgrade --no-cache
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/build ./build
USER 1000:1000
EXPOSE 3000
CMD ["node", "build"]
