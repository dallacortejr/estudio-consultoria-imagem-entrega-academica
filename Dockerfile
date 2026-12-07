FROM node:24-bookworm-slim AS frontend
WORKDIR /src/studio
COPY . .
RUN npm install --global pnpm@11.25.0 \
    && pnpm install --frozen-lockfile \
    && NITRO_PRESET=node-server VITE_HOSTED_DEMO=true VITE_API_URL=/api VITE_DOSSIE_EDITOR_URL=/editor/ pnpm run build
WORKDIR /src/studio/editor
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/playwright
RUN npm ci --no-audit --no-fund \
    && VITE_ATTENDANCE_ONLY=true VITE_ATTENDANCE_API_PATH=/api npm run build \
    && npx playwright install chromium

FROM python:3.12-slim-bookworm
WORKDIR /app
COPY --from=frontend /usr/local/bin/node /usr/local/bin/node
COPY --from=frontend /opt/playwright /opt/playwright
COPY --from=frontend /src/studio/editor /app/editor
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/playwright
RUN apt-get update && apt-get install -y --no-install-recommends libstdc++6 ca-certificates \
    && node /app/editor/node_modules/playwright/cli.js install-deps chromium \
    && rm -rf /var/lib/apt/lists/*
COPY requirements.txt /app/
RUN pip install --no-cache-dir --only-binary=:all: -r requirements.txt
COPY backend /app/backend
COPY academic /app/academic
COPY docs /app/docs
COPY deployment /app/deployment
COPY --from=frontend /src/studio/.output /app/.output
ARG DEMO_SEED_URL
ARG DEMO_SEED_SHA256
RUN DEMO_SEED_URL="$DEMO_SEED_URL" DEMO_SEED_SHA256="$DEMO_SEED_SHA256" python -m deployment.render_demo --cache-seed
CMD ["python", "-m", "deployment.render_demo"]
