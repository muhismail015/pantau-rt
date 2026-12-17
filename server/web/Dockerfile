# Build context: root repo (lihat server/docker-compose.yml).
# Tahap 1: bangun frontend. Tahap 2: nginx sebagai dua pintu masuk + penyaji SPA.
FROM oven/bun:1.3 AS build
WORKDIR /src
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY index.html vite.config.ts tsconfig.json tsconfig.app.json tsconfig.node.json eslint.config.js ./
COPY public ./public
COPY src ./src
RUN bun run build

FROM nginx:1.27-alpine
RUN rm /etc/nginx/conf.d/default.conf
COPY server/web/nginx.conf /etc/nginx/conf.d/pantau.conf
COPY server/web/spa.conf /etc/nginx/snippets/spa.conf
COPY server/web/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /src/dist /usr/share/nginx/html
EXPOSE 8080 8081
