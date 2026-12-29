# Browsers, fonts and system libs pinned to the exact Playwright version => reproducible rendering for visual tests.
FROM mcr.microsoft.com/playwright:v1.66.0-noble
WORKDIR /qe
COPY automation/package*.json ./
RUN npm ci
COPY automation ./
ENV CI=true TEST_ENV=ci
CMD ["npx", "playwright", "test", "--project=api"]
