FROM node:24-slim

WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/mobile/package.json apps/mobile/

RUN npm ci

COPY packages/shared packages/shared
COPY apps/server apps/server
COPY apps/mobile apps/mobile

RUN npm run build:shared && npm run build:server && npm run build:web

ENV NODE_ENV=production
ENV PORT=4000
ENV SYNCFLIX_WEB_DIST=/app/apps/mobile/dist

EXPOSE 4000

CMD ["node", "apps/server/dist/index.js"]
