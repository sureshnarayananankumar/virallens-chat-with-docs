# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --include=dev
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production API_PORT=4000 API_INTERNAL_URL=http://127.0.0.1:4000 DATA_DIR=/data WEB_PORT=3000
COPY --from=build /app /app
VOLUME /data
EXPOSE 3000
CMD ["npm", "start"]
