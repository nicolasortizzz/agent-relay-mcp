FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8787
ENV STORE=sqlite
ENV SQLITE_PATH=/data/relay.sqlite
EXPOSE 8787
VOLUME ["/data"]
CMD ["node", "dist/index.js"]
