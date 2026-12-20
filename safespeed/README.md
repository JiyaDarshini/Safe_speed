# SafeSpeed Intelligence

Live road-safety assistant. It warns the driver to slow down near schools, hospitals, markets, villages, cross-road junctions and recorded crash black spots.

## Structure
- `server.js` Express backend: caches OpenStreetMap (Overpass) data, serves zones, stores crash data and trip history in `data/` (JSON files).
- `public/` PWA frontend (installable, works with GPS, voice, vibration, screen wake lock).
- `data/sample-crashes.csv` sample crash file. Format: `lat,lon,crashes,deaths`.

## Run
```
npm install
npm start        # http://localhost:3000
```
Docker: `docker build -t safespeed . && docker run -p 3000:3000 -v safespeed-data:/app/data safespeed`

## API
- `GET /api/zones?lat&lon` zones + road geometry within 2.5 km, merged with crash data
- `GET/POST /api/crashes` list, or replace with a CSV body (`x-admin-key` if `ADMIN_KEY` is set)
- `GET/POST/DELETE /api/trips` per-device trip history (`x-device` header)
- `GET /api/health`

## Important
- Phone GPS needs **HTTPS** (localhost is exempt). Deploy on Render / Railway / a VPS with TLS, or test with `cloudflared tunnel --url http://localhost:3000`.
- Overpass is a free shared service: the server caches each ~1 km tile for 6 hours. For heavy use, self-host Overpass via `OVERPASS_URLS`.
- Trip history has no login (device id only). Add real auth before public launch.
- Sample crash data is illustrative, not official. Use real data (e.g. state police / MoRTH) for production.
- Do not touch the phone while driving. Mount it and use voice alerts.
