FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY chartsafe.yml ./
USER node
EXPOSE 8787 8788
CMD ["node", "src/cli.ts", "serve"]
