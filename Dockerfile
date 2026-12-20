# ============================================================
# Stage 1: Build React + Vite frontend
# ============================================================
FROM node:22-slim AS frontend-builder

WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json* ./
RUN npm ci || npm install
COPY frontend/ ./
RUN npm run build

# ============================================================
# Stage 2: Python 3.11 + FastAPI + Playwright Chromium (24/7)
# ============================================================
FROM python:3.11-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    ANONYMIZED_TELEMETRY=false \
    HOST=0.0.0.0 \
    PORT=8000 \
    STATIC_DIR=/app/frontend/dist \
    OBSIDIAN_VAULT_PATH=/vault \
    SKILLS_DIR=/app/skills \
    MCP_CONFIG_PATH=/app/mcp_config.json

WORKDIR /app

# Install system utilities + libatomic1 (required by Playwright driver) + Node.js (optional for stdio npx MCP servers)
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    ca-certificates \
    gnupg \
    tini \
    libatomic1 \
    && curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && rm -rf /var/lib/apt/lists/*

# Install Python backend dependencies
COPY backend/requirements.txt /app/backend/requirements.txt
RUN pip install --upgrade pip \
    && pip install -r /app/backend/requirements.txt \
    && playwright install --with-deps chromium \
    && rm -rf /var/lib/apt/lists/*

# Copy backend code, default skills, and compiled frontend
COPY backend /app/backend
COPY skills /app/skills
COPY mcp_config.example.json /app/mcp_config.example.json
COPY --from=frontend-builder /build/frontend/dist /app/frontend/dist

# Ensure mount directories exist
RUN mkdir -p /vault /app/skills

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=10s --start-period=25s --retries=3 \
    CMD curl -fsS "http://127.0.0.1:${PORT:-8000}/api/health" || exit 1

# Use tini as PID 1 so Chromium child processes are properly reaped (zero zombies 24/7)
# Uses $PORT automatically so platforms like Render, Railway, and Fly.io work out of the box
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["sh", "-c", "uvicorn backend.app.main:app --host 0.0.0.0 --port ${PORT:-8000} --workers 1"]
