// node --test test/  (nessuna rete: solo il confronto della zona Avvisi)
const test = require('node:test');
const assert = require('node:assert');
const A = require('../tools/avvisi');
const S = require('../api/stato');

const foto = (data, righe, extra = {}) => Object.assign({ data, n: Object.keys(righe).length, righe }, extra);

test('medaglia: nomi e numeri, dal migliore al peggiore', () => {
  assert.strictEqual(A.medaglia('Gold'), 5);
  assert.strictEqual(A.medaglia('Negative'), 1);
  assert.strictEqual(A.medaglia('7'), 5);
  assert.strictEqual(A.medaglia(3), 1);
  assert.strictEqual(A.medaglia('2'), null);
  assert.strictEqual(A.medaglia('boh'), null);
  assert.strictEqual(A.medaglia(null), null);
});

test('gestore, rating, stelle, patrimonio', () => {
  const ieri = foto('2026-12-10', {
    LU1: { n: 'Alfa A', k: 'a', g: 'Rossi', m: '6', s: 4, p: 100 },
    LU2: { n: 'Beta', k: 'b', t: 6.5, s: 3, p: 5 },
    LU3: { n: 'Gamma', k: 'c', s: 3, p: 50 }
  });
  const oggi = foto('2026-12-11', {
    LU1: { n: 'Alfa A', k: 'a', g: 'Bianchi', m: '4', s: 2, p: 60 },
    LU2: { n: 'Beta', k: 'b', t: 0.2, s: 3, p: 1 },
    LU3: { n: 'Gamma', k: 'c', s: 2, p: 45 }
  });
  const { avvisi } = A.confronta(ieri, oggi);
  const tipi = avvisi.map(a => a.isin + ':' + a.tipo).sort();
  assert.deepStrictEqual(tipi, ['LU1:gestore', 'LU1:patrimonio', 'LU1:rating', 'LU1:stelle', 'LU2:gestore']);
  const r = avvisi.find(a => a.tipo === 'rating');
  assert.match(r.testo, /da Argento a Neutrale/);
  assert.strictEqual(r.grave, true);
  assert.ok(!avvisi.some(a => /→/.test(a.testo)), 'niente frecce');
});

test('sparito: avviso solo alla seconda mattina, una volta sola', () => {
  const r = { LU1: { n: 'Alfa', k: 'a' }, LU2: { n: 'Beta', k: 'b' } };
  const g1 = foto('2026-12-10', r);
  const g2 = foto('2026-12-11', { LU1: r.LU1 });
  const c2 = A.confronta(g1, g2);
  assert.strictEqual(c2.avvisi.length, 0);
  const b2 = A.nuovaBase(g1, g2, c2.assenti);
  assert.ok(b2.righe.LU2, 'l\'assente resta nella base');
  const c3 = A.confronta(b2, foto('2026-12-12', { LU1: r.LU1 }));
  assert.deepStrictEqual(c3.avvisi.map(a => a.tipo), ['sparito']);
  const b3 = A.nuovaBase(b2, foto('2026-12-12', { LU1: r.LU1 }), c3.assenti);
  const c4 = A.confronta(b3, foto('2026-12-13', { LU1: r.LU1 }));
  assert.strictEqual(c4.avvisi.length, 0);
});

test('tolto dalla lista Fineco: subito, e poi esce dalla base', () => {
  const g1 = foto('2026-12-10', { LU1: { n: 'Alfa', k: 'a' }, LU2: { n: 'Beta', k: 'b' } });
  const g2 = foto('2026-12-11', { LU1: { n: 'Alfa', k: 'a' } });
  const c = A.confronta(g1, g2, { lista: new Set(['LU1']) });
  assert.deepStrictEqual(c.avvisi.map(a => a.tipo), ['lista']);
  assert.ok(!A.nuovaBase(g1, g2, c.assenti).righe.LU2);
});

test('raggruppa le classi dello stesso fondo; unisci tiene 30 giorni senza doppioni', () => {
  const a = { data: '2026-12-11', tipo: 'gestore', testo: 'x', nome: 'Alfa A', k: 'a', grave: true };
  const g = A.raggruppa([Object.assign({ isin: 'LU1' }, a), Object.assign({ isin: 'LU2' }, a)]);
  assert.strictEqual(g.length, 1);
  assert.strictEqual(g[0].classi, 2);
  assert.ok(!('k' in g[0]));
  const vecchio = { data: '2026-10-01', isin: 'LU9', tipo: 'stelle', nome: 'Z', grave: false };
  const u = A.unisci([vecchio, g[0]], g, '2026-12-11');
  assert.strictEqual(u.length, 1);
});

test('stato: riga compatta coi soli campi arrivati', () => {
  const o = S.compatta({ isin: 'IE0000000001', Name: 'Alfa World UCITS ETF Acc', starRatingM255: 4, FundTNAV: 123456789, ManagerName: ' Rossi ' });
  assert.strictEqual(o.s, 4);
  assert.strictEqual(o.p, 123.5);
  assert.strictEqual(o.g, 'Rossi');
  assert.ok(!('m' in o) && !('t' in o));
  const f = S.fotografia([{ isin: 'A1', Name: 'x' }, { isin: 'A1', Name: 'x bis' }, { isin: 'B2', Name: 'y' }]);
  assert.strictEqual(f.n, 2);
});
