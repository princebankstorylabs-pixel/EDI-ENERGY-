FROM node:20-slim AS fe
WORKDIR /fe
COPY frontend/package.json .
RUN npm install
COPY frontend .
# optional: a VITE_MAPTILER_KEY set in Render > Environment replaces the key written in SolarMap.js
ARG VITE_MAPTILER_KEY
ARG VITE_GOOGLE_MAPS_KEY
RUN npm run build

FROM python:3.12-slim
WORKDIR /app
COPY backend/requirements.txt backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt
COPY backend backend
COPY --from=fe /fe/dist frontend/dist
ENV PORT=8000
# set SEED_DEMO=1 only if you want the fictional sample villages
ENV SEED_DEMO=0
# load the bundled Census 2011 records (reloaded automatically after every redeploy)
ENV LOAD_CENSUS=1
CMD uvicorn backend.app.main:app --host 0.0.0.0 --port ${PORT}
