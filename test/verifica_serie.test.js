const test = require('node:test');
const assert = require('node:assert');
const { verifica } = require('../strumenti/verifica_serie.js');

const cum = (da, a) => { let v = 1; const c = Array.from({ length: 70 }, (_, i) => { if (i) v *= 1 + 0.03 * Math.sin(i * 1.7) + 0.002; return v; }); return c.slice(da, a).map(x => ((x / c[da] - 1) * 100).toFixed(3)).join(','); };
const insieme = (da, a, n = 20) => Object.fromEntries(Array.from({ length: n }, (_, i) => ['I' + i, cum(da, a)]));
const api = f => `const a = 1;\nconst SERIE_FINE = '${f}';\nconst b = 2;\n`;
const OGGI = new Date('2026-12-23T10:00:00Z'), vecchia = { serie: insieme(0, 61), api: api('2026-10-31') }, buona = { serie: insieme(1, 62), api: api('2026-11-30') };

test('un mese in piu\', coerente: passa', () => assert.deepStrictEqual(verifica(vecchia, buona, OGGI).errori, []));
test('data nel formato italiano', () => assert.deepStrictEqual(verifica({ ...vecchia, api: api('31/10/2026') }, { ...buona, api: api('30/11/2026') }, OGGI).errori, []));
test('si ferma se qualcosa non torna', () => {
  const no = (x, oggi = OGGI) => assert.ok(verifica(vecchia, { ...buona, ...x }, oggi).errori.length);
  no({ api: api('2026-11-30') + '// altro' });
  no({ serie: insieme(0, 61) });                       // stessi mesi, data nuova
  no({ serie: insieme(1, 62, 10) });                   // meta' delle serie
  no({ serie: { ...insieme(1, 62), I3: '0.0,x' } });
  no({}, new Date('2027-01-05T10:00:00Z'));            // manca dicembre
});
test('strumenti appena nati e prodotti azzerati non bloccano', () => {
  const x = { ...buona, serie: { ...buona.serie, N1: '0.0', L1: '0.0,-99.9,-100.0,-100.0' } };
  assert.deepStrictEqual(verifica({ ...vecchia, serie: { ...vecchia.serie, L1: '0.0,-99.9,-100.0' } }, x, OGGI).errori, []);
});
