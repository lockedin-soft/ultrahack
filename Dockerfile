FROM node:22.12-bookworm-slim AS frontend-build

WORKDIR /src
COPY package.json package-lock.json ./
COPY web/package.json web/package.json
RUN npm ci
COPY data/1_dataset_for_teams/grid/Belgium_synthetic_named.geo.json data/1_dataset_for_teams/grid/Belgium_synthetic_named.geo.json
COPY data/ontology/scenario-claims.json data/ontology/scenario-claims.json
COPY web web
ARG VITE_MAP_TILES_URL
ARG VITE_S1_FACTS_PATH
ARG VITE_S1_PROJECTION_ID
RUN npm run typecheck --workspace web && npm run build --workspace web

FROM python:3.12-slim AS runtime

WORKDIR /app
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    FRONTEND_DIR=/app/web/dist

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY alembic.ini ./
COPY backend backend
COPY migrations migrations
COPY data/1_dataset_for_teams/grid/stations.csv data/1_dataset_for_teams/grid/circuits.csv data/1_dataset_for_teams/grid/
COPY data/1_dataset_for_teams/SYN-2027-S1_Winter_storm_icing/logging/Crisis_Logging_SYN-2027-S1.xlsx data/1_dataset_for_teams/SYN-2027-S1_Winter_storm_icing/logging/
COPY --from=frontend-build /src/web/dist web/dist

EXPOSE 8080
CMD ["uvicorn", "backend.app.main:app", "--host", "0.0.0.0", "--port", "8080"]
