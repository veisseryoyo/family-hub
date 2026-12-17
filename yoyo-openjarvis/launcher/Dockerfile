FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8
WORKDIR /app
COPY server.mjs icon.png ./
USER node
ENV PORT=8080
CMD ["node", "server.mjs"]
