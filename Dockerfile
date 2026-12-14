FROM node:22-slim AS builder
WORKDIR /app
COPY . .
RUN rm -rf node_modules dist && npm install --include=dev --legacy-peer-deps && NODE_OPTIONS="--max-old-space-size=384" npm run build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV NODE_OPTIONS="--max-old-space-size=384"
COPY package*.json ./
RUN npm install --omit=dev --legacy-peer-deps
COPY --from=builder /app/dist ./dist
COPY server.ts tsconfig.json ./
COPY server ./server
COPY shared ./shared
RUN mkdir -p /app/data/uploads /app/data/games
EXPOSE 3000
CMD ["node", "server.ts"]
