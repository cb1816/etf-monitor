// ETF Monitor — /api/stato  (zona Avvisi, 11/12/2026)
// Fotografia leggera di ETF, ETC ed ETN di Borsa Italiana per la zona Avvisi: per
// ogni ISIN solo i campi che servono a vedere un cambiamento (rating degli analisti,
// gestore, stelle, patrimonio). Non la legge la pagina: la legge ogni mattina il
// flusso .github/workflows/avvisi.yml, che la confronta con quella del giorno prima
// e scrive gli avvisi in data/avvisi.json. Gemella di api/stato.js di OICR Monitor.
// Dati di prodotto pubblici (Morningstar), nessun dato di cliente.

const { API, HEADERS, baseName } = require('./data.js');

const BASE = ['isin', 'Name', 'starRatingM255', 'FundTNAV'];
// Campi «in prova»: se la richiesta con questi fallisce si riprova con i soli BASE,
// e la risposta dice in `visti` quali sono arrivati davvero.
const EXTRA = ['Medalist_RatingNumber', 'AnalystRatingScale', 'ManagerName', 'ManagerTenure'];

async function scarica(campi) {
  const rows = [];
  for (let page = 1; page <= 2; page++) {
    const url = API + '?page=' + page + '&pageSize=5000&sortOrder=Name%20asc&outputType=json'
      + '&version=1&languageId=it-IT&currencyId=EUR&universeIds=ETEXG%24XMIL'
      + '&securityDataPoints=' + encodeURIComponent(campi.join('|'));
    const res = await fetch(url, { headers: HEADERS });
    if (!res.ok) throw new Error('Morningstar HTTP ' + res.status);
    const j = await res.json();
    const batch = j.rows || j.securities || [];
    rows.push(...batch);
    if (rows.length >= (j.total || 0) || batch.length === 0) break;
  }
  // stessa soglia di /api/data: meglio nessuna fotografia che mezzo listino
  if (rows.length < 2000) throw new Error('Screener incompleto: ' + rows.length + ' righe');
  return rows;
}

const testo = v => (v === null || v === undefined || v === '') ? null : String(v).trim();
const numero = v => (v === null || v === undefined || v === '' || !isFinite(+v)) ? null : +v;

// n nome, k chiave del prodotto (linee e valute insieme), s stelle, p patrimonio in M€,
// m rating degli analisti, g gestore, t anni del gestore.
function compatta(r) {
  const o = { n: testo(r.Name) || r.isin, k: baseName(r.Name) || r.isin };
  const s = numero(r.starRatingM255); if (s !== null) o.s = s;
  const p = numero(r.FundTNAV); if (p !== null) o.p = Math.round(p / 1e5) / 10;
  const m = testo(r.Medalist_RatingNumber) || testo(r.AnalystRatingScale); if (m) o.m = m;
  const g = testo(r.ManagerName); if (g) o.g = g;
  const t = numero(r.ManagerTenure); if (t !== null) o.t = Math.round(t * 10) / 10;
  return o;
}

function fotografia(rows) {
  const righe = {};
  const visti = { s: 0, p: 0, m: 0, g: 0, t: 0 };
  for (const r of rows) {
    const isin = r && r.isin;
    if (!isin || righe[isin]) continue;
    const o = compatta(r);
    for (const c of Object.keys(visti)) if (o[c] !== undefined) visti[c]++;
    righe[isin] = o;
  }
  return { righe, visti, n: Object.keys(righe).length };
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  try {
    let campi = BASE.concat(EXTRA), rows, nota = null;
    try { rows = await scarica(campi); }
    catch (e) { nota = 'campi in prova rifiutati: ' + String(e.message || e).slice(0, 80); campi = BASE; rows = await scarica(campi); }
    const f = fotografia(rows);
    res.setHeader('Cache-Control', 's-maxage=3600');
    res.status(200).json({
      formato: 'avvisi-stato v1', app: 'etf',
      data: new Date().toISOString().slice(0, 10),
      n: f.n, visti: f.visti, nota, righe: f.righe
    });
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ errore: String(err.message || err) });
  }
};

module.exports.compatta = compatta;
module.exports.fotografia = fotografia;
