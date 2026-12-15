# Control plane: MCP connector endpoint + project status.
# Runs TypeScript directly on Node's built-in type stripping (no build step).
FROM node:22-slim
WORKDIR /app
RUN npm install -g pnpm@10.28.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/control/package.json apps/control/
RUN pnpm install --frozen-lockfile --prod --filter @assignlink/control
COPY packages packages
COPY apps/control/src apps/control/src
ENV NODE_ENV=production AL_DATA_DIR=/data PORT=8080
EXPOSE 8080
CMD ["node", "--no-warnings=ExperimentalWarning", "apps/control/src/server.ts"]
