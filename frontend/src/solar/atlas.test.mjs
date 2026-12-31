// Run: node frontend/src/solar/atlas.test.mjs
import assert from 'node:assert/strict';
import { PLACES, LAYER_DEFS, estimate, inIndia, colorAt, pvYield, searchPlaces, ranking, STATE_HI, LABELS } from './atlas.js';

// every place has complete, plausible numbers and a Hindi name
for (const p of PLACES) {
  assert.ok(p.hi && p.state, p.name);
  assert.ok(p.ghi >= 3.5 && p.ghi <= 6.5, p.name + ' ghi');
  assert.ok(p.dni >= 2 && p.dni <= 6.5, p.name + ' dni');
  assert.ok(p.dni <= p.ghi + 0.6, p.name + ' dni vs ghi');
  assert.ok(p.sun >= 4.5 && p.sun <= 9.5 && p.temp > 0 && p.temp < 32, p.name + ' sun/temp');
  assert.ok(STATE_HI[p.state], 'state hi missing for ' + p.state);
}
assert.equal(new Set(PLACES.map(p => p.name)).size, PLACES.length);
const bhajauli = PLACES.find(p => p.name === 'Bhajauli Kalan area');
assert.ok(bhajauli, 'user-provided map reference is searchable');
assert.equal(bhajauli.lat, 26.4835503);
assert.equal(bhajauli.lon, 83.9294466);
assert.ok(inIndia(bhajauli.lat, bhajauli.lon), 'map reference coordinate must be inside India');

// outline: Indian places inside, neighbours outside
const outside = PLACES.filter(p => !inIndia(p.lat, p.lon)).map(p => p.name);
console.log('places outside the rough outline:', outside.join(', ') || 'none');
assert.ok(outside.length <= 6, 'too many Indian places fall outside the outline: ' + outside);
for (const [n, la, lo] of [['Lahore', 31.55, 74.35], ['Karachi', 24.86, 67.0], ['Kathmandu', 27.7, 85.3], ['Dhaka', 23.8, 90.4], ['Colombo', 6.93, 79.85],
  ['Thimphu', 27.47, 89.64], ['Lhasa', 29.65, 91.1], ['Yangon', 16.8, 96.15], ['Arabian Sea', 15, 68], ['Bay of Bengal', 14, 88]])
  assert.ok(!inIndia(la, lo), n + ' must be outside');
for (const [n, la, lo] of [['Deoria', 26.5, 83.78], ['Nagpur', 21.15, 79.09], ['Pune', 18.52, 73.86], ['Bhopal', 23.26, 77.41], ['Jaipur', 26.91, 75.79]])
  assert.ok(inIndia(la, lo), n + ' must be inside');

// estimate(): exact at a place, between neighbours in between, and ordering is sensible
const jsm = estimate(26.92, 70.91);
assert.ok(Math.abs(jsm.ghi - 5.9) < 0.05 && jsm.nearest.name === 'Jaisalmer');
const mid = estimate(26.0, 77.5);
assert.ok(mid.ghi > 4.8 && mid.ghi < 6.0);
assert.ok(estimate(26.9, 71.5).ghi > estimate(26.1, 91.7).ghi + 1, 'Rajasthan must beat Assam');
assert.ok(estimate(26.5, 83.78).dni < estimate(26.9, 71).dni);

// the 5 layers
assert.deepEqual(LAYER_DEFS.map(l => l.key), ['ghi', 'dni', 'pv', 'sun', 'temp']);
for (const d of LAYER_DEFS) {
  const r = ranking(d);
  assert.ok(isFinite(r[0].v) && r[0].v >= r.at(-1).v);
  for (const x of d.domain) assert.equal(colorAt(d, x).length, 3);
}
const pv = ranking(LAYER_DEFS[2]);
console.log('PV best/worst:', pv[0].p.name, Math.round(pv[0].v), '|', pv.at(-1).p.name, Math.round(pv.at(-1).v));
assert.ok(pv.every(x => x.v > 1000 && x.v < 1900));
assert.ok(pvYield(5.5, 40) < pvYield(5.5, 15), 'heat lowers yield');

// search
assert.equal(searchPlaces('jaip')[0].name, 'Jaipur');
assert.equal(searchPlaces('देव')[0].name, 'Deoria');
assert.equal(searchPlaces('uttar pradesh').length > 3, true);
assert.equal(searchPlaces('zzzz').length, 0);
assert.ok(LABELS.length > 30);
console.log('atlas tests passed:', PLACES.length, 'places');
