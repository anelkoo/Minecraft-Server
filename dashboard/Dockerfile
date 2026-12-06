FROM node:24-alpine
RUN apk add --no-cache tar
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY public ./public
EXPOSE 8080
CMD ["node", "src/server.ts"]
