// EDI Formula Lab - every energy formula in one place (pure JS, no UI, testable with `node formulas.test.mjs`).
// Each formula: { id, cat, name, expr, desc, inputs:[{k,label,unit,def,type?,options?,optional?,vf?}], calc(values) -> result }
// result: { value, unit, label?, extra:[{label,value,unit}], steps:[string], note?, tone? }
// "vf" = how to prefill the input from a village record. Defaults are EXAMPLES / editable assumptions, never verified facts.

export const CATS = [
  ['edi', 'EDI score', 'EDI स्कोर'], ['access', 'Access', 'बिजली पहुँच'], ['rel', 'Reliability', 'विश्वसनीयता'],
  ['aff', 'Affordability', 'खर्च'], ['elec', 'Electrical basics', 'बिजली के मूल सूत्र'], ['load', 'Load & demand', 'लोड और माँग'],
  ['solar', 'Solar & storage', 'सोलर और बैटरी'], ['wind', 'Wind', 'पवन'], ['fin', 'Finance', 'वित्त'],
  ['loss', 'Grid losses', 'ग्रिड हानि'], ['impact', 'Human & climate impact', 'मानव और जलवायु प्रभाव'],
];

const clip = x => Math.max(0, Math.min(100, x));
const r = (x, d = 2) => (Number.isFinite(x) ? +x.toFixed(d) : x);
const f = (x, d = 2) => String(r(x, d));
const need = (cond, msg) => { if (!cond) throw new Error(msg); };
const pos = (x, name) => need(x > 0, `${name} must be greater than 0`);
const pct = (x, name) => need(x >= 0 && x <= 100, `${name} must be between 0 and 100`);
const inp = (k, label, unit, def, o = {}) => ({ k, label, unit, def, ...o });

// Same mapping as backend/app/scoring.py dims() - higher is always better, 0-100.
export const toDims = v => {
  const n = x => (x === null || x === undefined || x === '' ? null : Number(x));
  const a = n(v.access_pct), h = n(v.supply_hours), c = n(v.cost_pct_income), cc = n(v.clean_cooking_pct), e = n(v.equity_pct);
  return { A: a === null ? null : clip(a), R: h === null ? null : clip(h / 24 * 100), F: c === null ? null : clip(100 - (c - 2) / 13 * 100),
    H: cc === null ? null : clip(cc), E: e === null ? null : clip(e) };
};
export const WEIGHTS = { A: 0.20, R: 0.25, F: 0.20, H: 0.25, E: 0.10 };
export const edLevel = e => (e < 50 ? 'critical' : e <= 70 ? 'moderate' : 'strong');

export const FORMULAS = [
  // ---------------- EDI score ----------------
  { id: 'edi_score', cat: 'edi', name: 'EDI score (5 pillars)', expr: 'EDI = 0.20·A + 0.25·R + 0.20·F + 0.25·H + 0.10·E',
    desc: 'Experimental Energy Dignity Index, 0-100. Leave a pillar EMPTY if unknown: it is skipped and the other weights are re-normalised. At least 3 of 5 are needed.',
    inputs: [inp('A', 'A - Access (0-100)', 'score', 80, { optional: true, vf: (v, d) => d.A }), inp('R', 'R - Reliability (0-100)', 'score', 60, { optional: true, vf: (v, d) => d.R }),
      inp('F', 'F - Affordability (0-100)', 'score', 70, { optional: true, vf: (v, d) => d.F }), inp('H', 'H - Human impact (0-100)', 'score', 75, { optional: true, vf: (v, d) => d.H }),
      inp('E', 'E - Equity (0-100)', 'score', 65, { optional: true, vf: (v, d) => d.E })],
    calc: x => {
      const have = Object.keys(WEIGHTS).filter(k => x[k] !== null);
      need(have.length >= 3, 'Insufficient data: at least 3 of the 5 pillars are needed');
      have.forEach(k => need(x[k] >= 0 && x[k] <= 100, `${k} must be between 0 and 100`));
      const wsum = have.reduce((s, k) => s + WEIGHTS[k], 0), raw = have.reduce((s, k) => s + WEIGHTS[k] * x[k], 0), e = raw / wsum;
      return { value: r(e, 1), unit: '/ 100', label: 'EDI score', tone: edLevel(e),
        extra: [{ label: 'Level (<50 critical, 50-70 moderate, >70 strong)', value: edLevel(e) }, { label: 'Pillars used', value: `${have.length} of 5` }],
        steps: have.map(k => `${k}: ${WEIGHTS[k]} × ${x[k]} = ${f(WEIGHTS[k] * x[k])}`).concat([`Sum = ${f(raw)}`, `Weights used = ${f(wsum)}`, `EDI = ${f(raw)} / ${f(wsum)} = ${f(e, 1)}`]),
        note: have.length < 5 ? 'Estimated from incomplete data.' : 'Experimental score, not validated.' };
    } },
  { id: 'edi_access', cat: 'edi', name: 'A - Access score', expr: 'A = connected households ÷ total households × 100',
    desc: 'Share of households with an electricity connection (0-100).',
    inputs: [inp('con', 'Connected households', 'households', 420), inp('tot', 'Total households', 'households', 500)],
    calc: x => { pos(x.tot, 'Total households'); need(x.con >= 0 && x.con <= x.tot, 'Connected cannot exceed total'); const a = x.con / x.tot * 100;
      return { value: r(a, 1), unit: '/ 100', label: 'A - Access', steps: [`A = ${x.con} ÷ ${x.tot} × 100 = ${f(a, 1)}`] }; } },
  { id: 'edi_rel', cat: 'edi', name: 'R - Reliability score', expr: 'R = supply hours per day ÷ 24 × 100',
    desc: 'Daily supply hours converted to a 0-100 score.',
    inputs: [inp('h', 'Supply hours per day', 'h', 14, { vf: v => v.supply_hours })],
    calc: x => { need(x.h >= 0 && x.h <= 24, 'Hours must be between 0 and 24'); const s = x.h / 24 * 100;
      return { value: r(s, 1), unit: '/ 100', label: 'R - Reliability', steps: [`R = ${x.h} ÷ 24 × 100 = ${f(s, 1)}`] }; } },
  { id: 'edi_aff', cat: 'edi', name: 'F - Affordability score', expr: 'F = 100 − (burden% − 2) ÷ 13 × 100, limited to 0-100',
    desc: 'Energy burden of 2% of income or less scores 100; 15% or more scores 0 (EDI experimental mapping).',
    inputs: [inp('b', 'Electricity spend as % of income', '%', 8, { vf: v => v.cost_pct_income })],
    calc: x => { pct(x.b, 'Burden'); const s = clip(100 - (x.b - 2) / 13 * 100);
      return { value: r(s, 1), unit: '/ 100', label: 'F - Affordability', steps: [`F = 100 − (${x.b} − 2) ÷ 13 × 100 = ${f(100 - (x.b - 2) / 13 * 100, 1)}`, `Limited to 0-100 → ${f(s, 1)}`] }; } },
  { id: 'edi_priority', cat: 'edi', name: 'Priority score', expr: 'Priority = (100 − EDI) × log10(population + 10)',
    desc: 'Ranks villages: low EDI and large population come first.',
    inputs: [inp('e', 'EDI score', '/100', 45), inp('p', 'Population', 'people', 1800, { vf: v => v.population })],
    calc: x => { need(x.e >= 0 && x.e <= 100, 'EDI must be 0-100'); need(x.p >= 0, 'Population cannot be negative'); const s = (100 - x.e) * Math.log10(x.p + 10);
      return { value: r(s, 1), unit: 'points', label: 'Priority', steps: [`(100 − ${x.e}) × log10(${x.p} + 10) = ${f(100 - x.e)} × ${f(Math.log10(x.p + 10), 3)} = ${f(s, 1)}`] }; } },
  { id: 'edi_invest', cat: 'edi', name: 'Investment value score', expr: 'Value = (100 − EDI) × (population ÷ 1000) × impact ÷ cost (₹ lakh)',
    desc: 'Which village gives the most improvement per rupee. Impact is 0-10 and is an assumption.',
    inputs: [inp('e', 'EDI score', '/100', 45), inp('p', 'Population', 'people', 1800, { vf: v => v.population }), inp('i', 'Expected impact (0-10)', 'factor', 1, { vf: v => v.expected_impact }),
      inp('c', 'Project cost', '₹ lakh', 35, { vf: v => v.project_cost_lakh })],
    calc: x => { pos(x.c, 'Cost'); const s = (100 - x.e) * (x.p / 1000) * x.i / x.c;
      return { value: r(s, 2), unit: 'points per ₹ lakh', label: 'Investment value', steps: [`(100 − ${x.e}) × (${x.p} ÷ 1000) × ${x.i} ÷ ${x.c} = ${f(s)}`], note: 'Costs and impact are planning assumptions.' }; } },
  { id: 'edi_conf', cat: 'edi', name: 'Data confidence score', expr: 'Confidence = 35·verified + 20·source + freshness (25/12/4/0) + 20·(pillars filled ÷ 5)',
    desc: 'How much to trust a record, 0-100. High needs verified + real source + date and score ≥ 70.',
    inputs: [inp('ver', 'Verified against original source?', '', 1, { type: 'select', options: [[1, 'Yes'], [0, 'No']] }), inp('src', 'Real source recorded?', '', 1, { type: 'select', options: [[1, 'Yes'], [0, 'No']] }),
      inp('fr', 'Data age', '', 25, { type: 'select', options: [[25, 'Up to 1 year (fresh)'], [12, '1-2 years (aging)'], [4, 'Older than 2 years (stale)'], [0, 'Date unknown']] }), inp('n', 'Pillars with data (0-5)', 'of 5', 5)],
    calc: x => { need(x.n >= 0 && x.n <= 5, 'Pillars must be 0-5'); const s = 35 * x.ver + 20 * x.src + x.fr + 20 * x.n / 5;
      return { value: Math.round(s), unit: '/ 100', label: 'Confidence', tone: s >= 70 ? 'strong' : s >= 40 ? 'moderate' : 'critical', steps: [`35×${x.ver} + 20×${x.src} + ${x.fr} + 20×${x.n}/5 = ${f(s, 0)}`] }; } },

  // ---------------- Access ----------------
  { id: 'acc_rate', cat: 'access', name: 'Electrification rate', expr: 'Rate % = connected households ÷ total households × 100',
    desc: 'How many households have a connection.',
    inputs: [inp('con', 'Connected households', 'households', 420), inp('tot', 'Total households', 'households', 500)],
    calc: x => { pos(x.tot, 'Total households'); need(x.con >= 0 && x.con <= x.tot, 'Connected cannot exceed total'); const a = x.con / x.tot * 100;
      return { value: r(a, 1), unit: '%', label: 'Electrification rate', extra: [{ label: 'Households without connection', value: x.tot - x.con }], steps: [`${x.con} ÷ ${x.tot} × 100 = ${f(a, 1)}%`],
        note: 'A connection is not the same as usable, reliable supply.' }; } },
  { id: 'acc_gap', cat: 'access', name: 'People without access', expr: 'Unserved people = (total − connected households) × persons per household',
    desc: 'Estimate of people living in unconnected households.',
    inputs: [inp('con', 'Connected households', 'households', 420), inp('tot', 'Total households', 'households', 500), inp('m', 'Persons per household', 'persons', 4.8)],
    calc: x => { need(x.con >= 0 && x.con <= x.tot, 'Connected cannot exceed total'); const u = (x.tot - x.con) * x.m;
      return { value: Math.round(u), unit: 'people', label: 'Unserved people (estimate)', steps: [`(${x.tot} − ${x.con}) × ${x.m} = ${f(u, 0)}`] }; } },
  { id: 'acc_target', cat: 'access', name: 'New connections needed', expr: 'Needed = ⌈ target% × total households − connected ⌉',
    desc: 'Connections required to reach an access target.',
    inputs: [inp('con', 'Connected households', 'households', 420), inp('tot', 'Total households', 'households', 500), inp('t', 'Target access', '%', 100)],
    calc: x => { pos(x.tot, 'Total households'); pct(x.t, 'Target'); const n = Math.max(0, Math.ceil(x.t / 100 * x.tot - x.con));
      return { value: n, unit: 'connections', label: 'New connections needed', steps: [`⌈${x.t}% × ${x.tot} − ${x.con}⌉ = ${n}`] }; } },
  { id: 'acc_cost', cat: 'access', name: 'Connection programme cost', expr: 'Cost = new connections × cost per connection',
    desc: 'Budget for extending the grid to unconnected households.',
    inputs: [inp('n', 'New connections', 'connections', 80), inp('c', 'Cost per connection', '₹', 12000)],
    calc: x => { need(x.n >= 0 && x.c >= 0, 'Values cannot be negative'); const t = x.n * x.c;
      return { value: r(t / 100000, 2), unit: '₹ lakh', label: 'Programme cost', extra: [{ label: 'In rupees', value: `₹${t.toLocaleString('en-IN')}` }], steps: [`${x.n} × ₹${x.c} = ₹${t}`, `₹${t} ÷ 1,00,000 = ${f(t / 100000)} lakh`] }; } },

  // ---------------- Reliability ----------------
  { id: 'rel_saifi', cat: 'rel', name: 'SAIFI - interruption frequency', expr: 'SAIFI = Σ customers interrupted ÷ total customers',
    desc: 'Average number of interruptions per customer in the period. If every event hits the same number of customers: events × affected ÷ total.',
    inputs: [inp('tc', 'Total customers', 'customers', 1000), inp('ev', 'Number of interruptions', 'events', 24), inp('af', 'Average customers affected per interruption', 'customers', 400)],
    calc: x => { pos(x.tc, 'Total customers'); const s = x.ev * x.af / x.tc;
      return { value: r(s, 2), unit: 'interruptions / customer', label: 'SAIFI', steps: [`${x.ev} × ${x.af} ÷ ${x.tc} = ${f(s)}`], note: 'Lower is better.' }; } },
  { id: 'rel_saidi', cat: 'rel', name: 'SAIDI - outage duration', expr: 'SAIDI = Σ (duration × customers interrupted) ÷ total customers',
    desc: 'Average outage minutes per customer in the period.',
    inputs: [inp('tc', 'Total customers', 'customers', 1000), inp('ev', 'Number of interruptions', 'events', 24), inp('af', 'Average customers affected', 'customers', 400), inp('d', 'Average duration', 'minutes', 90)],
    calc: x => { pos(x.tc, 'Total customers'); const s = x.ev * x.af * x.d / x.tc;
      return { value: r(s, 1), unit: 'min / customer', label: 'SAIDI', extra: [{ label: 'In hours', value: f(s / 60) + ' h' }], steps: [`${x.ev} × ${x.af} × ${x.d} ÷ ${x.tc} = ${f(s, 1)} min`], note: 'Lower is better.' }; } },
  { id: 'rel_caidi', cat: 'rel', name: 'CAIDI - average restoration time', expr: 'CAIDI = SAIDI ÷ SAIFI',
    desc: 'Average time to restore supply after one interruption.',
    inputs: [inp('sd', 'SAIDI', 'minutes', 2160), inp('sf', 'SAIFI', 'interruptions', 9.6)],
    calc: x => { pos(x.sf, 'SAIFI'); const s = x.sd / x.sf; return { value: r(s, 1), unit: 'min / interruption', label: 'CAIDI', steps: [`${x.sd} ÷ ${x.sf} = ${f(s, 1)} min`] }; } },
  { id: 'rel_asai', cat: 'rel', name: 'ASAI - supply availability index', expr: 'ASAI % = (1 − SAIDI ÷ (days × 24 × 60)) × 100',
    desc: 'Share of time that supply was available.',
    inputs: [inp('sd', 'SAIDI in the period', 'minutes', 2160), inp('dy', 'Days in the period', 'days', 365)],
    calc: x => { pos(x.dy, 'Days'); const a = (1 - x.sd / (x.dy * 1440)) * 100; need(a >= 0, 'SAIDI is larger than the whole period');
      return { value: r(a, 3), unit: '%', label: 'ASAI', steps: [`(1 − ${x.sd} ÷ (${x.dy} × 1440)) × 100 = ${f(a, 3)}%`] }; } },
  { id: 'rel_avail', cat: 'rel', name: 'Supply availability & outage hours', expr: 'Availability % = supply hours ÷ 24 × 100; outage = 24 − supply',
    desc: 'Daily supply converted to availability and monthly / yearly outage.',
    inputs: [inp('h', 'Supply hours per day', 'h', 14, { vf: v => v.supply_hours })],
    calc: x => { need(x.h >= 0 && x.h <= 24, 'Hours must be between 0 and 24'); const a = x.h / 24 * 100, o = 24 - x.h;
      return { value: r(a, 1), unit: '%', label: 'Availability', extra: [{ label: 'Outage per day', value: f(o, 1) + ' h' }, { label: 'Outage per month (30 d)', value: f(o * 30, 0) + ' h' }, { label: 'Outage per year', value: f(o * 365, 0) + ' h' }],
        steps: [`${x.h} ÷ 24 × 100 = ${f(a, 1)}%`, `Outage = 24 − ${x.h} = ${f(o, 1)} h/day`] }; } },
  { id: 'rel_ens', cat: 'rel', name: 'Energy not served (ENS)', expr: 'ENS (kWh) = average load (kW) × outage hours',
    desc: 'Electricity that customers wanted but did not receive.',
    inputs: [inp('l', 'Average load that was interrupted', 'kW', 150), inp('h', 'Outage hours in the period', 'h', 120)],
    calc: x => { need(x.l >= 0 && x.h >= 0, 'Values cannot be negative'); const e = x.l * x.h; return { value: r(e, 1), unit: 'kWh', label: 'Energy not served', steps: [`${x.l} × ${x.h} = ${f(e, 1)} kWh`] }; } },

  // ---------------- Affordability ----------------
  { id: 'aff_burden', cat: 'aff', name: 'Energy burden', expr: 'Burden % = electricity expenditure ÷ household income × 100',
    desc: 'Share of income spent on electricity. 10% is only a common planning reference, not a universal threshold.',
    inputs: [inp('b', 'Monthly electricity expenditure', '₹', 1500), inp('i', 'Monthly household income', '₹', 15000)],
    calc: x => { pos(x.i, 'Income'); const s = x.b / x.i * 100;
      return { value: r(s, 1), unit: '% of income', label: 'Energy burden', tone: s > 15 ? 'critical' : s > 10 ? 'moderate' : 'strong', steps: [`${x.b} ÷ ${x.i} × 100 = ${f(s, 1)}%`],
        note: s > 10 ? 'Above the 10% planning reference.' : 'At or below the 10% planning reference.' }; } },
  { id: 'aff_bill', cat: 'aff', name: 'Monthly electricity bill', expr: 'Bill = (fixed charge + units × rate) × (1 + duty%)',
    desc: 'Simple flat-rate bill. Real tariffs have slabs: use your DISCOM tariff order.',
    inputs: [inp('fx', 'Fixed charge', '₹', 120), inp('u', 'Units used', 'kWh', 150), inp('rt', 'Rate per unit', '₹/kWh', 6), inp('d', 'Duty / tax', '%', 5)],
    calc: x => { need(x.u >= 0 && x.rt >= 0 && x.fx >= 0 && x.d >= 0, 'Values cannot be negative'); const sub = x.fx + x.u * x.rt, t = sub * (1 + x.d / 100);
      return { value: r(t, 2), unit: '₹', label: 'Monthly bill', extra: [{ label: 'Effective cost per unit', value: x.u ? '₹' + f(t / x.u) : '-' }], steps: [`Subtotal = ${x.fx} + ${x.u} × ${x.rt} = ${f(sub)}`, `Total = ${f(sub)} × (1 + ${x.d}%) = ${f(t)}`] }; } },
  { id: 'aff_eff', cat: 'aff', name: 'Effective cost per kWh', expr: 'Cost per kWh = total bill ÷ units consumed',
    desc: 'What a household really pays per unit including fixed charges.',
    inputs: [inp('b', 'Total bill', '₹', 1200), inp('u', 'Units consumed', 'kWh', 150)],
    calc: x => { pos(x.u, 'Units'); const c = x.b / x.u; return { value: r(c, 2), unit: '₹/kWh', label: 'Effective cost', steps: [`${x.b} ÷ ${x.u} = ${f(c)}`] }; } },
  { id: 'aff_subsidy', cat: 'aff', name: 'Subsidy needed for a target burden', expr: 'Subsidy = bill − target% × income',
    desc: 'Monthly support that brings a household down to a chosen energy burden.',
    inputs: [inp('b', 'Monthly bill', '₹', 1500), inp('i', 'Monthly income', '₹', 15000), inp('t', 'Target burden', '%', 6)],
    calc: x => { pos(x.i, 'Income'); pct(x.t, 'Target'); const s = Math.max(0, x.b - x.t / 100 * x.i);
      return { value: r(s, 2), unit: '₹ / month', label: 'Subsidy needed', extra: [{ label: 'Per year', value: '₹' + f(s * 12, 0) }], steps: [`${x.b} − ${x.t}% × ${x.i} = ${f(s)}`] }; } },
  { id: 'aff_2m', cat: 'aff', name: 'Energy poverty check (2M rule)', expr: 'Energy poor if burden > 2 × median burden',
    desc: 'Compares a household with the median burden of its region.',
    inputs: [inp('b', 'Household burden', '%', 14), inp('m', 'Median burden of region', '%', 5)],
    calc: x => { pos(x.m, 'Median'); const p = x.b > 2 * x.m; return { value: p ? 'Energy poor' : 'Not energy poor', unit: '', label: 'Result', tone: p ? 'critical' : 'strong', steps: [`2 × ${x.m}% = ${f(2 * x.m)}%`, `${x.b}% ${p ? '>' : '≤'} ${f(2 * x.m)}%`], note: 'Needs a defensible regional median.' }; } },

  // ---------------- Electrical basics ----------------
  { id: 'el_energy', cat: 'elec', name: 'Energy consumed', expr: 'Energy (kWh) = power (kW) × time (h)',
    desc: 'Units used by a device.',
    inputs: [inp('p', 'Power', 'kW', 1.5), inp('h', 'Time', 'hours', 6)],
    calc: x => { const e = x.p * x.h; return { value: r(e, 3), unit: 'kWh', label: 'Energy', steps: [`${x.p} × ${x.h} = ${f(e, 3)} kWh`] }; } },
  { id: 'el_appl', cat: 'elec', name: 'Appliance monthly units & cost', expr: 'kWh/month = watts × hours/day × days ÷ 1000',
    desc: 'Electricity used and cost of one appliance.',
    inputs: [inp('w', 'Power rating', 'W', 75), inp('h', 'Hours per day', 'h', 8), inp('d', 'Days per month', 'days', 30), inp('rt', 'Rate per unit', '₹/kWh', 6)],
    calc: x => { const e = x.w * x.h * x.d / 1000; return { value: r(e, 2), unit: 'kWh / month', label: 'Monthly energy', extra: [{ label: 'Monthly cost', value: '₹' + f(e * x.rt) }], steps: [`${x.w} × ${x.h} × ${x.d} ÷ 1000 = ${f(e)} kWh`, `${f(e)} × ${x.rt} = ₹${f(e * x.rt)}`] }; } },
  { id: 'el_p1', cat: 'elec', name: 'Power - single phase', expr: 'P (kW) = V × I × pf ÷ 1000',
    desc: 'Real power in a single-phase circuit.',
    inputs: [inp('v', 'Voltage', 'V', 230), inp('i', 'Current', 'A', 10), inp('pf', 'Power factor', '0-1', 0.9)],
    calc: x => { need(x.pf > 0 && x.pf <= 1, 'Power factor must be between 0 and 1'); const p = x.v * x.i * x.pf / 1000; return { value: r(p, 3), unit: 'kW', label: 'Real power', steps: [`${x.v} × ${x.i} × ${x.pf} ÷ 1000 = ${f(p, 3)} kW`] }; } },
  { id: 'el_p3', cat: 'elec', name: 'Power - three phase', expr: 'P (kW) = √3 × V(line) × I × pf ÷ 1000',
    desc: 'Real power in a three-phase circuit.',
    inputs: [inp('v', 'Line voltage', 'V', 415), inp('i', 'Line current', 'A', 30), inp('pf', 'Power factor', '0-1', 0.85)],
    calc: x => { need(x.pf > 0 && x.pf <= 1, 'Power factor must be between 0 and 1'); const p = Math.sqrt(3) * x.v * x.i * x.pf / 1000; return { value: r(p, 2), unit: 'kW', label: 'Real power', steps: [`1.732 × ${x.v} × ${x.i} × ${x.pf} ÷ 1000 = ${f(p)} kW`] }; } },
  { id: 'el_i', cat: 'elec', name: 'Current from power', expr: 'I = P × 1000 ÷ (V × pf)',
    desc: 'Current drawn by a single-phase load (for wire and breaker checks).',
    inputs: [inp('p', 'Power', 'kW', 2), inp('v', 'Voltage', 'V', 230), inp('pf', 'Power factor', '0-1', 0.9)],
    calc: x => { pos(x.v, 'Voltage'); need(x.pf > 0 && x.pf <= 1, 'Power factor must be between 0 and 1'); const i = x.p * 1000 / (x.v * x.pf); return { value: r(i, 2), unit: 'A', label: 'Current', steps: [`${x.p} × 1000 ÷ (${x.v} × ${x.pf}) = ${f(i)} A`] }; } },
  { id: 'el_ohm', cat: 'elec', name: "Ohm's law & I²R loss", expr: 'V = I × R ; P loss = I² × R',
    desc: 'Voltage across a resistance and the heat lost in it.',
    inputs: [inp('i', 'Current', 'A', 20), inp('rr', 'Resistance', 'Ω', 0.5)],
    calc: x => { const v = x.i * x.rr, p = x.i * x.i * x.rr; return { value: r(v, 2), unit: 'V', label: 'Voltage drop', extra: [{ label: 'Power lost as heat', value: f(p / 1000, 3) + ' kW' }], steps: [`V = ${x.i} × ${x.rr} = ${f(v)} V`, `P = ${x.i}² × ${x.rr} = ${f(p)} W`] }; } },
  { id: 'el_pf', cat: 'elec', name: 'Power factor & kVAR', expr: 'pf = kW ÷ kVA ; kVAR = √(kVA² − kW²)',
    desc: 'How efficiently apparent power is used.',
    inputs: [inp('kw', 'Real power', 'kW', 80), inp('kva', 'Apparent power', 'kVA', 100)],
    calc: x => { pos(x.kva, 'kVA'); need(x.kw <= x.kva && x.kw >= 0, 'kW cannot exceed kVA'); const pf = x.kw / x.kva, q = Math.sqrt(x.kva ** 2 - x.kw ** 2);
      return { value: r(pf, 3), unit: 'pf', label: 'Power factor', extra: [{ label: 'Reactive power', value: f(q) + ' kVAR' }], steps: [`${x.kw} ÷ ${x.kva} = ${f(pf, 3)}`, `√(${x.kva}² − ${x.kw}²) = ${f(q)} kVAR`] }; } },
  { id: 'el_vdrop', cat: 'elec', name: 'Voltage drop in a line', expr: 'Drop = 2 × I × r × L (single phase) ; % = drop ÷ V × 100',
    desc: 'Why far-away villages get weak voltage. r = conductor resistance per km.',
    inputs: [inp('i', 'Current', 'A', 25), inp('l', 'Line length (one way)', 'km', 1.5), inp('rk', 'Resistance', 'Ω/km', 1.2), inp('v', 'Supply voltage', 'V', 230)],
    calc: x => { pos(x.v, 'Voltage'); const d = 2 * x.i * x.rk * x.l, p = d / x.v * 100;
      return { value: r(p, 2), unit: '% drop', label: 'Voltage drop', tone: p > 6 ? 'critical' : p > 3 ? 'moderate' : 'strong', extra: [{ label: 'Drop', value: f(d) + ' V' }, { label: 'Voltage at far end', value: f(x.v - d) + ' V' }],
        steps: [`2 × ${x.i} × ${x.rk} × ${x.l} = ${f(d)} V`, `${f(d)} ÷ ${x.v} × 100 = ${f(p)}%`], note: 'Many codes allow roughly 5-6%; check your local standard.' }; } },
  { id: 'el_tr', cat: 'elec', name: 'Transformer loading', expr: 'Loading % = load (kVA) ÷ rating (kVA) × 100',
    desc: 'Overloaded transformers cause outages. Above ~80-100% needs attention.',
    inputs: [inp('l', 'Connected / peak load', 'kVA', 85), inp('c', 'Transformer rating', 'kVA', 100)],
    calc: x => { pos(x.c, 'Rating'); const s = x.l / x.c * 100; return { value: r(s, 1), unit: '%', label: 'Transformer loading', tone: s > 100 ? 'critical' : s > 80 ? 'moderate' : 'strong', steps: [`${x.l} ÷ ${x.c} × 100 = ${f(s, 1)}%`] }; } },

  // ---------------- Load & demand ----------------
  { id: 'ld_lf', cat: 'load', name: 'Load factor', expr: 'Load factor = energy ÷ (peak demand × hours)',
    desc: 'How evenly electricity is used (1 = flat load).',
    inputs: [inp('e', 'Energy used', 'kWh', 9000), inp('pk', 'Peak demand', 'kW', 25), inp('h', 'Hours in period', 'h', 720)],
    calc: x => { pos(x.pk * x.h, 'Peak × hours'); const l = x.e / (x.pk * x.h); return { value: r(l, 3), unit: '', label: 'Load factor', extra: [{ label: 'As %', value: f(l * 100, 1) + '%' }], steps: [`${x.e} ÷ (${x.pk} × ${x.h}) = ${f(l, 3)}`] }; } },
  { id: 'ld_df', cat: 'load', name: 'Demand factor', expr: 'Demand factor = maximum demand ÷ connected load',
    desc: 'Not everything runs at once.',
    inputs: [inp('md', 'Maximum demand', 'kW', 30), inp('cl', 'Connected load', 'kW', 80)],
    calc: x => { pos(x.cl, 'Connected load'); const d = x.md / x.cl; return { value: r(d, 3), unit: '', label: 'Demand factor', steps: [`${x.md} ÷ ${x.cl} = ${f(d, 3)}`] }; } },
  { id: 'ld_div', cat: 'load', name: 'Diversity factor', expr: 'Diversity = Σ individual maximum demands ÷ system maximum demand',
    desc: 'Always ≥ 1. Higher means loads peak at different times.',
    inputs: [inp('s', 'Sum of individual max demands', 'kW', 120), inp('m', 'Maximum demand of the whole system', 'kW', 80)],
    calc: x => { pos(x.m, 'System maximum'); const d = x.s / x.m; return { value: r(d, 3), unit: '', label: 'Diversity factor', steps: [`${x.s} ÷ ${x.m} = ${f(d, 3)}`] }; } },
  { id: 'ld_cf', cat: 'load', name: 'Capacity utilisation factor (CUF)', expr: 'CUF % = annual energy ÷ (capacity kW × 8760) × 100',
    desc: 'Output of a plant compared with running at full power all year.',
    inputs: [inp('e', 'Annual energy', 'kWh', 160000), inp('c', 'Installed capacity', 'kW', 100)],
    calc: x => { pos(x.c, 'Capacity'); const c = x.e / (x.c * 8760) * 100; return { value: r(c, 2), unit: '%', label: 'CUF', steps: [`${x.e} ÷ (${x.c} × 8760) × 100 = ${f(c)}%`] }; } },
  { id: 'ld_grow', cat: 'load', name: 'Demand growth projection', expr: 'Demand(n) = Demand(0) × (1 + g)ⁿ',
    desc: 'Plan capacity for future demand. Growth rate is an assumption.',
    inputs: [inp('d', 'Present demand', 'kW', 60), inp('g', 'Yearly growth', '%', 6), inp('n', 'Years', 'years', 10)],
    calc: x => { need(x.n >= 0, 'Years cannot be negative'); const d = x.d * Math.pow(1 + x.g / 100, x.n); return { value: r(d, 2), unit: 'kW', label: `Demand after ${x.n} years`, steps: [`${x.d} × (1 + ${x.g}%)^${x.n} = ${f(d)} kW`] }; } },

  // ---------------- Solar & storage ----------------
  { id: 'sol_size', cat: 'solar', name: 'Solar array size', expr: 'kWp = daily energy (kWh) ÷ (peak sun hours × performance ratio)',
    desc: 'Panel capacity needed for a daily need. Peak sun hours: use local solar data.',
    inputs: [inp('d', 'Daily energy need', 'kWh/day', 20), inp('psh', 'Peak sun hours', 'h/day', 5), inp('pr', 'Performance ratio', '0-1', 0.75)],
    calc: x => { pos(x.psh, 'Peak sun hours'); need(x.pr > 0 && x.pr <= 1, 'Performance ratio must be between 0 and 1'); const k = x.d / (x.psh * x.pr);
      return { value: r(k, 2), unit: 'kWp', label: 'Array size', steps: [`${x.d} ÷ (${x.psh} × ${x.pr}) = ${f(k)} kWp`], note: 'Feasibility (land, grid, legal) must be checked separately.' }; } },
  { id: 'sol_panels', cat: 'solar', name: 'Number of panels & area', expr: 'Panels = ⌈ kWp × 1000 ÷ panel watts ⌉ ; area = panels × panel area',
    desc: 'How many panels and how much roof / land.',
    inputs: [inp('k', 'Array size', 'kWp', 5.3), inp('w', 'Panel rating', 'W', 540), inp('a', 'Area of one panel', 'm²', 2.6)],
    calc: x => { pos(x.w, 'Panel watts'); const n = Math.ceil(x.k * 1000 / x.w); return { value: n, unit: 'panels', label: 'Panels', extra: [{ label: 'Area needed', value: f(n * x.a, 1) + ' m²' }], steps: [`⌈${x.k} × 1000 ÷ ${x.w}⌉ = ${n}`, `${n} × ${x.a} = ${f(n * x.a, 1)} m²`] }; } },
  { id: 'sol_gen', cat: 'solar', name: 'Annual solar generation', expr: 'Energy (kWh/yr) = kWp × peak sun hours × 365 × performance ratio',
    desc: 'Expected yearly output (first year, before panel ageing).',
    inputs: [inp('k', 'Array size', 'kWp', 10), inp('psh', 'Peak sun hours', 'h/day', 5), inp('pr', 'Performance ratio', '0-1', 0.75), inp('rt', 'Value per unit', '₹/kWh', 6)],
    calc: x => { const e = x.k * x.psh * 365 * x.pr; return { value: Math.round(e), unit: 'kWh / year', label: 'Annual generation', extra: [{ label: 'Value per year', value: '₹' + Math.round(e * x.rt).toLocaleString('en-IN') }, { label: 'CUF', value: f(e / (x.k * 8760) * 100) + '%' }], steps: [`${x.k} × ${x.psh} × 365 × ${x.pr} = ${f(e, 0)} kWh`] }; } },
  { id: 'sol_batt', cat: 'solar', name: 'Battery size', expr: 'Battery (kWh) = daily load × autonomy days ÷ (DoD × efficiency)',
    desc: 'Storage so supply continues without sun.',
    inputs: [inp('d', 'Daily load to back up', 'kWh/day', 20), inp('a', 'Autonomy', 'days', 1), inp('dod', 'Usable depth of discharge', '0-1', 0.8), inp('eff', 'Round-trip efficiency', '0-1', 0.9)],
    calc: x => { need(x.dod > 0 && x.dod <= 1 && x.eff > 0 && x.eff <= 1, 'DoD and efficiency must be between 0 and 1'); const b = x.d * x.a / (x.dod * x.eff);
      return { value: r(b, 2), unit: 'kWh', label: 'Battery capacity', steps: [`${x.d} × ${x.a} ÷ (${x.dod} × ${x.eff}) = ${f(b)} kWh`] }; } },
  { id: 'sol_inv', cat: 'solar', name: 'Inverter size', expr: 'Inverter kW = peak load × safety factor',
    desc: 'Inverter must cover simultaneous peak load with margin.',
    inputs: [inp('p', 'Peak load', 'kW', 8), inp('s', 'Safety factor', '×', 1.25)],
    calc: x => { need(x.s >= 1, 'Safety factor must be at least 1'); const k = x.p * x.s; return { value: r(k, 2), unit: 'kW', label: 'Inverter', steps: [`${x.p} × ${x.s} = ${f(k)} kW`] }; } },
  { id: 'sol_mg', cat: 'solar', name: 'Village solar microgrid sizing', expr: 'Demand = households × kWh/hh/day ÷ (1 − losses) ; kWp = demand ÷ (PSH × PR) ; battery = demand × autonomy ÷ (DoD × η)',
    desc: 'First-pass sizing for a village mini-grid. Planning estimate only.',
    inputs: [inp('hh', 'Households', 'households', 120), inp('kh', 'Use per household', 'kWh/day', 1.2), inp('ls', 'Distribution losses', '%', 10), inp('psh', 'Peak sun hours', 'h/day', 5), inp('pr', 'Performance ratio', '0-1', 0.75),
      inp('a', 'Battery autonomy', 'days', 1), inp('dod', 'Depth of discharge', '0-1', 0.8), inp('eff', 'Round-trip efficiency', '0-1', 0.9)],
    calc: x => { need(x.ls >= 0 && x.ls < 100, 'Losses must be 0-99%'); pos(x.psh * x.pr, 'Sun hours × PR'); need(x.dod > 0 && x.eff > 0, 'DoD and efficiency must be above 0');
      const dem = x.hh * x.kh / (1 - x.ls / 100), k = dem / (x.psh * x.pr), b = dem * x.a / (x.dod * x.eff);
      return { value: r(k, 1), unit: 'kWp solar', label: 'Array size', extra: [{ label: 'Daily demand incl. losses', value: f(dem, 1) + ' kWh' }, { label: 'Battery', value: f(b, 1) + ' kWh' }],
        steps: [`Demand = ${x.hh} × ${x.kh} ÷ (1 − ${x.ls}%) = ${f(dem, 1)} kWh/day`, `kWp = ${f(dem, 1)} ÷ (${x.psh} × ${x.pr}) = ${f(k, 1)}`, `Battery = ${f(dem, 1)} × ${x.a} ÷ (${x.dod} × ${x.eff}) = ${f(b, 1)} kWh`], note: 'Estimate. Needs site survey, load profile and costing.' }; } },

  // ---------------- Wind ----------------
  { id: 'wind_p', cat: 'wind', name: 'Wind turbine power', expr: 'P = 0.5 × ρ × A × v³ × Cp , A = π × (D/2)²',
    desc: 'Power available to a turbine. Betz limit: Cp can never exceed 0.593.',
    inputs: [inp('d', 'Rotor diameter', 'm', 20), inp('v', 'Wind speed', 'm/s', 7), inp('cp', 'Power coefficient Cp', '≤0.593', 0.4), inp('rho', 'Air density', 'kg/m³', 1.225)],
    calc: x => { need(x.cp > 0 && x.cp <= 0.593, 'Cp must be above 0 and at most 0.593 (Betz limit)'); pos(x.d, 'Diameter'); const a = Math.PI * (x.d / 2) ** 2, p = 0.5 * x.rho * a * x.v ** 3 * x.cp;
      return { value: r(p / 1000, 2), unit: 'kW', label: 'Turbine power', extra: [{ label: 'Swept area', value: f(a, 1) + ' m²' }], steps: [`A = π × (${x.d}/2)² = ${f(a, 1)} m²`, `P = 0.5 × ${x.rho} × ${f(a, 1)} × ${x.v}³ × ${x.cp} = ${f(p, 0)} W`], note: 'Power rises with the CUBE of wind speed.' }; } },

  // ---------------- Finance ----------------
  { id: 'fin_net', cat: 'fin', name: 'Cost after subsidy', expr: 'Net cost = project cost × (1 − subsidy%)',
    desc: 'Subsidy % must come from the actual scheme.',
    inputs: [inp('c', 'Project cost', '₹ lakh', 35, { vf: v => v.project_cost_lakh }), inp('s', 'Subsidy', '%', 30)],
    calc: x => { pct(x.s, 'Subsidy'); const n = x.c * (1 - x.s / 100); return { value: r(n, 2), unit: '₹ lakh', label: 'Net cost', steps: [`${x.c} × (1 − ${x.s}%) = ${f(n)}`] }; } },
  { id: 'fin_payback', cat: 'fin', name: 'Simple payback period', expr: 'Payback (years) = investment ÷ yearly net saving',
    desc: 'Ignores interest, ageing and replacement costs.',
    inputs: [inp('c', 'Investment', '₹', 500000), inp('s', 'Yearly saving (net of O&M)', '₹', 90000)],
    calc: x => { pos(x.s, 'Yearly saving'); const p = x.c / x.s; return { value: r(p, 1), unit: 'years', label: 'Payback', steps: [`${x.c} ÷ ${x.s} = ${f(p, 1)} years`] }; } },
  { id: 'fin_roi', cat: 'fin', name: 'Return on investment', expr: 'ROI % = (total gain − investment) ÷ investment × 100',
    desc: 'Total return over the project life.',
    inputs: [inp('g', 'Total gain over life', '₹', 1800000), inp('c', 'Investment', '₹', 500000)],
    calc: x => { pos(x.c, 'Investment'); const v = (x.g - x.c) / x.c * 100; return { value: r(v, 1), unit: '%', label: 'ROI', steps: [`(${x.g} − ${x.c}) ÷ ${x.c} × 100 = ${f(v, 1)}%`] }; } },
  { id: 'fin_crf', cat: 'fin', name: 'Capital recovery factor', expr: 'CRF = i(1+i)ⁿ ÷ ((1+i)ⁿ − 1)',
    desc: 'Converts a one-time cost into equal yearly payments.',
    inputs: [inp('i', 'Discount / interest rate', '%', 9), inp('n', 'Life', 'years', 25)],
    calc: x => { pos(x.n, 'Life'); const i = x.i / 100, c = i === 0 ? 1 / x.n : i * (1 + i) ** x.n / ((1 + i) ** x.n - 1); return { value: r(c, 4), unit: '', label: 'CRF', steps: [`CRF(${x.i}%, ${x.n}) = ${f(c, 4)}`] }; } },
  { id: 'fin_lcoe', cat: 'fin', name: 'LCOE - cost of electricity', expr: 'LCOE = (capex × CRF + yearly O&M) ÷ yearly kWh',
    desc: 'Simple levelised cost per unit. Ignores panel ageing and inflation.',
    inputs: [inp('cx', 'Capital cost', '₹', 500000), inp('om', 'Yearly O&M', '₹', 8000), inp('e', 'Yearly energy', 'kWh', 14000), inp('i', 'Discount rate', '%', 9), inp('n', 'Life', 'years', 25)],
    calc: x => { pos(x.e, 'Yearly energy'); pos(x.n, 'Life'); const i = x.i / 100, crf = i === 0 ? 1 / x.n : i * (1 + i) ** x.n / ((1 + i) ** x.n - 1), l = (x.cx * crf + x.om) / x.e;
      return { value: r(l, 2), unit: '₹/kWh', label: 'LCOE', steps: [`CRF = ${f(crf, 4)}`, `(${x.cx} × ${f(crf, 4)} + ${x.om}) ÷ ${x.e} = ${f(l)}`] }; } },
  { id: 'fin_npv', cat: 'fin', name: 'NPV and IRR (equal yearly cash flow)', expr: 'NPV = −investment + Σ cash ÷ (1+r)ᵗ ; IRR makes NPV = 0',
    desc: 'Positive NPV = project earns more than the discount rate.',
    inputs: [inp('c', 'Investment', '₹', 500000), inp('cf', 'Yearly net cash flow', '₹', 90000), inp('n', 'Years', 'years', 20), inp('d', 'Discount rate', '%', 9)],
    calc: x => { need(Number.isInteger(x.n) && x.n > 0 && x.n <= 60, 'Years must be a whole number from 1 to 60'); const pv = rate => { let s = 0; for (let t = 1; t <= x.n; t++) s += x.cf / (1 + rate) ** t; return s; };
      const npv = -x.c + pv(x.d / 100); let lo = -0.9, hi = 5, irr = null; if (pv(lo) - x.c > 0 && pv(hi) - x.c < 0) { for (let k = 0; k < 80; k++) { const m = (lo + hi) / 2; if (pv(m) - x.c > 0) lo = m; else hi = m; } irr = (lo + hi) / 2 * 100; }
      return { value: r(npv, 0), unit: '₹', label: 'NPV', tone: npv >= 0 ? 'strong' : 'critical', extra: [{ label: 'IRR', value: irr === null ? 'not defined' : f(irr, 2) + '%' }], steps: [`PV of cash flows = ${f(pv(x.d / 100), 0)}`, `NPV = −${x.c} + ${f(pv(x.d / 100), 0)} = ${f(npv, 0)}`] }; } },

  // ---------------- Grid losses ----------------
  { id: 'loss_td', cat: 'loss', name: 'T&D loss', expr: 'T&D loss % = (energy input − energy sold) ÷ energy input × 100',
    desc: 'Technical + commercial energy lost between source and customer.',
    inputs: [inp('i', 'Energy input to the network', 'kWh', 100000), inp('s', 'Energy sold / billed', 'kWh', 82000)],
    calc: x => { pos(x.i, 'Energy input'); need(x.s >= 0 && x.s <= x.i, 'Sold cannot exceed input'); const l = (x.i - x.s) / x.i * 100; return { value: r(l, 2), unit: '%', label: 'T&D loss', steps: [`(${x.i} − ${x.s}) ÷ ${x.i} × 100 = ${f(l)}%`] }; } },
  { id: 'loss_atc', cat: 'loss', name: 'AT&C loss', expr: 'AT&C % = (1 − billing efficiency × collection efficiency) × 100',
    desc: 'Billing efficiency = units billed ÷ units input. Collection efficiency = revenue collected ÷ revenue billed.',
    inputs: [inp('be', 'Billing efficiency', '%', 85), inp('ce', 'Collection efficiency', '%', 92)],
    calc: x => { pct(x.be, 'Billing efficiency'); pct(x.ce, 'Collection efficiency'); const l = (1 - x.be / 100 * x.ce / 100) * 100; return { value: r(l, 2), unit: '%', label: 'AT&C loss', steps: [`(1 − ${x.be}% × ${x.ce}%) × 100 = ${f(l)}%`] }; } },

  // ---------------- Human & climate impact ----------------
  { id: 'imp_co2', cat: 'impact', name: 'CO₂ avoided', expr: 'CO₂ (tonnes) = clean kWh × emission factor (tCO₂/MWh) ÷ 1000',
    desc: 'Grid emission factor is an ASSUMPTION: replace the default with the latest official value for your grid.',
    inputs: [inp('e', 'Clean energy generated', 'kWh/yr', 14000), inp('ef', 'Grid emission factor', 'tCO₂/MWh', 0.8)],
    calc: x => { need(x.ef >= 0, 'Factor cannot be negative'); const t = x.e * x.ef / 1000; return { value: r(t, 2), unit: 'tCO₂ / year', label: 'CO₂ avoided', steps: [`${x.e} × ${x.ef} ÷ 1000 = ${f(t)} t`], note: 'Default factor is only an example.' }; } },
  { id: 'imp_diesel', cat: 'impact', name: 'Diesel genset replaced', expr: 'Litres = kWh ÷ kWh per litre ; saving = litres × diesel price',
    desc: 'Fuel and money saved when solar replaces a diesel generator.',
    inputs: [inp('e', 'Energy now from diesel', 'kWh/yr', 8000), inp('k', 'Genset output per litre', 'kWh/L', 3), inp('p', 'Diesel price', '₹/L', 90)],
    calc: x => { pos(x.k, 'kWh per litre'); const l = x.e / x.k; return { value: Math.round(l), unit: 'litres / year', label: 'Diesel saved', extra: [{ label: 'Money saved', value: '₹' + Math.round(l * x.p).toLocaleString('en-IN') }], steps: [`${x.e} ÷ ${x.k} = ${f(l, 0)} L`, `${f(l, 0)} × ₹${x.p} = ₹${f(l * x.p, 0)}`] }; } },
  { id: 'imp_loss', cat: 'impact', name: 'Business loss from outages', expr: 'Loss = outage hours × businesses × loss per business-hour',
    desc: 'Rough economic cost of outages. Loss per hour must come from a survey: do not guess.',
    inputs: [inp('h', 'Outage hours per month', 'h', 60), inp('b', 'Affected businesses', 'businesses', 40), inp('l', 'Loss per business per hour', '₹', 80)],
    calc: x => { need(x.h >= 0 && x.b >= 0 && x.l >= 0, 'Values cannot be negative'); const m = x.h * x.b * x.l; return { value: Math.round(m), unit: '₹ / month', label: 'Estimated loss', extra: [{ label: 'Per year', value: '₹' + Math.round(m * 12).toLocaleString('en-IN') }], steps: [`${x.h} × ${x.b} × ${x.l} = ₹${f(m, 0)}`], note: 'Estimate based on the assumption you entered.' }; } },
  { id: 'imp_backup', cat: 'impact', name: 'School / health-centre backup', expr: 'Battery (kWh) = critical load (kW) × backup hours ÷ (DoD × efficiency)',
    desc: 'Backup power for essential loads such as vaccine fridge, lights and fans.',
    inputs: [inp('l', 'Critical load', 'kW', 1.2), inp('h', 'Backup hours needed', 'h', 8), inp('dod', 'Depth of discharge', '0-1', 0.8), inp('eff', 'Efficiency', '0-1', 0.9)],
    calc: x => { need(x.dod > 0 && x.eff > 0, 'DoD and efficiency must be above 0'); const b = x.l * x.h / (x.dod * x.eff); return { value: r(b, 2), unit: 'kWh', label: 'Backup battery', steps: [`${x.l} × ${x.h} ÷ (${x.dod} × ${x.eff}) = ${f(b)} kWh`] }; } },
];

// Turn raw form strings into numbers. Optional blank → null. Required blank → error.
export function run(fm, raw) {
  try {
    const x = {};
    for (const i of fm.inputs) {
      const s = raw[i.k];
      if (s === '' || s === null || s === undefined) { if (i.optional) { x[i.k] = null; continue; } throw new Error(`Enter a value for "${i.label}"`); }
      const n = Number(s); if (!Number.isFinite(n)) throw new Error(`"${i.label}" must be a number`); x[i.k] = n;
    }
    const out = fm.calc(x);
    if (typeof out.value === 'number' && !Number.isFinite(out.value)) throw new Error('Result is not a finite number: check the inputs');
    return out;
  } catch (e) { return { error: e.message }; }
}

export const defaults = fm => Object.fromEntries(fm.inputs.map(i => [i.k, String(i.def)]));
export const fromVillage = (fm, v) => { const d = toDims(v); const o = defaults(fm); for (const i of fm.inputs) if (i.vf) { const val = i.vf(v, d); o[i.k] = val === null || val === undefined || val === '' ? '' : String(r(Number(val), 2)); } return o; };  // unknown stays BLANK, never an invented default

export function sheetCsv() {
  const q = s => '"' + String(s).replace(/"/g, '""') + '"';
  const rows = [['Category', 'Formula', 'Expression', 'Inputs', 'Notes']];
  for (const fm of FORMULAS) rows.push([CATS.find(c => c[0] === fm.cat)[1], fm.name, fm.expr, fm.inputs.map(i => `${i.label} [${i.unit}]`).join('; '), fm.desc]);
  return '\ufeff' + rows.map(r2 => r2.map(q).join(',')).join('\r\n');
}
