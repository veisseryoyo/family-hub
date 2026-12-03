FROM node:22-alpine
RUN apk add --no-cache openssl
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --omit=dev
COPY . .
ENV DATA_DIR=/data
VOLUME /data
EXPOSE 8080 8443
CMD ["node", "--no-warnings", "server.js"]
