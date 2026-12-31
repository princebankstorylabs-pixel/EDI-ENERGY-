// India Solar Energy Map (Google-Maps style). Plain JS (no JSX) on purpose: it is easy to syntax-check without a build.
//  * 5 solar map types (radiation, direct sun, PV potential, sunshine hours, temperature) drawn as one smooth colour surface + value pills
//  * 5 base styles (Map, Satellite, Terrain, Light, Dark). Every base is label-free; labels are either Esri's English labels (language English)
//    or OUR OWN Hindi labels (language Hindi), so the whole map speaks ONE language and never mixes Urdu / Chinese / Arabic names.
//  * search: instant built-in places + your village records, plus online search of any town / village in India (OpenStreetMap Nominatim)
//  * click anywhere in India = solar estimate for that point
import { createElement as h, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { useCtx } from '../ctx.js';
import { esc } from '../lib.js';
import { COLOR } from '../components/ui.jsx';
import { createPlaceNames } from './placeNames.js';
import {
  INDIA, ISLANDS, LABELS, LAYER_BY_KEY, LAYER_DEFS, PLACES, colorAt, cssColor, estimate, fmt, gradientCss, inIndia, placeName, ranking, searchPlaces, stateName,
} from './atlas.js';

// Free Esri tiles (no API key needed). CARTO's basemaps now demand a key and draw an "API KEY REQUIRED" watermark, so they are not used any more.
const ESRI = n => `https://server.arcgisonline.com/ArcGIS/rest/services/${n}/MapServer/tile/{z}/{y}/{x}`;
// NOTE: 'native' = highest zoom where Esri really has tiles for rural India. Beyond it Esri sends a "Map data not yet available" picture, so we stop asking for
// new tiles there and Leaflet just enlarges the last good tile (maxZoom 20 still lets the person zoom in).
// MapTiler (needs a key). The key is public in any browser map, so in MapTiler > API keys > EDIT set "Allowed HTTP origins" to your site so nobody else can use it.
const MT_KEY = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_MAPTILER_KEY) || 'n1QCnlxCMVFxzu97sZCY';
const MT = n => `https://api.maptiler.com/maps/${n}/{z}/{x}/{y}.png?key=${MT_KEY}&language=en`;
// Extra map layers (free, no key). Each one is switched on/off from the Layers panel on the map.
const OVERLAYS = {
  terrain: { url: ESRI('Elevation/World_Hillshade'), opt: { maxNativeZoom: 16, opacity: 0.6, attribution: 'Relief © Esri' } },
  bike: { url: 'https://tile.waymarkedtrails.org/cycling/{z}/{x}/{y}.png', opt: { maxNativeZoom: 18, opacity: 0.95, attribution: 'Cycling routes © Waymarked Trails, OpenStreetMap contributors' } },
  transit: { url: 'https://{s}.tiles.openrailwaymap.org/standard/{z}/{x}/{y}.png', opt: { maxNativeZoom: 19, subdomains: 'abc', attribution: 'Railways © OpenRailwayMap, OpenStreetMap contributors' } },
};
const OV_ORDER = ['terrain', 'bike', 'transit'], OV_ICON = { terrain: '⛰️', bike: '🚲', transit: '🚆' };
const BASES = {
  // Map = Esri street map (its own English labels are part of the tiles, so no label overlay in English; Hindi mode uses the label-free light-grey base + our own Hindi labels)
  map: { tiles: MT('streets-v2'), tileOpts: { tileSize: 512, zoomOffset: -1 }, tilesHi: ESRI('Canvas/World_Light_Gray_Base'), labels: null, attr: '© MapTiler © OpenStreetMap contributors', sw: 'linear-gradient(135deg,#e9efe3,#bcd9ea)', ink: '#222', alpha: 0.72, native: 20, nativeHi: 16 },
  sat: { tiles: ESRI('World_Imagery'), labels: ESRI('Reference/World_Boundaries_and_Places'), attr: 'Tiles © Esri', sw: 'linear-gradient(135deg,#2f4a2a,#5b6b3c 50%,#1d3347)', ink: '#fff', alpha: 0.55, native: 17 },
  terrain: { tiles: ESRI('World_Terrain_Base'), labels: ESRI('Reference/World_Boundaries_and_Places'), attr: 'Tiles © Esri', sw: 'linear-gradient(135deg,#cdd5b4,#a99f84 55%,#9bc3d4)', ink: '#222', alpha: 0.65, native: 13 },
  light: { tiles: ESRI('Canvas/World_Light_Gray_Base'), labels: ESRI('Canvas/World_Light_Gray_Reference'), attr: 'Tiles © Esri', sw: 'linear-gradient(135deg,#f4f4f4,#dcdcdc)', ink: '#222', alpha: 0.72, native: 16 },
  dark: { tiles: ESRI('Canvas/World_Dark_Gray_Base'), labels: ESRI('Canvas/World_Dark_Gray_Reference'), attr: 'Tiles © Esri', sw: 'linear-gradient(135deg,#2b2b2b,#0d0d0d)', ink: '#fff', alpha: 0.8, native: 16 },
};
// If MapTiler refuses the key, it answers with an "Invalid key" PICTURE, which Leaflet shows like a normal tile. So we test one tile first and use this free map instead.
const MT_TEST = MT('streets-v2').replace('{z}/{x}/{y}', '0/0/0');
const MAP_FALLBACK = { ...BASES.map, tiles: ESRI('World_Street_Map'), tileOpts: {}, attr: 'Tiles © Esri', native: 16 };
// Real Google Maps (every shop, school, temple). With VITE_GOOGLE_MAPS_KEY (Maps Embed API) it opens inside the app, without a key it opens in a new tab.
const G_KEY = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_GOOGLE_MAPS_KEY) || '';
const BASE_ORDER = ['map', 'sat', 'terrain', 'light', 'dark'];
const VLAYERS = ['edi', 'A', 'R', 'F', 'H', 'E'];
const shade = x => x == null ? COLOR.unrated : x < 50 ? COLOR.critical : x <= 70 ? COLOR.moderate : COLOR.strong;
const inkOn = rgb => (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) > 150 ? '#1b1b1b' : '#fff';

// ---- the colour surface (canvas layer) ---------------------------------------------------------------------------------------------------------
const Heat = L.Layer.extend({
  initialize(o) { this.o = { def: LAYER_BY_KEY.ghi, opacity: 0.7, ...o }; },
  onAdd(map) {
    this._map = map;
    const c = this._c = L.DomUtil.create('canvas', 'sm-heat leaflet-zoom-hide');
    c.style.opacity = this.o.opacity;
    map.getPane('overlayPane').appendChild(c);
    map.on('moveend zoomend resize', this.redraw, this);
    this.redraw();
  },
  onRemove(map) { map.off('moveend zoomend resize', this.redraw, this); L.DomUtil.remove(this._c); },
  set(o) { Object.assign(this.o, o); if (this._c) { this._c.style.opacity = this.o.opacity; this.redraw(); } },
  redraw() {
    const map = this._map, c = this._c;
    if (!map || !c) return;
    const size = map.getSize();
    if (!size.x || !size.y) return;
    const px = Math.round(size.x * 0.3), py = Math.round(size.y * 0.3), W = size.x + 2 * px, H = size.y + 2 * py, step = 6;
    L.DomUtil.setPosition(c, map.containerPointToLayerPoint([-px, -py]));
    c.width = W; c.height = H;
    const ctx = c.getContext('2d'), lw = Math.ceil(W / step), lh = Math.ceil(H / step);
    const low = document.createElement('canvas'); low.width = lw; low.height = lh;
    const lg = low.getContext('2d'), img = lg.createImageData(lw, lh), def = this.o.def;
    for (let y = 0; y < lh; y++) {
      for (let x = 0; x < lw; x++) {
        const ll = map.containerPointToLatLng([x * step + step / 2 - px, y * step + step / 2 - py]);
        if (ll.lat < 5.5 || ll.lat > 37.6 || ll.lng < 67.5 || ll.lng > 98.5) continue;
        const rgb = colorAt(def, def.get(estimate(ll.lat, ll.lng))), i = (y * lw + x) * 4;
        img.data[i] = rgb[0]; img.data[i + 1] = rgb[1]; img.data[i + 2] = rgb[2]; img.data[i + 3] = 255;
      }
    }
    lg.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(low, 0, 0, lw * step, lh * step);
    // soft India-shaped mask
    const m = document.createElement('canvas'); m.width = W; m.height = H;
    const mg = m.getContext('2d');
    try { mg.filter = 'blur(2px)'; } catch { /* old browsers: hard edge */ }
    mg.fillStyle = '#fff';
    for (const poly of [INDIA, ...ISLANDS]) {
      mg.beginPath();
      poly.forEach(([lo, la], i) => { const p = map.latLngToContainerPoint([la, lo]); if (i) mg.lineTo(p.x + px, p.y + py); else mg.moveTo(p.x + px, p.y + py); });
      mg.closePath(); mg.fill();
    }
    ctx.globalCompositeOperation = 'destination-in'; ctx.drawImage(m, 0, 0); ctx.globalCompositeOperation = 'source-over';
  },
});

// ---- online place search (OpenStreetMap Nominatim, India only, in the app language) ----------------------------------------------------------
async function geocode(q, lang, signal) {
  const u = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=in&accept-language=' + lang + '&q=' + encodeURIComponent(q);
  const r = await fetch(u, { signal, headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return (await r.json()).map(x => {
    const parts = String(x.display_name || '').split(',').map(s => s.trim());
    const bb = x.boundingbox && x.boundingbox.length === 4 ? x.boundingbox.map(Number) : null;   // [south, north, west, east]
    return { kind: 'online', title: x.name || parts[0], sub: parts.slice(1, 4).join(', '), lat: +x.lat, lon: +x.lon, bbox: bb && bb.every(isFinite) ? [[bb[0], bb[2]], [bb[1], bb[3]]] : null };
  }).filter(x => isFinite(x.lat) && isFinite(x.lon));
}

export default function SolarMap() {
  const { t, lang, villages: rows, api } = useCtx();
  const el = useRef(), map = useRef(), heat = useRef(), baseL = useRef(), labL = useRef(), ptsL = useRef(), vilL = useRef(), hiL = useRef(), detL = useRef(), pin = useRef(), ovL = useRef({}), measL = useRef(null), meas = useRef({ on: false, pts: [] });
  const live = useRef({}), inputRef = useRef();
  const [layer, setLayer] = useState('ghi'), [base, setBase] = useState('map'), [vlayer, setVlayer] = useState('edi');
  const [alpha, setAlpha] = useState(null), [query, setQuery] = useState(''), [open, setOpen] = useState(false), [msg, setMsg] = useState(''), [tilesBad, setTilesBad] = useState(false);
  const [ov, setOv] = useState({ terrain: false, bike: false, transit: false }), [panel, setPanel] = useState(false), [measOn, setMeasOn] = useState(false), [measKm, setMeasKm] = useState(0);
  const [gUrl, setGUrl] = useState('');
  const [clean, setClean] = useState(true), [chatQ, setChatQ] = useState(''), [chat, setChat] = useState(null), [chatBusy, setChatBusy] = useState(false), chatHist = useRef([]);
  const [mtBad, setMtBad] = useState(false);
  const [names, setNames] = useState(true), [namesSt, setNamesSt] = useState('ok'), pnRef = useRef(null);
  const [sugg, setSugg] = useState({ local: [], online: [], busy: false, err: false });
  const def = LAYER_BY_KEY[layer], B = base === 'map' && mtBad ? MAP_FALLBACK : BASES[base], opacity = alpha ?? 0;   // colour overlay starts at 0 (hidden); the person raises the slider to see it
  live.current = { t, lang, layer, rows, api, skipBig: lang === 'en' && !!BASES[base].labels, hiBelow: lang === 'en' && base === 'map' };
  // MapTiler's English street map already prints place names; everywhere else (Hindi, satellite, terrain, light, dark) we add our own village/town/city names
  const namesOn = names;   // on the English street map these are the Hindi names, printed under the English ones (like Google Maps)
  const located = useMemo(() => rows.filter(r => r.lat != null && r.lon != null), [rows]);

  // ---- popups ----
  const estimateHtml = useCallback((lat, lon, title) => {
    const { t: tt, lang: lg, layer: cur } = live.current;
    if (!inIndia(lat, lon)) return `<div class="sm-pop"><b>${esc(title || '')}</b><p>${esc(tt('m.outside'))}</p></div>`;
    const e = estimate(lat, lon);
    const rowsH = LAYER_DEFS.map(d => {
      const v = d.get(e);
      return `<div class="sm-row${d.key === cur ? ' on' : ''}"><i style="background:${cssColor(d, v)}"></i><span>${esc(tt('m.l.' + d.key))}</span><b>${fmt(d, v)} <small>${esc(tt('m.u.' + d.key))}</small></b></div>`;
    }).join('');
    return `<div class="sm-pop">${title ? `<b class="sm-t">${esc(title)}</b>` : ''}<div class="sm-sub">${lat.toFixed(3)}°N, ${lon.toFixed(3)}°E</div>${rowsH}` +
      `<p class="sm-note">${esc(tt('m.est'))}<br>${esc(tt('m.nearest'))}: ${esc(placeName(e.nearest, lg))} (${Math.round(e.nearestKm)} ${esc(tt('m.km'))})</p></div>`;
  }, []);
  const villageHtml = useCallback(r => {
    const { t: tt, lang: lg } = live.current, na = tt('m.pop.na');
    const val = r.edi == null ? `${na} (${tt('m.pop.insuff')})` : `${r.edi} (${esc(r.level)}, ${tt('m.pop.exp')})`;
    return `<div class="sm-pop"><b class="sm-t">${esc(r.name)}</b><div class="sm-sub">${esc(r.district ? r.district + ', ' : '')}${esc(stateName(r.state, lg))}</div>` +
      `<div>${tt('m.pop.edi')}: <b>${val}</b></div>` +
      `<div>${tt('m.pop.out')}: ${r.supply_hours == null ? na : (24 - r.supply_hours).toFixed(1) + ' ' + tt('m.pop.hday')}</div>` +
      `${r.solar_kw ? `<div>${tt('m.pop.solar')}: ${esc(r.solar_kw)} kW</div>` : ''}${r.project_cost_lakh ? `<div>${tt('m.pop.cost')}: ₹${esc(r.project_cost_lakh)} lakh</div>` : ''}` +
      `<div class="sm-sub">${tt('m.pop.status')}: ${esc(r.status)} · ${tt('m.pop.conf')} ${esc(r.confidence_score)}/100 · ${tt('m.pop.data')} ${esc(r.freshness)}<br>${esc(r.source)} (${esc(r.data_date || tt('m.pop.nodate'))})</div></div>`;
  }, []);

  const showAt = useCallback((lat, lon, title, html, withPin = true) => {
    const m = map.current; if (!m) return;
    const old = pin.current; pin.current = null; if (old) old.remove();
    const mk = L.marker([lat, lon], { icon: L.divIcon({ className: 'sm-pin-wrap', html: '<div class="sm-pin"></div>', iconSize: [0, 0] }), keyboard: false, interactive: withPin, zIndexOffset: 900 }).addTo(m);
    mk.bindPopup(html || estimateHtml(lat, lon, title), { maxWidth: 300, autoPanPadding: [60, 90] });
    pin.current = mk; mk.on('popupclose', () => { if (pin.current === mk) { pin.current = null; mk.remove(); } }); mk.openPopup();
  }, [estimateHtml]);

  // ---- create the map once ----
  useEffect(() => {
    const m = L.map(el.current, { zoomControl: false, minZoom: 3.5, maxZoom: 20, zoomSnap: 0.25, worldCopyJump: false, maxBounds: [[-2, 55], [42, 108]], maxBoundsViscosity: 0.7, attributionControl: true }).setView([22.8, 80.3], 4.5);
    m.attributionControl.setPrefix(false);
    L.control.zoom({ position: 'bottomright' }).addTo(m);
    m.createPane('labelsPane'); m.getPane('labelsPane').style.zIndex = 450; m.getPane('labelsPane').style.pointerEvents = 'none';
    m.createPane('pillsPane'); m.getPane('pillsPane').style.zIndex = 500;
    map.current = m;
    heat.current = new Heat({ def: LAYER_BY_KEY.ghi, opacity: 0.7 }).addTo(m);
    ptsL.current = L.layerGroup().addTo(m); vilL.current = L.layerGroup().addTo(m); hiL.current = L.layerGroup().addTo(m);
    const zoomClass = () => {
      const z = m.getZoom(), c = m.getContainer().classList;
      c.toggle('sm-z5', z >= 5); c.toggle('sm-z6', z >= 6); c.toggle('sm-st', z >= 5 && z <= 8); c.toggle('sm-co', z <= 6); c.toggle('sm-near', z >= 9);   // zoomed in: hide the solar value pills so names are readable
    };
    zoomClass(); m.on('zoomend', zoomClass);
    m.createPane('ovPane'); m.getPane('ovPane').style.zIndex = 420; m.getPane('ovPane').style.pointerEvents = 'none';
    measL.current = L.layerGroup().addTo(m);
    m.on('click', e => {
      if (meas.current.on) {   // measuring: every click adds a point to the line
        meas.current.pts.push(e.latlng);
        const pts = meas.current.pts;
        measL.current.clearLayers();
        if (pts.length > 1) L.polyline(pts, { color: '#f97316', weight: 4, dashArray: '8 6', pane: 'pillsPane', interactive: false }).addTo(measL.current);
        pts.forEach(q => L.circleMarker(q, { radius: 5, color: '#fff', weight: 2, fillColor: '#f97316', fillOpacity: 1, pane: 'pillsPane', interactive: false }).addTo(measL.current));
        let d = 0; for (let i = 1; i < pts.length; i++) d += m.distance(pts[i - 1], pts[i]);
        setMeasKm(d / 1000);
        return;
      }
      showAt(e.latlng.lat, e.latlng.lng, '', null, false);
    });
    pnRef.current = createPlaceNames(m, () => ({ lang: live.current.lang, skipBig: live.current.skipBig, hiBelow: live.current.hiBelow }), st => setNamesSt(st),
      (types, b, signal) => live.current.api(`/places?s=${b.getSouth().toFixed(4)}&w=${b.getWest().toFixed(4)}&n=${b.getNorth().toFixed(4)}&e=${b.getEast().toFixed(4)}&types=${types.join(',')}`, { signal }).then(r => r.json()).then(j => j.elements));
    let fitted = false;   // fit the whole of India once the box has a real size (leaves room for the search bar above and the legend below)
    const fit = () => {
      const sz = m.getSize();
      if (fitted || sz.x < 120 || sz.y < 120) return;
      fitted = true;
      const small = sz.x < 700;
      m.fitBounds([[6.5, 68.5], [36.5, 97.5]], { paddingTopLeft: [10, small ? 120 : 100], paddingBottomRight: [10, small ? 80 : 70], animate: false });
    };
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { m.invalidateSize(); fit(); }) : null;
    if (ro) ro.observe(el.current);
    const tm = setTimeout(() => { m.invalidateSize(); fit(); }, 50);
    return () => { clearTimeout(tm); if (ro) ro.disconnect(); if (pnRef.current) { pnRef.current.destroy(); pnRef.current = null; } m.remove(); map.current = null; };
  }, [showAt]);

  // ---- check that the MapTiler key works ----
  useEffect(() => {
    const ctl = new AbortController();
    fetch(MT_TEST, { signal: ctl.signal }).then(r => { if (!r.ok) setMtBad(true); }).catch(e => { if (e.name !== 'AbortError') setMtBad(true); });
    return () => ctl.abort();
  }, []);

  // ---- base style + labels ----
  useEffect(() => {
    const m = map.current; if (!m) return;
    if (baseL.current) baseL.current.remove(); if (labL.current) labL.current.remove(); if (detL.current) { detL.current.remove(); detL.current = null; }
    let errs = 0; setTilesBad(false);
    const hi = lang !== 'en' && B.tilesHi;   // Hindi mode on the street map: use the label-free base so our Hindi labels are the only labels
    const opt = { attribution: B.attr, maxNativeZoom: (hi ? B.nativeHi : B.native) || 18, maxZoom: 20, crossOrigin: false, ...(hi ? {} : B.tileOpts) };
    baseL.current = L.tileLayer(hi ? B.tilesHi : B.tiles, opt).addTo(m);
    baseL.current.on('tileerror', () => { errs += 1; if (errs === 4) setTilesBad(true); });
    baseL.current.on('tileload', () => { if (errs && errs < 4) errs = 0; });
    baseL.current.bringToBack();
    // English map (Esri) is used for normal zooms. Only when zoomed right into streets (17+) do we lay OpenStreetMap on top, because Esri has no village streets there.
    if (!hi && B.detail) detL.current = L.tileLayer(B.detail, { attribution: B.detailAttr, minZoom: B.detailFrom, maxNativeZoom: 19, maxZoom: 20, crossOrigin: false }).addTo(m);
    labL.current = lang === 'en' && B.labels ? L.tileLayer(B.labels, { ...opt, pane: 'labelsPane', attribution: '' }).addTo(m) : null;   // English labels only in English mode
  }, [base, lang, mtBad]);

  // ---- village / town / city names ----
  useEffect(() => { if (pnRef.current) { pnRef.current.set(namesOn); } }, [namesOn]);
  useEffect(() => { if (pnRef.current && namesOn) pnRef.current.refresh(); }, [lang, base, namesOn]);

  // ---- extra layers (terrain relief, cycling routes, railways) ----
  useEffect(() => {
    const m = map.current; if (!m) return;
    for (const k of OV_ORDER) {
      const on = !!ov[k], cur = ovL.current[k];
      if (on && !cur) ovL.current[k] = L.tileLayer(OVERLAYS[k].url, { maxZoom: 20, crossOrigin: false, pane: 'ovPane', ...OVERLAYS[k].opt }).addTo(m);
      if (!on && cur) { cur.remove(); ovL.current[k] = null; }
    }
  }, [ov]);

  // ---- measure tool ----
  useEffect(() => {
    meas.current.on = measOn;
    const m = map.current; if (!m) return;
    m.getContainer().classList.toggle('sm-measuring', measOn);
    if (!measOn) { meas.current.pts = []; if (measL.current) measL.current.clearLayers(); setMeasKm(0); }
    else { const old = pin.current; pin.current = null; if (old) old.remove(); m.closePopup(); }
  }, [measOn]);

  // ---- colour surface + value pills ----
  useEffect(() => {
    if (!heat.current) return;
    heat.current.set({ def, opacity });
    ptsL.current.clearLayers();
    for (const p of PLACES) {
      const v = def.get(p), rgb = colorAt(def, v);
      const html = `<div class="sm-pt sm-r${p.rank}" style="background:rgb(${rgb});color:${inkOn(rgb)}"><b>${fmt(def, v)}</b><span>${esc(placeName(p, lang))}</span></div>`;
      L.marker([p.lat, p.lon], { icon: L.divIcon({ className: 'sm-pt-wrap', html, iconSize: [0, 0] }), pane: 'pillsPane', keyboard: false, riseOnHover: true })
        .on('click', e => { L.DomEvent.stopPropagation(e); showAt(p.lat, p.lon, placeName(p, lang) + ', ' + stateName(p.state, lang), null, true); }).addTo(ptsL.current);
    }
  }, [layer, lang, opacity, showAt]);

  // ---- village circles (only records that have coordinates) ----
  useEffect(() => {
    const g = vilL.current; if (!g) return;
    g.clearLayers();
    if (vlayer === 'off') return;
    for (const r of located) {
      const val = vlayer === 'edi' ? r.edi : r.dims[vlayer];
      L.circleMarker([r.lat, r.lon], { radius: Math.min(16, 6 + Math.sqrt(r.population || 0) / 12), color: shade(val), fillColor: shade(val), fillOpacity: 0.55, weight: 2, pane: 'pillsPane', bubblingMouseEvents: false })
        .bindPopup(villageHtml(r) + `<div class="sm-sub">${esc(t('m.v.' + vlayer))}: <b>${val == null ? esc(t('m.pop.na')) : (+val).toFixed(1)}</b></div>`).addTo(g);
    }
  }, [located, vlayer, lang, t, villageHtml]);

  // ---- Hindi labels (our own, so the map shows ONE language) ----
  useEffect(() => {
    const g = hiL.current; if (!g) return;
    g.clearLayers();
    if (lang !== 'hi') return;
    for (const b of LABELS) {
      L.marker([b.lat, b.lon], { icon: L.divIcon({ className: 'sm-lab-wrap', html: `<span class="sm-lab sm-lab-${b.kind}">${esc(b.hi)}</span>`, iconSize: [0, 0] }), pane: 'labelsPane', interactive: false, keyboard: false }).addTo(g);
    }
  }, [lang]);

  // ---- search ----
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setSugg({ local: [], online: [], busy: false, err: false }); return undefined; }
    const ql = q.toLowerCase();
    const vil = rows.filter(r => r.lat != null && r.lon != null && [r.name, r.district, r.state].some(x => String(x || '').toLowerCase().includes(ql))).slice(0, 4)
      .map(r => ({ kind: 'village', title: r.name, sub: [r.district, r.state].filter(Boolean).join(', '), lat: r.lat, lon: r.lon, row: r }));
    const pl = searchPlaces(q, 5).map(p => ({ kind: 'place', title: placeName(p, lang), sub: stateName(p.state, lang), lat: p.lat, lon: p.lon, place: p }));
    setSugg({ local: [...vil, ...pl], online: [], busy: false, err: false });
    if (q.length < 3) return undefined;
    const ctl = new AbortController();
    const tm = setTimeout(async () => {
      setSugg(s => ({ ...s, busy: true }));
      try { const on = await geocode(q, lang, ctl.signal); setSugg(s => ({ ...s, online: on, busy: false, err: false })); }
      catch (e) { if (e.name !== 'AbortError') setSugg(s => ({ ...s, busy: false, err: true })); }
    }, 550);
    return () => { clearTimeout(tm); ctl.abort(); };
  }, [query, lang, rows]);

  const pick = useCallback(item => {
    const m = map.current; if (!m) return;
    setQuery(item.title); setOpen(false); setMsg('');
    if (inputRef.current) inputRef.current.blur();
    const ttl = item.kind === 'online' ? [item.title, item.sub.split(',')[0]].filter(Boolean).join(', ') : item.kind === 'place' ? item.title + ', ' + item.sub : item.title;
    const html = item.kind === 'village' ? villageHtml(item.row) + estimateHtml(item.lat, item.lon, '') : null;
    let done = false;
    const go = () => { if (done) return; done = true; m.off('moveend', go); showAt(item.lat, item.lon, ttl, html, true); };
    m.on('moveend', go); setTimeout(go, 1500);   // moveend does not fire when the view is already there
    if (item.bbox) m.fitBounds(item.bbox, { maxZoom: 12, padding: [40, 40] }); else m.flyTo([item.lat, item.lon], item.kind === 'village' ? 11 : 9, { duration: 0.8 });
  }, [estimateHtml, showAt, villageHtml]);

  const submit = async e => {
    e.preventDefault();
    const q = query.trim(); if (q.length < 2) return;
    const first = sugg.local[0] || sugg.online[0];
    if (first) return pick(first);
    try { const on = await geocode(q, lang); if (on[0]) return pick(on[0]); } catch { /* fall through */ }
    setMsg(t('m.noResult'));
  };

  const locate = () => {
    setMsg('');
    if (!navigator.geolocation) { setMsg(t('m.noGeo')); return; }
    navigator.geolocation.getCurrentPosition(p => {
      const m = map.current, la = p.coords.latitude, lo = p.coords.longitude; if (!m) return;
      let done = false; const go = () => { if (done) return; done = true; m.off('moveend', go); showAt(la, lo, t('m.you'), null, true); };
      m.on('moveend', go); setTimeout(go, 1800); m.flyTo([la, lo], 10, { duration: 0.8 });
    },
      () => setMsg(t('m.geoDenied')), { timeout: 10000, maximumAge: 60000 });
  };

  const openGoogle = () => {
    const m = map.current; if (!m) return;
    const c = m.getCenter().wrap(), z = Math.max(3, Math.min(20, Math.round(m.getZoom()))), at = c.lat.toFixed(6) + ',' + c.lng.toFixed(6);
    if (G_KEY) setGUrl(`https://www.google.com/maps/embed/v1/view?key=${G_KEY}&center=${at}&zoom=${z}&language=${lang}&region=IN`);
    else window.open(`https://www.google.com/maps/@${at},${z}z`, '_blank', 'noopener');
  };

  // chat box on the clean map: "show <place>" / "<place> दिखाओ" moves the map, everything else is asked to the AI
  const askAi = async e => {
    e.preventDefault();
    const q = chatQ.trim(); if (!q || chatBusy) return;
    setChatBusy(true); setChatQ('');
    try {
      const cmd = q.match(/^(?:show|search|find)\s+(.+)$/i) || q.match(/^(.+?)\s+(?:दिखाओ|दिखाइए|दिखाएँ|dikhao)$/i);
      if (cmd) {
        const found = await geocode(cmd[1], lang).catch(() => []);
        if (found[0]) { pick(found[0]); setChat(null); return; }
      }
      const j = await api.post('/ai', { question: q, history: chatHist.current });
      chatHist.current = [...chatHist.current, { r: 'u', t: q }, { r: 'a', t: j.answer }].slice(-6);
      setChat({ q, a: j.answer });
    } catch (err) { setChat({ q, a: err.message }); } finally { setChatBusy(false); }
  };

  const rank = useMemo(() => ranking(def), [def]);
  const showDrop = open && query.trim().length >= 2;
  const items = [...sugg.local, ...sugg.online.filter(o => !sugg.local.some(l => Math.abs(l.lat - o.lat) < 0.05 && Math.abs(l.lon - o.lon) < 0.05))];
  const row = (it, i) => h('button', { key: it.kind + i, type: 'button', className: 'sm-item', onMouseDown: ev => ev.preventDefault(), onClick: () => pick(it) },
    h('span', { className: 'sm-ico' }, it.kind === 'village' ? '🏘️' : it.kind === 'place' ? '☀️' : '📍'), h('span', { className: 'sm-it' }, h('b', null, it.title), it.sub ? h('small', null, it.sub) : null));

  return h('div', null,
    h('div', { className: 'sm-wrap sm-b-' + base + (clean ? ' sm-clean' : '') },
      h('button', { type: 'button', className: 'sm-menu', onClick: () => { setClean(v => !v); setPanel(false); } }, clean ? '☰ Options' : '⛶ ' + (lang === 'hi' ? 'साफ़ map' : 'Clear map')),
      clean ? h('div', { className: 'sm-chat' },
        chat ? h('div', { className: 'sm-ans', role: 'status' }, h('button', { type: 'button', 'aria-label': t('m.clear'), onClick: () => setChat(null) }, '✕'), h('b', null, chat.q), h('p', null, chat.a)) : null,
        h('form', { onSubmit: askAi },
          h('input', { value: chatQ, onChange: e => setChatQ(e.target.value), placeholder: lang === 'hi' ? 'AI से पूछें… (जैसे: भटनी दिखाओ)' : 'Ask AI… (e.g. show Bhatni)', 'aria-label': 'Ask AI' }),
          h('button', { type: 'submit', disabled: chatBusy }, chatBusy ? '…' : '➤'))) : null,
      h('div', { ref: el, className: 'sm-map', role: 'application', 'aria-label': t('n.map') }),
      h('div', { className: 'sm-top' },
        h('form', { className: 'sm-search', onSubmit: submit, role: 'search' },
          h('span', { className: 'sm-mag', 'aria-hidden': true }, '🔍'),
          h('input', { ref: inputRef, type: 'search', value: query, placeholder: t('m.search'), 'aria-label': t('m.search'), autoComplete: 'off', onFocus: () => setOpen(true), onBlur: () => setTimeout(() => setOpen(false), 150),
            onChange: e => { setQuery(e.target.value); setOpen(true); setMsg(''); } }),
          query ? h('button', { type: 'button', className: 'sm-x', 'aria-label': t('m.clear'), onClick: () => { setQuery(''); setMsg(''); } }, '✕') : null,
          showDrop ? h('div', { className: 'sm-drop' },
            items.map(row),
            sugg.busy ? h('div', { className: 'sm-hint' }, t('m.searching')) : null,
            !sugg.busy && !items.length ? h('div', { className: 'sm-hint' }, t('m.noResult')) : null,
            sugg.err ? h('div', { className: 'sm-hint warn' }, t('m.netErr')) : null) : null),
        h('div', { className: 'sm-chips', role: 'tablist', 'aria-label': t('m.layers') },
          LAYER_DEFS.map(d => h('button', { key: d.key, type: 'button', role: 'tab', 'aria-selected': layer === d.key, className: 'sm-chip' + (layer === d.key ? ' on' : ''), onClick: () => setLayer(d.key) },
            h('span', null, d.icon), ' ', t('m.l.' + d.key))))),
      h('button', { type: 'button', className: 'sm-lyr' + (panel ? ' on' : ''), onClick: () => setPanel(v => !v), title: t('m.mapdet'), 'aria-label': t('m.mapdet'), 'aria-expanded': panel }, h('span', { 'aria-hidden': true }, '🗺️'), h('b', null, t('m.mapdet'))),
      panel ? h('div', { className: 'sm-panel', role: 'group', 'aria-label': t('m.mapdet') },
        h('div', { className: 'sm-ph' }, h('b', null, t('m.mapdet')), h('button', { type: 'button', className: 'sm-x', 'aria-label': t('m.clear'), onClick: () => setPanel(false) }, '✕')),
        h('div', { className: 'sm-ptiles' },
          OV_ORDER.map(k => h('button', { key: k, type: 'button', className: 'sm-ptile' + (ov[k] ? ' on' : ''), 'aria-pressed': !!ov[k], onClick: () => setOv(o => ({ ...o, [k]: !o[k] })) },
            h('i', null, OV_ICON[k]), h('span', null, t('m.o.' + k)))),
          h('button', { type: 'button', className: 'sm-ptile' + (names ? ' on' : ''), 'aria-pressed': names, onClick: () => setNames(v => !v) }, h('i', null, '🏷️'), h('span', null, t('m.o.names')))),
        h('div', { className: 'sm-ph', style: { marginTop: 10 } }, h('b', null, t('m.tools'))),
        h('div', { className: 'sm-ptiles' },
          h('button', { type: 'button', className: 'sm-ptile' + (measOn ? ' on' : ''), 'aria-pressed': measOn, onClick: () => { setMeasOn(v => !v); setPanel(false); } }, h('i', null, '📏'), h('span', null, t('m.o.measure')))),
        h('small', { className: 'muted sm-pn' }, t('m.o.note'))) : null,
      measOn ? h('div', { className: 'sm-measbar', role: 'status' },
        h('span', null, '📏 ', measKm ? t('m.meas.dist') + ': ' : t('m.meas.hint'), measKm ? h('b', null, measKm < 1 ? Math.round(measKm * 1000) + ' m' : measKm.toFixed(2) + ' ' + t('m.km')) : null),
        h('button', { type: 'button', onClick: () => { meas.current.pts = []; if (measL.current) measL.current.clearLayers(); setMeasKm(0); } }, t('m.meas.clear')),
        h('button', { type: 'button', onClick: () => setMeasOn(false) }, t('m.meas.done'))) : null,
      h('button', { type: 'button', className: 'sm-loc', onClick: locate, title: t('m.locate'), 'aria-label': t('m.locate') }, '◎'),
      h('div', { className: 'sm-bases', role: 'group', 'aria-label': t('m.base') },
        BASE_ORDER.map(k => h('button', { key: k, type: 'button', className: 'sm-base' + (base === k ? ' on' : ''), 'aria-pressed': base === k, onClick: () => { setBase(k); } },
          h('i', { style: { background: BASES[k].sw } }), h('span', null, t('m.b.' + k)))),
        h('button', { type: 'button', className: 'sm-base', onClick: openGoogle }, h('i', { style: { background: 'linear-gradient(135deg,#4285f4,#34a853 40%,#fbbc05 70%,#ea4335)' } }), h('span', null, 'Google'))),
      gUrl ? h('div', { className: 'sm-google' },
        h('iframe', { src: gUrl, title: 'Google Maps', allowFullScreen: true, referrerPolicy: 'strict-origin-when-cross-origin' }),
        h('button', { type: 'button', onClick: () => setGUrl('') }, '✕ ' + (lang === 'hi' ? 'वापस' : 'Back'))) : null,
      h('div', { className: 'sm-legend' },
        h('div', { className: 'sm-lt' }, h('b', null, t('m.l.' + layer)), h('small', null, t('m.u.' + layer))),
        h('div', { className: 'sm-bar', style: { background: gradientCss(def) } }),
        h('div', { className: 'sm-ends' }, h('span', null, t('m.low') + ' ' + def.domain[0]), h('span', null, t('m.high') + ' ' + def.domain[1] + '+')),
        h('label', { className: 'sm-op' }, h('span', null, t('m.opacity') + ' ' + Math.round(opacity * 100) + '%'), h('input', { type: 'range', min: 0, max: 100, value: Math.round(opacity * 100), onChange: e => setAlpha(+e.target.value / 100) }))),
      msg ? h('div', { className: 'sm-toast', role: 'status' }, msg) : null,
      namesOn && namesSt === 'err' ? h('div', { className: 'sm-toast warn', role: 'status' }, t('m.names.err')) : null,
      namesOn && namesSt === 'busy' ? h('div', { className: 'sm-hint sm-namesbusy' }, t('m.names.busy')) : null,
      tilesBad ? h('div', { className: 'sm-toast warn', role: 'status' }, t('m.tiles')) : null),
    clean ? null : h('div', { className: 'sm-info' },
      h('div', { className: 'card' }, h('h3', null, h('span', null, def.icon), ' ', t('m.l.' + layer), ' (', t('m.u.' + layer), ')'), h('p', null, t('m.d.' + layer)),
        h('small', { className: 'muted' }, t('m.disc'))),
      h('div', { className: 'card' }, h('h3', null, t('m.rank')),
        h('div', { className: 'sm-rk' },
          h('div', null, h('small', { className: 'muted' }, t('m.top')), rank.slice(0, 5).map(({ p, v }) => h('div', { key: p.name, className: 'sm-rr' }, h('i', { style: { background: cssColor(def, v) } }), h('span', null, placeName(p, lang)), h('b', null, fmt(def, v))))),
          h('div', null, h('small', { className: 'muted' }, t('m.bottom')), rank.slice(-5).reverse().map(({ p, v }) => h('div', { key: p.name, className: 'sm-rr' }, h('i', { style: { background: cssColor(def, v) } }), h('span', null, placeName(p, lang)), h('b', null, fmt(def, v))))))),
      h('div', { className: 'card' }, h('h3', null, t('m.villages')),
        h('label', { className: 'fld', style: { maxWidth: 260 } }, h('span', null, t('m.villages')),
          h('select', { value: vlayer, onChange: e => setVlayer(e.target.value) }, h('option', { value: 'off' }, t('m.vOff')), VLAYERS.map(k => h('option', { key: k, value: k }, t('m.v.' + k))))),
        h('p', { className: 'muted', style: { marginTop: 10 } }, located.length + '/' + rows.length + ' ' + t('m.coords')),
        located.length ? h('small', { className: 'muted' }, t('m.vlegend')) : h('small', { className: 'muted' }, t('m.noCoords')))));
}
