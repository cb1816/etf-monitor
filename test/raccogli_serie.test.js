const test = require('node:test');
const assert = require('node:assert');
const R = require('../strumenti/raccogli_serie.js');

const punti = (inizio, n, f = i => i * 0.5) => { const [a, m] = inizio; return Array.from({ length: n }, (_, i) => [Date.UTC(a, m + i + 1, 0), f(i)]); };

test('finestra: ultimo mese chiuso e 5 anni prima', () => {
  assert.deepStrictEqual(R.finestra(new Date('2026-12-23T10:00:00Z')), { inizio: '2021-11-30', fine: '2026-11-30' });
  assert.deepStrictEqual(R.finestra(new Date('2027-01-02T10:00:00Z')), { inizio: '2021-12-31', fine: '2026-12-31' });
});
test('una serie entra solo se finisce nel mese giusto e non salta mesi', () => {
  const p = punti([2021, 10], 61);
  assert.strictEqual(R.daPunti(p, '2026-11-30').serie.split(',').length, 61);
  assert.strictEqual(R.daPunti(p.slice(0, -1), '2026-11-30').scarto, 'finisce prima');
  assert.strictEqual(R.daPunti(p.filter((_, i) => i !== 30), '2026-11-30').scarto, 'mesi mancanti');
  assert.strictEqual(R.daPunti([], '2026-11-30').scarto, 'vuota');
});
test('confronto con le vecchie: zero negli stessi mesi, grande se la fine e\' sbagliata', () => {
  let v = 1; const c = Array.from({ length: 66 }, (_, i) => { if (i) v *= 1 + 0.03 * Math.sin(i * 1.7); return v; });
  const s = (da, a) => c.slice(da, a).map(x => ((x / c[da] - 1) * 100).toFixed(4)).join(',');
  const vecchie = { A: s(0, 61) }, nuove = { A: s(5, 66) };
  assert.ok(R.confronta(vecchie, nuove, '2026-06-30', '2026-11-30') < 0.01);
  assert.ok(R.confronta(vecchie, nuove, '2026-07-31', '2026-11-30') > 0.5);
});
test('elenco: una riga per ISIN; 429: si ferma, conserva il lavoro e riprende', async () => {
  const st = { inizio: '2021-11-30', fine: '2026-11-30', isin: null, id: {}, fatti: {} };
  const rows = Array.from({ length: 2100 }, (_, i) => ({ isin: 'E' + (i % 2050), SecId: 'S' + i }));
  let serie = 0, blocca = true;
  const f = async url => {
    if (url.includes('/screener')) return { ok: true, status: 200, text: async () => JSON.stringify({ total: 2100, rows }) };
    if (blocca && ++serie > 100) return { ok: false, status: 429, text: async () => '' };
    return { ok: true, status: 200, text: async () => JSON.stringify(punti([2021, 10], 61)) };
  };
  await assert.rejects(R.giro(st, () => {}, f, 0), R.Fermo);
  assert.strictEqual(st.isin.length, 2050); assert.strictEqual(st.id.E0, 'S0'); assert.strictEqual(Object.keys(st.fatti).length, 100);
  blocca = false; await R.giro(st, () => {}, f, 0);
  assert.strictEqual(Object.keys(st.fatti).length, 2050);
});
test('verifica: una raccolta incompleta non passa', () => {
  const st = { fine: '2026-11-30', isin: ['A', 'B'], id: { A: 'S', B: 'S' }, fatti: { A: { serie: '0.0,1.0' } } };
  assert.ok(R.verifica(st, {}, '2026-06-30').errori.length >= 2);
});
test('mese non ancora disponibile: si ferma dopo le prime serie e non insiste', async () => {
  const isin = Array.from({ length: 200 }, (_, i) => 'I' + i);
  const st = { inizio: '2021-12-31', fine: '2026-12-31', isin, id: Object.fromEntries(isin.map(i => [i, 'S'])), fatti: {} };
  let n = 0; const f = async () => { n++; return { ok: true, status: 200, text: async () => JSON.stringify(punti([2021, 11], 60)) }; };
  await assert.rejects(R.giro(st, () => {}, f, 0), R.Presto);
  assert.ok(n < 70);
});
