/* Rigenera data/series.json: serie mensili a 5 anni da Morningstar, fino all'ultimo mese chiuso (23/12/2026).
   Si usa dal Mac con ./aggiorna_serie.sh (METODOLOGIA.md §12). Da solo:
     node strumenti/raccogli_serie.js <cartella di lavoro>     raccoglie, riprendendo da dove era arrivato
     node strumenti/raccogli_serie.js <cartella> --applica     controlla e scrive data/series.json e SERIE_FINE
   Raccoglie tutto l'universo di Borsa Italiana (ETEXG$XMIL), compresi gli strumenti nuovi. Stesso programma di OICR Monitor.
   Il file non porta le date, quindi una serie che non finisce nel mese giusto, o con un mese mancante, NON entra. */
'use strict';
const fs = require('fs');
const path = require('path');

const RADICE = path.join(__dirname, '..');
const SCREENER = 'https://lt.morningstar.com/api/rest.svc/9vehuxllxs/security/screener';
// 1c6qh1t6k9 e' il canale con cui sono state raccolte tutte le serie degli ETF. Il 23/12/2026 con quello dei fondi
// (9vehuxllxs) i rendimenti mensili uscivano diversi (scarto mediano 0,68 punti): non cambiarlo senza rifare il confronto.
const SERIE = 'https://lt.morningstar.com/api/rest.svc/timeseries_cumulativereturn/1c6qh1t6k9';
const UNIVERSO = 'ETEXG$XMIL';
const HEADERS = require('../api/data.js').HEADERS;
const UNIVERSO_MIN = 2000, CORSIE = 3, PAUSA_MS = 250;
const ATTESA_MS = 20 * 60 * 1000, ATTESE_MAX = 144;   // Morningstar si ferma ogni ~350-500 richieste: si aspetta e si riprende, fino a 48 ore
const PROVA = 60;                                     // dopo le prime 60 serie: se quasi tutte si fermano prima, il mese non c'e' ancora
const COPERTURA_MIN = 0.9, SCARTO_MAX = 0.3;          // --applica si ferma sotto questa copertura o sopra questo scarto dalle serie vecchie

const dorme = ms => new Promise(r => setTimeout(r, ms));
const fineMese = (a, m) => new Date(Date.UTC(a, m + 1, 0)).toISOString().slice(0, 10);   // m da 0
function finestra(oggi = new Date()) {   // ultimo mese chiuso, e 5 anni prima (61 punti)
  const d = new Date(Date.UTC(oggi.getUTCFullYear(), oggi.getUTCMonth(), 0));
  return { inizio: fineMese(d.getUTCFullYear() - 5, d.getUTCMonth()), fine: d.toISOString().slice(0, 10) };
}
const indice = iso => +iso.slice(0, 4) * 12 + +iso.slice(5, 7) - 1;
const fmt = v => { const s = (Math.round(v * 10) / 10).toFixed(1); return s === '-0.0' ? '0.0' : s; };

// [[ms, cumulato], …] → { serie } oppure { scarto: motivo }
function daPunti(punti, fine) {
  if (!Array.isArray(punti) || punti.length < 2) return { scarto: 'vuota' };
  if (punti.some(p => !Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) return { scarto: 'formato inatteso' };
  const mesi = punti.map(p => indice(new Date(p[0]).toISOString()));
  if (mesi[mesi.length - 1] !== indice(fine)) return { scarto: 'finisce prima' };
  if (mesi.some((m, i) => i && m !== mesi[i - 1] + 1)) return { scarto: 'mesi mancanti' };
  return { serie: punti.map(p => fmt(p[1])).join(',') };
}

class Presto extends Error {}  // Morningstar non ha ancora l'ultimo mese: si riprova un altro giorno
class Fermo extends Error {}   // 429 o rete: si aspetta e si riprende
async function leggi(url, f) {
  let r;
  try { r = await f(url, { headers: HEADERS, signal: AbortSignal.timeout(30000) }); } catch (e) { throw new Fermo('rete: ' + e.message); }
  if (r.status === 429 || r.status >= 500) throw new Fermo('HTTP ' + r.status);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const t = await r.text();
  try { return JSON.parse(t || '[]'); } catch (e) { throw new Fermo('risposta non leggibile'); }
}

async function giro(st, salva, f = fetch, pausa = PAUSA_MS, prova = null) {
  if (!st.isin) {   // elenco degli strumenti: la prima riga di ogni ISIN, come api/data.js
    const righe = [];
    for (let p = 1; p <= 3; p++) {
      const j = await leggi(`${SCREENER}?page=${p}&pageSize=5000&sortOrder=Name%20asc&outputType=json&version=1&languageId=it-IT&currencyId=EUR` +
        `&universeIds=${encodeURIComponent(UNIVERSO)}&securityDataPoints=${encodeURIComponent('isin|SecId|Name')}`, f);
      if (!Array.isArray(j.rows)) throw new Error('screener in un formato inatteso');
      righe.push(...j.rows);
      if (!j.rows.length || righe.length >= (j.total || 0)) break;
    }
    const id = {}; for (const r of righe) if (r.isin && r.SecId && !(r.isin in id)) id[r.isin] = r.SecId;
    if (Object.keys(id).length < UNIVERSO_MIN) throw new Error(`elenco incompleto: ${Object.keys(id).length} strumenti`);
    st.id = id; st.isin = Object.keys(id); salva();
  }
  const coda = st.isin.filter(i => st.id[i] && !(i in st.fatti));
  let n = 0, indietro = 0, fermo = null;
  await Promise.all(Array.from({ length: CORSIE }, async () => {
    while (coda.length && !fermo) {
      const k = coda.shift();
      try {
        st.fatti[k] = daPunti(await leggi(`${SERIE}?id=${encodeURIComponent(st.id[k] + ']2]0]' + UNIVERSO)}&currencyId=EUR&idtype=Morningstar&frequency=monthly` +
          `&startDate=${st.inizio}&endDate=${st.fine}&outputType=COMPACTJSON`, f), st.fine);
      } catch (e) { if (e instanceof Fermo) { fermo = fermo || e; return; } st.fatti[k] = { scarto: e.message }; }
      if (st.fatti[k].scarto === 'finisce prima') indietro++;
      if (n + 1 === PROVA && indietro > PROVA * 0.7) { fermo = new Presto(`Morningstar non ha ancora i dati di ${st.fine.slice(0, 7)}`); return; }
      if (n + 1 === PROVA * 5 && prova) { const e = prova(); if (e) { fermo = new Error(e); return; } }
      if (++n % 50 === 0) { salva(); console.log(`  ${Object.keys(st.fatti).length} di ${st.isin.length}`); }
      await dorme(pausa);
    }
  }));
  if (fermo instanceof Presto) st.fatti = {};   // il giro dopo si riparte da capo
  salva();
  if (fermo) throw fermo;
}

// Scarto mediano, in punti, fra i rendimenti mensili vecchi e nuovi negli stessi mesi. Le serie vecchie finiscono a fineVecchia.
function confronta(vecchie, nuove, fineVecchia, fineNuova) {
  const salto = indice(fineNuova) - indice(fineVecchia), d = [];
  const mens = s => { const v = s.split(',').map(Number); return v.slice(1).map((x, i) => ((1 + x / 100) / (1 + v[i] / 100) - 1) * 100); };
  for (const k of Object.keys(nuove)) {
    if (!vecchie[k]) continue;
    const a = mens(vecchie[k]), b = mens(nuove[k]).slice(0, salto > 0 ? -salto : undefined);
    for (let i = 1; i <= Math.min(a.length, b.length, 36); i++) { const z = Math.abs(a[a.length - i] - b[b.length - i]); if (Number.isFinite(z)) d.push(z); }
  }
  d.sort((x, y) => x - y);
  return d.length ? d[d.length >> 1] : null;
}

function verifica(st, vecchie, fineVecchia) {
  const nuove = {}, scarti = {};
  for (const k of st.isin) { const x = st.fatti[k]; if (x && x.serie) nuove[k] = x.serie; else { const m = x ? x.scarto : st.id[k] === null ? 'non piu\' su Morningstar' : 'non raccolta'; scarti[m] = (scarti[m] || 0) + 1; } }
  const copertura = Object.keys(nuove).length / Math.max(1, Object.keys(vecchie).length), scarto = confronta(vecchie, nuove, fineVecchia, st.fine), errori = [];
  if (scarti['non raccolta']) errori.push(`${scarti['non raccolta']} serie ancora da raccogliere`);
  if (copertura < COPERTURA_MIN) errori.push(`solo il ${Math.round(copertura * 100)}% delle serie di prima`);
  if (scarto === null || scarto > SCARTO_MAX) errori.push(`le serie nuove non coincidono con le vecchie negli stessi mesi (scarto mediano ${scarto === null ? '–' : scarto.toFixed(2)} punti)`);
  return { nuove, scarti, copertura, scarto, errori };
}

async function main() {
  const dir = process.argv[2];
  if (!dir) throw new Error('uso: node tools/raccogli_serie.js <cartella di lavoro> [--applica]');
  fs.mkdirSync(dir, { recursive: true });
  const fileStato = path.join(dir, 'stato.json'), fileSerie = path.join(RADICE, 'data', 'series.json'), fileApi = path.join(RADICE, 'api', 'data.js');
  const vecchie = JSON.parse(fs.readFileSync(fileSerie, 'utf8')), w = finestra();
  let st = fs.existsSync(fileStato) ? JSON.parse(fs.readFileSync(fileStato, 'utf8')) : null;
  const applica = process.argv.includes('--applica');
  if (applica && !st) throw new Error('niente da applicare: prima la raccolta');
  if (!applica && (!st || st.fine !== w.fine || st.fonte !== SERIE)) st = { ...w, fonte: SERIE, isin: null, id: {}, fatti: {} };   // mese nuovo: si riparte
  const oggi = new Date().toISOString().slice(0, 10);
  if (!applica && st.giorno !== oggi) {   // un altro giorno: chi era indietro o vuoto si richiede di nuovo
    for (const k of Object.keys(st.fatti)) if (['finisce prima', 'vuota'].includes(st.fatti[k].scarto)) delete st.fatti[k];
    st.giorno = oggi;
  }
  const salva = () => { fs.writeFileSync(fileStato + '.tmp', JSON.stringify(st)); fs.renameSync(fileStato + '.tmp', fileStato); };

  const fineVecchia = /const SERIE_FINE = '(\d{2})\/(\d{2})\/(\d{4})';/.exec(fs.readFileSync(fileApi, 'utf8'));
  const prova = () => {   // dopo 300 strumenti: se i mesi in comune non coincidono, inutile scaricare gli altri
    const n = Object.fromEntries(Object.entries(st.fatti).filter(([, x]) => x.serie).map(([k, x]) => [k, x.serie]));
    const d = fineVecchia && confronta(vecchie, n, `${fineVecchia[3]}-${fineVecchia[2]}-${fineVecchia[1]}`, st.fine);
    return d !== null && d > SCARTO_MAX ? `i primi ${Object.keys(n).length} strumenti non coincidono con le serie vecchie negli stessi mesi (scarto mediano ${d.toFixed(2)} punti): mi fermo subito` : null;
  };
  if (!applica) {
    console.log(`Serie da ${st.inizio} a ${st.fine}: ${st.isin ? st.isin.length : 'tutti gli'} strumenti, gia' fatti ${Object.keys(st.fatti).length}`);
    for (let attese = 0; ;) {
      const prima = Object.keys(st.fatti).length;
      try { await giro(st, salva, fetch, PAUSA_MS, prova); break; } catch (e) {
        if (!(e instanceof Fermo)) throw e;
        attese = Object.keys(st.fatti).length > prima ? 1 : attese + 1;
        if (attese > ATTESE_MAX) throw new Error('Morningstar non risponde da 48 ore: ' + e.message);
        console.log(`  ${new Date().toLocaleTimeString('it-IT')} pausa di 20 minuti (${e.message}), fatti ${Object.keys(st.fatti).length}. Riprende da solo.`);
        await dorme(ATTESA_MS);
      }
    }
  }
  const src = fs.readFileSync(fileApi, 'utf8'), re = /const SERIE_FINE = '(\d{2})\/(\d{2})\/(\d{4})';/, m = re.exec(src);
  if (!m) throw new Error('SERIE_FINE non trovata in api/data.js');
  const v = verifica(st, vecchie, `${m[3]}-${m[2]}-${m[1]}`);
  console.log(`Valide ${Object.keys(v.nuove).length} serie su ${st.isin.length}; scartate: ${JSON.stringify(v.scarti)}; scarto dalle vecchie ${v.scarto === null ? '–' : v.scarto.toFixed(2)} punti`);
  if (v.errori.length) throw new Error('non aggiorno niente: ' + v.errori.join('; '));
  if (!applica) return;
  fs.writeFileSync(fileSerie, JSON.stringify(v.nuove));
  fs.writeFileSync(fileApi, src.replace(re, `const SERIE_FINE = '${st.fine.split('-').reverse().join('/')}';`));
  console.log(`Aggiornate: fine ${st.fine}`);
}

module.exports = { finestra, daPunti, confronta, verifica, giro, Fermo, Presto };
if (require.main === module) main().catch(e => { console.error('ERRORE: ' + e.message); process.exit(e instanceof Presto ? 3 : 1); });
