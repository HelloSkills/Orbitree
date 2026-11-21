FROM node:24-bookworm-slim
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

RUN mkdir -p /app/data && chown node:node /app/data
COPY src ./src
USER node

EXPOSE 3001
CMD ["node", "src/server.js"]
