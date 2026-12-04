FROM node:22-alpine
RUN apk add --no-cache openssl su-exec
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --omit=dev
COPY . .
ENV DATA_DIR=/data
RUN chmod +x /app/docker-entrypoint.sh
VOLUME /data
EXPOSE 8080 8443
ENTRYPOINT ["/app/docker-entrypoint.sh"]
CMD ["node", "--no-warnings", "server.js"]
