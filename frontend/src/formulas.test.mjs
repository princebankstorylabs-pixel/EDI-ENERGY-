// Run: node src/formulas.test.mjs   (no install needed)
import assert from 'node:assert/strict';
import { FORMULAS, CATS, run, defaults, fromVillage, toDims, sheetCsv } from './formulas.js';
const F = id => FORMULAS.find(x => x.id === id);
const go = (id, over = {}) => run(F(id), { ...defaults(F(id)), ...over });
const ids = FORMULAS.map(x => x.id); assert.equal(new Set(ids).size, ids.length, 'unique ids');
for (const f of FORMULAS) { assert.ok(CATS.some(c => c[0] === f.cat), f.id + ' category'); const r = go(f.id); assert.ok(!r.error, f.id + ': ' + r.error); assert.ok(r.steps.length, f.id + ' steps'); }
// Blueprint example 80,60,70,75,65: 16+15+14+18.75+6.5 = 70.25 (the study notes say 69.75, which is an arithmetic slip)
let r = go('edi_score', { A: '80', R: '60', F: '70', H: '75', E: '65' }); assert.equal(r.value, 70.3); assert.match(r.steps.join(' '), /70\.25/);
// missing pillar re-normalised, same as backend; fewer than 3 -> error
r = go('edi_score', { E: '' }); assert.equal(r.value, +((0.2*80+0.25*60+0.2*70+0.25*75)/0.9).toFixed(1));
assert.ok(go('edi_score', { A: '', R: '', F: '' }).error);
assert.equal(go('aff_burden', { b: '1500', i: '15000' }).value, 10);          // blueprint example
assert.equal(go('rel_saifi').value, 9.6); assert.equal(go('rel_saidi').value, 864);
assert.equal(go('rel_caidi', { sd: '864', sf: '9.6' }).value, 90);
assert.equal(go('el_p1', { v: '230', i: '10', pf: '1' }).value, 2.3);
assert.equal(go('el_energy', { p: '2', h: '3' }).value, 6);
assert.equal(go('sol_size', { d: '20', psh: '5', pr: '0.8' }).value, 5);
assert.equal(go('sol_batt', { d: '10', a: '1', dod: '0.5', eff: '1' }).value, 20);
assert.equal(go('sol_gen', { k: '1', psh: '5', pr: '1' }).value, 1825);
assert.equal(go('fin_payback', { c: '500000', s: '100000' }).value, 5);
assert.equal(go('loss_atc', { be: '100', ce: '100' }).value, 0);
assert.equal(go('acc_target', { con: '420', tot: '500', t: '100' }).value, 80);
assert.ok(go('wind_p', { cp: '0.7' }).error, 'Betz limit');
assert.ok(go('acc_rate', { tot: '0' }).error, 'divide by zero guarded');
assert.ok(go('acc_rate', { con: 'abc' }).error, 'non-number');
assert.ok(go('aff_burden', { i: '' }).error, 'required blank');
const npv = go('fin_npv', { c: '1000', cf: '1000', n: '1', d: '0' }); assert.equal(npv.value, 0);
assert.ok(Math.abs(parseFloat(go('fin_npv', { c: '1000', cf: '1100', n: '1', d: '5' }).extra[0].value) - 10) < 0.01, 'IRR 10%');
// village prefill mirrors backend dims
const v = { access_pct: 80, supply_hours: 14.4, cost_pct_income: 8.5, clean_cooking_pct: 40, equity_pct: null, population: 1200 };
const d = toDims(v); assert.equal(d.R, 60); assert.equal(d.E, null); assert.equal(Math.round(d.F * 10) / 10, 50);
const pre = fromVillage(F('edi_score'), v); assert.equal(pre.A, '80'); assert.equal(pre.E, '', 'unknown village value stays blank, not an invented default');
console.log(FORMULAS.length + ' formulas OK; csv rows: ' + sheetCsv().split('\r\n').length);
