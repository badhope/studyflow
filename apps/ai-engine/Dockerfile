# 学习不通 AI 引擎：Node 22 运行时，仅一个纯 JS 的 SSE 解析依赖、无构建步骤
FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm install --omit=dev --registry=https://registry.npmmirror.com && npm cache clean --force
COPY src ./src

ENV HOST=0.0.0.0
ENV PORT=3001
EXPOSE 3001

USER node
CMD ["node", "src/server.js"]