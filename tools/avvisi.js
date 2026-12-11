#!/usr/bin/env node
// Zona Avvisi (11/12/2026) — confronto di ogni mattina.
// Lo lancia .github/workflows/avvisi.yml: legge /api/stato dell'app pubblicata,
// lo confronta con data/avvisi_stato.json (la fotografia del giorno prima) e
// aggiunge a data/avvisi.json i cambiamenti: gestore, rating degli analisti,
// stelle, patrimonio, fondi spariti. Tiene gli avvisi degli ultimi 30 giorni.
// Stesso file in OICR Monitor ed ETF Monitor: se lo cambi in uno, cambialo nell'altro.
//
//   node tools/avvisi.js https://oicr-monitor.vercel.app
//   node tools/avvisi.js --file stato.json      (prova senza rete)

const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'data');
const F_STATO = path.join(DIR, 'avvisi_stato.json');
const F_AVVISI = path.join(DIR, 'avvisi.json');
const GIORNI = 30;

// Rating degli analisti Morningstar (Medalist): dal migliore al peggiore.
const MEDAGLIE = { gold: 5, oro: 5, silver: 4, argento: 4, bronze: 3, bronzo: 3, neutral: 2, neutrale: 2, negative: 1, negativo: 1 };
const NOMI_MEDAGLIE = { 5: 'Oro', 4: 'Argento', 3: 'Bronzo', 2: 'Neutrale', 1: 'Negativo' };
function medaglia(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).trim().toLowerCase();
  if (MEDAGLIE[s]) return MEDAGLIE[s];
  // Lo screener lo dà come numero da 3 (Negativo) a 7 (Oro): verificato l'11/12/2026 sulle classi
  // dello stesso fondo, dove quella più cara ha sempre il numero più basso. Il 2 (19 fondi) e gli
  // altri valori non sono un giudizio: si ignorano.
  const n = +s;
  if (Number.isInteger(n) && n >= 3 && n <= 7) return n - 2;
  return null;
}

const mln = v => (Math.round(v * 10) / 10).toLocaleString('it-IT') + ' mln';

/* Confronta due fotografie. Ritorna { avvisi, assenti }.
   - assenti: ISIN che mancano oggi, con il giorno in cui sono spariti. Un fondo
     sparito diventa avviso solo se manca DUE mattine di fila: una pagina dello
     screener persa per un giorno non deve accendere cento avvisi.
   - ieri.righe resta la base anche per gli assenti: quando tornano, si confrontano
     con l'ultimo valore visto. */
function confronta(ieri, oggi, opz = {}) {
  const data = oggi.data;
  const avvisi = [];
  const add = (isin, r, tipo, testo, grave) =>
    avvisi.push({ data, isin, nome: r.n, k: r.k || isin, tipo, testo, grave: !!grave });

  for (const [isin, o] of Object.entries(oggi.righe)) {
    const i = ieri.righe[isin];
    if (!i) continue;                                  // nuovo: niente da confrontare
    // gestore
    if (i.g && o.g && norm(i.g) !== norm(o.g)) {
      add(isin, o, 'gestore', 'Cambio di gestore: prima ' + i.g + ', ora ' + o.g, true);
    } else if (!(i.g && o.g) && i.t !== undefined && o.t !== undefined && i.t - o.t >= 1) {
      add(isin, o, 'gestore', 'Cambio di gestore probabile: anzianità del gestore scesa da ' +
        fmtAnni(i.t) + ' a ' + fmtAnni(o.t), true);
    }
    // rating degli analisti
    const mi = medaglia(i.m), mo = medaglia(o.m);
    if (mi && mo && mo < mi) {
      add(isin, o, 'rating', 'Rating degli analisti Morningstar sceso da ' + NOMI_MEDAGLIE[mi] +
        ' a ' + NOMI_MEDAGLIE[mo], mo <= 2);
    }
    // stelle: solo cali di almeno due stelle, o la discesa a una stella
    if (i.s && o.s && (i.s - o.s >= 2 || (o.s === 1 && i.s > 1))) {
      add(isin, o, 'stelle', 'Stelle Morningstar scese da ' + i.s + ' a ' + o.s, false);
    }
    // patrimonio: calo oltre il 30% in un giorno, su fondi sopra 10 mln
    if (i.p >= 10 && o.p !== undefined && o.p < i.p * 0.7) {
      const pct = Math.round((1 - o.p / i.p) * 100);
      add(isin, o, 'patrimonio', 'Patrimonio sceso del ' + pct + '% in un giorno (da ' + mln(i.p) +
        ' a ' + mln(o.p) + '): forti riscatti o cambio di struttura', pct >= 50);
    }
  }

  const assenti = {};
  const prima = ieri.assenti || {};
  const lista = opz.lista;                             // solo OICR: ISIN dell'allegato Fineco
  for (const [isin, i] of Object.entries(ieri.righe)) {
    if (oggi.righe[isin]) continue;
    if (lista && !lista.has(isin)) {
      // tolto dalla lista Fineco: si sa subito, non serve aspettare
      add(isin, i, 'lista', 'Tolto dall\'allegato dei fondi collocati da Fineco', false);
      continue;                                        // esce dalla fotografia: un avviso solo
    }
    const da = prima[isin] || data;
    assenti[isin] = da;
    if (prima[isin] && !prima[isin + '#avvisato']) {
      add(isin, i, 'sparito', opz.testoSparito ||
        'Non più presente su Morningstar da due giorni: possibile fusione, liquidazione o sospensione', true);
      assenti[isin + '#avvisato'] = 1;
    } else if (prima[isin + '#avvisato']) {
      assenti[isin + '#avvisato'] = 1;
    }
  }
  return { avvisi, assenti };
}

function norm(s) { return String(s).toLowerCase().replace(/\s+/g, ' ').trim(); }
function fmtAnni(t) { return String(Math.round(t * 10) / 10).replace('.', ',') + ' anni'; }

/* Le classi di quota dello stesso fondo cambiano tutte insieme: un avviso solo,
   con il numero di classi. */
function raggruppa(avvisi) {
  const m = new Map();
  for (const a of avvisi) {
    const key = a.data + '|' + a.tipo + '|' + a.k + '|' + a.testo;
    if (m.has(key)) { m.get(key).classi++; continue; }
    m.set(key, Object.assign({}, a, { classi: 1 }));
  }
  return [...m.values()].map(a => { const o = Object.assign({}, a); delete o.k; return o; });
}

// Nuova fotografia da salvare: quella di oggi, più l'ultimo valore visto degli assenti.
function nuovaBase(ieri, oggi, assenti) {
  const righe = Object.assign({}, oggi.righe);
  for (const isin of Object.keys(assenti)) if (!isin.includes('#') && ieri.righe[isin]) righe[isin] = ieri.righe[isin];
  return { formato: 'avvisi-stato v1', data: oggi.data, n: oggi.n, visti: oggi.visti, assenti, righe };
}

function unisci(vecchi, nuovi, oggiISO) {
  const limite = new Date(Date.parse(oggiISO) - GIORNI * 864e5).toISOString().slice(0, 10);
  const chiave = a => a.data + '|' + a.isin + '|' + a.tipo;
  const visti = new Set();
  const out = [];
  for (const a of nuovi.concat(vecchi)) {
    if (a.data < limite || visti.has(chiave(a))) continue;
    visti.add(chiave(a)); out.push(a);
  }
  out.sort((x, y) => (y.data.localeCompare(x.data)) || (y.grave - x.grave) || x.nome.localeCompare(y.nome, 'it'));
  return out;
}

function leggi(f, d) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } }
function scrivi(f, o) { fs.writeFileSync(f, JSON.stringify(o) + '\n'); }

async function main() {
  const arg = process.argv[2];
  if (!arg) { console.error('uso: node tools/avvisi.js <url dell\'app> | --file stato.json'); process.exit(2); }
  let oggi;
  if (arg === '--file') oggi = leggi(process.argv[3], null);
  else {
    const r = await fetch(arg.replace(/\/$/, '') + '/api/stato?t=' + Date.now());
    if (!r.ok) throw new Error('/api/stato HTTP ' + r.status + ' ' + (await r.text()).slice(0, 200));
    oggi = await r.json();
  }
  if (!oggi || !oggi.righe) throw new Error('fotografia di oggi non valida');
  console.log('oggi:', oggi.data, oggi.n, 'righe; campi arrivati:', JSON.stringify(oggi.visti), oggi.nota || '');

  const ieri = leggi(F_STATO, null);
  const prec = leggi(F_AVVISI, { avvisi: [] });
  const opz = {};
  if (oggi.app === 'oicr') opz.lista = new Set(leggi(path.join(DIR, 'isins.json'), []));
  if (oggi.app === 'etf') opz.testoSparito = 'Non più quotato su Borsa Italiana da due giorni secondo Morningstar: possibile delisting, fusione o sospensione';

  let nuovi = [], assenti = {};
  if (!ieri) {
    console.log('prima fotografia: nessun confronto, solo la base');
  } else if (ieri.data === oggi.data) {
    console.log('fotografia di oggi già presa: nulla da fare'); return;
  } else if (oggi.n < ieri.n * 0.9) {
    // mezzo universo: meglio nessun avviso che cento falsi «spariti»
    console.log('fotografia incompleta (' + oggi.n + ' contro ' + ieri.n + '): salto il confronto'); return;
  } else {
    const c = confronta(ieri, oggi, opz);
    nuovi = raggruppa(c.avvisi); assenti = c.assenti;
  }
  scrivi(F_STATO, nuovaBase(ieri || { righe: {} }, oggi, assenti));
  const avvisi = unisci(prec.avvisi || [], nuovi, oggi.data);
  scrivi(F_AVVISI, { formato: 'avvisi v1', aggiornato: oggi.data, giorni: GIORNI, visti: oggi.visti, avvisi });
  console.log('avvisi nuovi:', nuovi.length, '· in elenco:', avvisi.length);
  for (const a of nuovi) console.log(' -', a.tipo, a.isin, a.nome, '·', a.testo);
}

if (require.main === module) main().catch(e => { console.error(e.message || e); process.exit(1); });

module.exports = { confronta, raggruppa, unisci, nuovaBase, medaglia };
