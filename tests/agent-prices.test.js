import test from 'node:test';
import assert from 'node:assert/strict';
import { applyPrices, checkInput, isFresh, START_PATHS } from '../core/agentPrices.js';
import { normalize } from '../core/normalize.js';

const pages = () => START_PATHS.map((path, i) => ({ path, n: 1, sum: 100 + i, last: 1, rows: `${i + 1};${100 + i};0` }));

test('avlesning med feil avskrift eller manglende sider avvises', () => {
  assert.deepEqual(checkInput({ pages: pages() }).errors, []);
  const bad = pages();
  bad[0].rows = '1;101;0';
  assert.match(checkInput({ pages: bad }).errors[0], /summen/);
  const two = pages();
  two[1].last = 2;
  assert.match(checkInput({ pages: two }).errors[0], /side 2/);
  assert.match(checkInput({ pages: pages().slice(1) }).errors[0], /Mangler/);
});

test('agentpriser oppdaterer kjente varer, og borte varer blir utsolgt', () => {
  const v = (p, st) => ({ id: 'x', f: null, fg: [], p, lp: null, st });
  const prev = [{ k: 'tights:1', s: 'tights', v: [v(200, 1), v(200, 0)] }, { k: 'tights:2', s: 'tights', v: [v(50, 1)] }];
  const data = { at: new Date().toISOString(), items: [{ id: '1', p: 150, lp: 200 }, { id: '9', p: 299, lp: null, n: 'BodyFuel Creatine Monohydrate 400g' }, { id: '10', p: 10, lp: null }] };
  const out = applyPrices({ id: 'tights', url: 'https://www.tights.no' }, prev, data, normalize);
  assert.deepEqual(out[0].v.map((x) => [x.p, x.lp, x.st]), [[150, 200, 1], [150, 200, 0]]);
  assert.equal(out[1].v[0].st, 0);
  assert.equal(out.length, 3);
  assert.equal(out[2].c, 'kreatin');
  assert.equal(out[2].g, 400);
  assert.equal(isFresh(data), true);
  assert.equal(isFresh({ ...data, at: '2026-01-01T00:00:00Z' }), false);
});
