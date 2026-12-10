FROM node:22.12-bookworm-slim AS frontend-build

WORKDIR /src
COPY package.json package-lock.json ./
COPY web/package.json web/package.json
RUN npm ci
COPY data/1_dataset_for_teams/grid/Belgium_synthetic_named.geo.json data/1_dataset_for_teams/grid/Belgium_synthetic_named.geo.json
COPY data/ontology/scenario-claims.json data/ontology/scenario-claims.json
COPY web web
ARG VITE_MAP_TILES_URL
ARG FRONTEND_BASE=/
RUN npm run typecheck --workspace web && npm run build --workspace web -- --base "$FRONTEND_BASE"

FROM python:3.12-slim AS app-runtime

WORKDIR /app
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    FRONTEND_DIR=/app/web/dist

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY alembic.ini ./
COPY backend backend
COPY migrations migrations
COPY --from=frontend-build /src/web/dist web/dist

EXPOSE 8080

FROM app-runtime AS demo
COPY deploy/demo/server.py backend/app/demo.py
CMD ["uvicorn", "backend.app.demo:app", "--host", "0.0.0.0", "--port", "8080"]

FROM app-runtime AS runtime
CMD ["uvicorn", "backend.app.main:app", "--host", "0.0.0.0", "--port", "8080"]
