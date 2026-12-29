
# Keep the Playwright version aligned with the automation package.
FROM mcr.microsoft.com/playwright:v1.66.0-noble

WORKDIR /qe

# Install Python for backend production-safety tests.
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-venv \
    && rm -rf /var/lib/apt/lists/*

# Install Playwright dependencies.
COPY automation/package*.json ./
RUN npm ci

# Install backend dependencies in an isolated Python environment.
COPY apps/banking-backend/requirements.txt /tmp/backend-requirements.txt

RUN python3 -m venv /opt/backend-venv \
    && /opt/backend-venv/bin/pip install --no-cache-dir -r /tmp/backend-requirements.txt

# Make python3 and uvicorn available to spawned test processes.
ENV PATH="/opt/backend-venv/bin:${PATH}"

# Copy automation source.
COPY automation ./

# The production safety test expects this relative path:
# From /qe, ../apps/banking-backend resolves to /apps/banking-backend.
COPY apps/banking-backend /apps/banking-backend

ENV CI=true TEST_ENV=ci

CMD ["npx", "playwright", "test", "--project=api"]
