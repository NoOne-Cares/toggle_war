FROM node:24-alpine
WORKDIR /app
COPY starter/package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY tenant-kit/express/src ./tenant-kit/express/src
COPY starter/app ./starter/app
RUN mkdir /data && chown node /data
USER node
EXPOSE 3000
CMD ["node", "starter/app/server.ts"]
