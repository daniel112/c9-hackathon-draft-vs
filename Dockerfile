# Draft VS booth as a static site. Builds from the committed generated/stats.json, positions.json
# and icons, so no GRID data repo and no `npm run stats` are needed.
#
#   docker build -t draft-vs .
#   docker run --rm -p 8080:80 draft-vs        → http://localhost:8080
#
# Solo queue draft (optional): pass the published data site at build time, e.g.
#   docker build --build-arg VITE_SOLOQ_URL=https://<project>-data.web.app -t draft-vs .
#
# Don't host this image on a public URL: it serves GRID-derived stats (see CLAUDE.md → Data license rules).

FROM node:24-alpine AS build
WORKDIR /app
# Install first, from the manifests only, so code changes don't reinstall dependencies.
COPY package.json package-lock.json ./
COPY apps/booth/package.json apps/booth/
COPY packages/shared/package.json packages/shared/
COPY packages/pipeline/package.json packages/pipeline/
RUN npm ci --no-audit --no-fund
COPY . .
ARG VITE_SOLOQ_URL=""
ARG VITE_SOLOQ_REGION="na1"
ENV VITE_SOLOQ_URL=$VITE_SOLOQ_URL VITE_SOLOQ_REGION=$VITE_SOLOQ_REGION
RUN test -f generated/stats.json || (echo "generated/stats.json is missing" && exit 1)
RUN npm run build

FROM nginx:1.29-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/booth/dist /usr/share/nginx/html
EXPOSE 80
