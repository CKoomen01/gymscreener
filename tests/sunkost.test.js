import test from 'node:test';
import assert from 'node:assert/strict';
import { scan } from '../scrapers/sunkost.js';

test('Sunkost: sider som ikke rekkes innen tidsbudsjettet beholder forrige pris', async (t) => {
  let now = 1.8e12;
  t.mock.method(Date, 'now', () => now);
  const page = '<script type="application/ld+json">{"@type":"Product","name":"Kreatin","sku":"1","offers":{"price":"99"}}</script>';
  let products = 0;
  const ctx = {
    log: () => {},
    previous: ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => ({ k: x, u: `https://sunkost.no/produkt/${x}/` })),
    text: async (url) => {
      if (url.includes('/kategori/')) return url.endsWith('trening/kreatin/') ? 'abcdef'.split('').map((x) => `<a href="https://sunkost.no/produkt/${x}/">`).join('') : '<p></p>';
      if (++products === 4) now += 12 * 60000;
      return page;
    },
  };
  const r = await scan({ id: 'sunkost', url: 'https://sunkost.no' }, ctx);
  assert.equal(r.raws.length, 4);
  assert.equal(r.keep.length, 2);
});
