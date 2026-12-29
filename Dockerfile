# Imagen de producción para VPS (Node 24 ejecuta TypeScript directamente)
FROM node:24-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY prisma ./prisma
COPY prisma.config.ts ./
RUN node node_modules/prisma/build/index.js generate

COPY tsconfig.json ./
COPY src ./src

ENV NODE_ENV=production
EXPOSE 8081

# Aplica migraciones pendientes y arranca la API
CMD ["sh", "-c", "node node_modules/prisma/build/index.js migrate deploy && node src/main.ts"]
