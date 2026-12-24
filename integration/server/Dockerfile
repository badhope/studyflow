FROM node:22-alpine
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
