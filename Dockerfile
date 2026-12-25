# Stage 1: build the React + Vite + Tailwind frontend
FROM node:22-alpine AS client-build
WORKDIR /app/client
COPY client/package.json client/package-lock.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

# Stage 2: lean production runtime (Express serves client/dist + /api + /ws)
FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server/*.js ./
COPY --from=client-build /app/client/dist /app/client/dist
USER node
EXPOSE 3000
CMD ["node", "server.js"]
