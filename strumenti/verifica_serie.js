/* Controllo indipendente delle serie storiche prima di pubblicarle da sole (23/12/2026, .github/workflows/serie.yml).
     node verifica_serie.js <cartella vecchia> <cartella nuova>
   Confronta data/series.json e api/data.js. Esce con 0 solo se tutto torna; altrimenti scrive il motivo e resta tutto fermo. */
'use strict';
const fs = require('fs');
const path = require('path');
const { finestra } = require('./raccogli_serie.js');

const RE = /^const SERIE_FINE = '([^']+)';$/m;
const mese = s => /^\d{2}\/\d{2}\/\d{4}$/.test(s) ? s.slice(6) + '-' + s.slice(3, 5) : s.slice(0, 7);
const n = m => +m.slice(0, 4) * 12 + +m.slice(5, 7);
const mediana = a => { const v = [...a].sort((x, y) => x - y); return v.length ? v[v.length >> 1] : null; };
const mens = s => { const v = s.split(',').map(Number); return v.slice(1).map((x, i) => ((1 + x / 100) / (1 + v[i] / 100) - 1) * 100); };

function verifica(vecchia, nuova, oggi = new Date()) {   // { serie, api } per parte
  // un solo punto = strumento appena nato; -100 = prodotto a leva azzerato: sono casi veri, non errori
  const errori = [], A = vecchia.serie, B = nuova.serie, a = RE.exec(vecchia.api), b = RE.exec(nuova.api);
  if (!a || !b) return { errori: ['SERIE_FINE non trovata'] };
  if (vecchia.api.replace(RE, '') !== nuova.api.replace(RE, '')) errori.push('api/data.js cambia anche fuori da SERIE_FINE');
  const ma = mese(a[1]), mb = mese(b[1]), salto = n(mb) - n(ma), atteso = finestra(oggi).fine.slice(0, 7);
  if (mb !== atteso) errori.push(`le serie arrivano a ${mb}, l'ultimo mese chiuso e' ${atteso}`);
  if (!(salto > 0)) errori.push(`${mb} non e' piu' recente di ${ma}`);
  const isin = Object.keys(B), comuni = isin.filter(k => A[k]);
  if (isin.length < Object.keys(A).length * 0.9) errori.push(`le serie scendono da ${Object.keys(A).length} a ${isin.length}`);
  const rotte = isin.filter(k => { const v = String(B[k]).split(','); return v.length > 61 || Number(v[0]) !== 0 || v.some(x => x === '' || !Number.isFinite(Number(x)) || Number(x) < -100); });
  if (rotte.length) errori.push(`${rotte.length} serie non leggibili (${rotte.slice(0, 3).join(', ')})`);
  let mediano = null, diverse = 0, ultimo = null;
  if (!rotte.length && salto > 0) {
    const tutti = [];
    for (const k of comuni) {
      const x = mens(A[k]), y = mens(B[k]).slice(0, -salto), m = Math.min(x.length, y.length, 36), d = [];
      for (let i = 1; i <= m; i++) { const z = Math.abs(x[x.length - i] - y[y.length - i]); if (Number.isFinite(z)) d.push(z); }
      if (d.length) { tutti.push(...d); if (mediana(d) > 0.5) diverse++; }
    }
    mediano = mediana(tutti);
    if (mediano === null || mediano > 0.3) errori.push(`negli stessi mesi le serie nuove non coincidono con le vecchie (scarto mediano ${mediano === null ? '–' : mediano.toFixed(2)})`);
    if (diverse > comuni.length * 0.05) errori.push(`${diverse} serie su ${comuni.length} sono cambiate nel passato`);
    const u = isin.map(k => mens(B[k]).pop()).filter(Number.isFinite);
    ultimo = mediana(u);
    if (Math.abs(ultimo) > 15) errori.push(`rendimento mediano dell'ultimo mese ${ultimo.toFixed(1)}%: troppo grande per essere vero`);
    if (u.filter(x => x === 0).length > u.length * 0.3) errori.push('troppe serie ferme nell\'ultimo mese');
  }
  return { errori, da: ma, a: mb, prima: Object.keys(A).length, dopo: isin.length, mediano, diverse, ultimo };
}

module.exports = { verifica };
if (require.main === module) {
  const leggi = d => ({ serie: JSON.parse(fs.readFileSync(path.join(d, 'data', 'series.json'), 'utf8')), api: fs.readFileSync(path.join(d, 'api', 'data.js'), 'utf8') });
  let r; try { r = verifica(leggi(process.argv[2]), leggi(process.argv[3])); } catch (e) { r = { errori: ['controllo non riuscito: ' + e.message] }; }
  if (r.errori.length) { console.log(r.errori.join('; ')); process.exit(1); }
  console.log(`Serie da ${r.da} a ${r.a}: ${r.dopo} (prima ${r.prima}). Scarto mediano negli stessi mesi ${r.mediano.toFixed(2)} punti; ultimo mese, mediana ${r.ultimo.toFixed(1)}%.`);
}
