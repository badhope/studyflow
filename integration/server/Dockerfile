FROM node:22-alpine
# v0.0.28 代码沙箱运行环境：Python 3 / C / C++ 编译器与 prlimit（JavaScript 使用镜像自带 Node 22）
RUN apk add --no-cache python3 g++ util-linux util-linux-misc
WORKDIR /app
ENV NODE_ENV=production
COPY server/package.json ./server/package.json
RUN cd server && npm install --omit=dev --registry=https://registry.npmmirror.com
COPY server ./server
COPY web ./web
ENV PORT=9705
ENV UPLOAD_DIR=/data/uploads
EXPOSE 9705
CMD ["node", "server/src/index.js"]
