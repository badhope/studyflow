# 学习不通 AI 引擎：只需 Node 22 运行时，无第三方依赖、无构建步骤
FROM node:22-alpine

WORKDIR /app
COPY package.json ./
COPY src ./src

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3001
EXPOSE 3001

USER node
CMD ["node", "src/server.js"]