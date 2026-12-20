import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000, ADMIN = process.env.ADMIN_KEY || "";
const DATA = path.join(__dirname, "data");
fs.mkdirSync(DATA, { recursive: true });
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8")); } catch { return d; } };
const wr = (f, o) => fs.writeFileSync(path.join(DATA, f), JSON.stringify(o));

const TY = {
  school:   { n: "School zone", icon: "🏫", lim: 30, risk: 92, r: 150, msg: "School nearby. Children may cross." },
  hospital: { n: "Hospital", icon: "🏥", lim: 30, risk: 70, r: 120, msg: "Hospital zone. Ambulances and pedestrians." },
  market:   { n: "Market", icon: "🏘", lim: 40, risk: 75, r: 150, msg: "Market area. Pedestrians and two-wheelers." },
  village:  { n: "Village stretch", icon: "🏠", lim: 40, risk: 70, r: 250, msg: "Village frontage. People and animals on the road." },
  junction: { n: "Cross-road junction", icon: "✖", lim: 40, risk: 85, r: 90, msg: "Cross path. Vehicles may enter suddenly." },
  spot:     { n: "Accident black spot", icon: "⚠", lim: 60, risk: 80, r: 150, msg: "Crash cluster recorded here." },
};
const EP = (process.env.OVERPASS_URLS || "https://overpass-api.de/api/interpreter,https://overpass.kumi.systems/api/interpreter").split(",");
const R = 6371000, rad = x => x * Math.PI / 180;
const hav = (a, b, c, e) => { const dl = rad(c - a), dn = rad(e - b), h = Math.sin(dl / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
const dedupe = a => { const o = []; for (const z of a) if (!o.some(y => y.type === z.type && hav(y.lat, y.lon, z.lat, z.lon) < 60)) o.push(z); return o; };

async function overpass(q) {
  for (const u of EP) {
    try {
      const r = await fetch(u, { method: "POST", body: "data=" + encodeURIComponent(q), headers: { "Content-Type": "application/x-www-form-urlencoded" }, signal: AbortSignal.timeout(30000) });
      if (r.ok) return await r.json();
    } catch {}
  }
  throw new Error("overpass unreachable");
}

function parseOsm(j) {
  const N = {}, W = [], zones = [];
  for (const e of j.elements) {
    if (e.type === "node" && !e.tags) N[e.id] = [e.lat, e.lon];
    else if (e.type === "way" && e.tags?.highway) W.push(e);
    else if (e.tags) {
      const la = e.lat ?? e.center?.lat, lo = e.lon ?? e.center?.lon;
      if (la == null) continue;
      const t = e.tags, k = t.amenity === "hospital" ? "hospital" : t.amenity === "marketplace" ? "market" : t.place ? "village" : "school";
      zones.push({ ...TY[k], lat: la, lon: lo, label: t.name || TY[k].n, type: k });
    }
  }
  const cnt = {}, roads = [];
  for (const w of W) {
    const pts = w.nodes.map(n => N[n]).filter(Boolean).map(p => [+p[0].toFixed(5), +p[1].toFixed(5)]);
    if (pts.length > 1) roads.push({ pts, hw: w.tags.highway });
    for (const n of new Set(w.nodes)) (cnt[n] = cnt[n] || new Set()).add(w.id);
  }
  for (const n in cnt) if (cnt[n].size >= 2 && N[n]) zones.push({ ...TY.junction, lat: N[n][0], lon: N[n][1], label: "Cross-road junction", type: "junction" });
  return { zones, roads };
}

const cache = new Map(), TTL = 6 * 3600e3;
async function osmTile(lat, lon) {
  const la = +lat.toFixed(2), lo = +lon.toFixed(2), key = la + "," + lo, hit = cache.get(key);
  if (hit && Date.now() - hit.t < TTL) return hit.d;
  const a = `(around:2500,${la},${lo})`;
  const q = `[out:json][timeout:25];(nwr${a}[amenity~"^(school|college|kindergarten|hospital|marketplace)$"];nwr${a}[place~"^(village|hamlet)$"];);out center tags 150;way${a}[highway~"^(motorway|trunk|primary|secondary|tertiary)$"]->.w;.w out body;.w >;out skel qt;`;
  const d = parseOsm(await overpass(q));
  cache.set(key, { t: Date.now(), d });
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  return d;
}

const crashZone = c => ({ ...TY.spot, lat: c.lat, lon: c.lon, label: "Accident black spot", type: "spot", risk: Math.min(98, 60 + (c.deaths || 0) * 8), msg: `${c.crashes || "Several"} crashes, ${c.deaths || 0} deaths recorded here.` });
function parseCsv(txt) {
  const out = [];
  for (const l of String(txt).split(/\r?\n/)) {
    const a = l.split(",").map(Number);
    if (a.length >= 2 && isFinite(a[0]) && isFinite(a[1]) && Math.abs(a[0]) <= 90 && Math.abs(a[1]) <= 180) out.push({ lat: a[0], lon: a[1], crashes: a[2] || 0, deaths: a[3] || 0 });
  }
  return out;
}
const needAdmin = (req, res, next) => (!ADMIN || req.get("x-admin-key") === ADMIN) ? next() : res.status(401).json({ error: "Admin key required" });
const dev = req => String(req.get("x-device") || "anon").slice(0, 64);

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.text({ type: ["text/csv", "text/plain"], limit: "5mb" }));

app.get("/api/health", (_, res) => res.json({ ok: true, cached: cache.size }));

app.get("/api/zones", async (req, res) => {
  const lat = +req.query.lat, lon = +req.query.lon;
  if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return res.status(400).json({ error: "lat/lon required" });
  try {
    const osm = await osmTile(lat, lon);
    const near = rd("crashes.json", []).filter(c => hav(lat, lon, c.lat, c.lon) < 4000);
    res.json({ zones: dedupe([...osm.zones, ...near.map(crashZone)]), roads: osm.roads, crashCount: near.length });
  } catch { res.status(502).json({ error: "Map data service unavailable. Try again." }); }
});

app.get("/api/crashes", (_, res) => res.json(rd("crashes.json", [])));
app.post("/api/crashes", needAdmin, (req, res) => {
  const rows = parseCsv(typeof req.body === "string" ? req.body : "");
  if (!rows.length) return res.status(400).json({ error: "No valid rows. Use: lat,lon,crashes,deaths" });
  wr("crashes.json", rows);
  res.json({ saved: rows.length });
});

app.get("/api/trips", (req, res) => res.json(rd("trips.json", []).filter(t => t.dev === dev(req)).slice(-50).reverse().map(({ dev: _, ...t }) => t)));
app.post("/api/trips", (req, res) => {
  const b = req.body || {}, n = k => Math.max(0, +b[k] || 0);
  const t = { id: Date.now().toString(36), dev: dev(req), at: Date.now(), dist: n("dist"), dur: n("dur"), max: n("max"), avg: n("avg"), warns: n("warns"), score: Math.min(100, n("score")), demo: !!b.demo };
  const all = rd("trips.json", []); all.push(t); wr("trips.json", all.slice(-2000));
  res.json({ ok: true, id: t.id });
});
app.delete("/api/trips", (req, res) => { wr("trips.json", rd("trips.json", []).filter(t => t.dev !== dev(req))); res.json({ ok: true }); });

app.use(express.static(path.join(__dirname, "public")));
app.listen(PORT, () => console.log(`SafeSpeed running on http://localhost:${PORT}`));
