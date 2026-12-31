// Village / town / city NAMES for the map (all of India, any zoom).
// Why: the base map tiles (Esri) only print big cities, and in Hindi mode we only had ~60 hand-made labels, so most villages had no name.
// How: when the map stops moving we ask OpenStreetMap (Overpass API, free, no key) for the named places inside the screen, then draw them as labels
// in the app language (name:hi for Hindi, name:en for English, plain name as fallback). Labels that would overlap are dropped (big places win).
import L from 'leaflet';
import { esc } from '../lib.js';

const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const RANK = { city: 0, town: 1, village: 2, suburb: 3, neighbourhood: 3, quarter: 3, locality: 3, hamlet: 3, street: 5 };

// which kinds of place to ask for at this zoom (zoomed out = only big places, zoomed in = villages and hamlets)
export function typesFor(z, skipBig) {
  const t = [];
  if (!skipBig) { if (z >= 4.5) t.push('city'); if (z >= 7) t.push('town'); }
  if (z >= 9.5) t.push('village');
  if (z >= 12) t.push('hamlet');
  if (z >= 13.5) t.push('suburb', 'neighbourhood', 'quarter', 'locality');   // mohalla / colony names
  if (z >= 15.5) t.push('street');                                       // gali / road names
  return t;
}
export function pickName(tags, lang) {
  if (lang === 'hi') return tags['name:hi'] || tags.name || tags['name:en'] || '';
  return tags['name:en'] || tags.int_name || tags.name || '';
}

function toNodes(els) {
  const out = [];
  for (const e of els) {
    const tags = e.tags || {}, c = e.lat != null ? e : (e.center || {});
    if (c.lat == null) continue;
    out.push({ id: e.id != null && typeof e.id === 'string' ? e.id : (e.type ? e.type[0] : 'n') + e.id, lat: c.lat, lon: c.lon, place: tags.place || (tags.highway ? 'street' : ''), tags });
  }
  return out;
}

// direct call to OpenStreetMap (only used if our own server cannot answer)
async function overpassDirect(types, b, signal) {
  const box = `${b.getSouth().toFixed(4)},${b.getWest().toFixed(4)},${b.getNorth().toFixed(4)},${b.getEast().toFixed(4)}`, pk = types.filter(x => x !== 'street');
  const parts = (pk.length ? [`node["place"~"^(${pk.join('|')})$"]["name"](${box});`] : []).concat(types.includes('street') ? [`way["highway"]["name"](${box});`] : []);
  const q = `[out:json][timeout:25];(${parts.join('')});out center 900;`;
  let last;
  for (const ep of ENDPOINTS) {
    try {
      const r = await fetch(ep, { method: 'POST', body: 'data=' + encodeURIComponent(q), signal, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return toNodes((await r.json()).elements || []);
    } catch (e) { if (e.name === 'AbortError') throw e; last = e; }
  }
  throw last;
}

// getOpts() -> { lang, skipBig }   onStatus('busy' | 'ok' | 'err')
export function createPlaceNames(map, getOpts, onStatus, fetcher) {
  const group = L.layerGroup().addTo(map);
  const nodes = new Map();
  let on = false, timer = null, ctl = null, last = null;

  function draw() {
    group.clearLayers();
    if (!on) return;
    const { lang, skipBig, hiBelow } = getOpts(), z = map.getZoom(), want = new Set(typesFor(z, skipBig));
    if (!want.size) return;
    const bounds = map.getBounds(), list = [];
    for (const n of nodes.values()) {
      if (!want.has(n.place) || !bounds.contains([n.lat, n.lon])) continue;
      const name = hiBelow ? n.tags['name:hi'] || '' : pickName(n.tags, lang);
      if (name) list.push({ n, name });
    }
    list.sort((a, b) => (RANK[a.n.place] ?? 4) - (RANK[b.n.place] ?? 4) || (+b.n.tags.population || 0) - (+a.n.tags.population || 0));
    const used = [];   // screen boxes already taken -> no overlapping labels
    let shown = 0;
    for (const { n, name } of list) {
      if (shown >= 320) break;
      const p = map.latLngToContainerPoint([n.lat, n.lon]), w = name.length * 7 + 10, hgt = 16;
      const box = [p.x - w / 2, p.y - hgt / 2, p.x + w / 2, p.y + hgt / 2];
      if (used.some(u => box[0] < u[2] && box[2] > u[0] && box[1] < u[3] && box[3] > u[1])) continue;
      used.push(box); shown += 1;
      L.marker([n.lat, n.lon], { icon: L.divIcon({ className: 'sm-lab-wrap', html: `<span class="sm-lab sm-lab-pl sm-pl-${n.place}${hiBelow ? ' sm-below' : ''}">${esc(name)}</span>`, iconSize: [0, 0] }), pane: 'labelsPane', interactive: false, keyboard: false }).addTo(group);
    }
  }

  async function load() {
    if (!on) return;
    const { skipBig } = getOpts(), types = typesFor(map.getZoom(), skipBig);
    if (!types.length) { draw(); return; }
    const key = types.join(',');
    if (last && last.key === key && last.bounds.contains(map.getBounds())) { draw(); return; }   // already have this area
    const area = map.getBounds().pad(0.25);
    if (ctl) ctl.abort();
    ctl = new AbortController();
    onStatus && onStatus('busy');
    try {
      let els;
      try { els = fetcher ? toNodes(await fetcher(types, area, ctl.signal)) : await overpassDirect(types, area, ctl.signal); }
      catch (e) { if (e.name === 'AbortError' || !fetcher) throw e; els = await overpassDirect(types, area, ctl.signal); }
      if (nodes.size > 6000) nodes.clear();
      for (const e of els) if (e.place && e.tags.name) nodes.set(e.id, e);
      last = { key, bounds: area };
      onStatus && onStatus('ok');
      draw();
    } catch (e) { if (e.name !== 'AbortError') onStatus && onStatus('err'); }
  }

  const schedule = () => { clearTimeout(timer); draw(); timer = setTimeout(load, 600); };
  map.on('moveend zoomend', schedule);

  return {
    set(v) { on = !!v; if (on) { last = null; schedule(); } else { if (ctl) ctl.abort(); group.clearLayers(); onStatus && onStatus('ok'); } },
    refresh() { last = null; schedule(); },   // language / base changed
    destroy() { clearTimeout(timer); if (ctl) ctl.abort(); map.off('moveend zoomend', schedule); group.remove(); },
  };
}
