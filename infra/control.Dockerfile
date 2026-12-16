# Control plane: MCP connector, uploads, sign-in, console, serving, render verification.
# Runs TypeScript directly on Node's built-in type stripping (no build step).
FROM node:22-slim
WORKDIR /app
RUN npm install -g pnpm@10.28.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/control/package.json apps/control/
RUN pnpm install --frozen-lockfile --prod --filter @assignlink/control
# Headless Chromium for render verification, pinned by the playwright version in the lockfile,
# with its system libraries and fonts. Same image = same rendering on every check.
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN node apps/control/node_modules/playwright/cli.js install --with-deps --only-shell chromium \
 && rm -rf /var/lib/apt/lists/*
COPY packages packages
COPY apps/control/src apps/control/src
COPY apps/control/runtime apps/control/runtime
COPY apps/control/static apps/control/static
ENV NODE_ENV=production AL_DATA_DIR=/data PORT=8080
EXPOSE 8080
CMD ["node", "--no-warnings=ExperimentalWarning", "apps/control/src/server.ts"]
