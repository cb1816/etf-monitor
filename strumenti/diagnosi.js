/* Diagnosi dello scarto fra serie vecchie e nuove (23/12/2026). Legge e stampa soltanto: non scrive niente.
   node diagnosi.js <cartella di etf-monitor> */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const R = process.argv[2], H = require(path.join(R, 'api', 'data.js')).HEADERS;
const vecchie = JSON.parse(fs.readFileSync(path.join(R, 'data', 'series.json'), 'utf8'));
const leggi = f => { try { return JSON.parse(fs.readFileSync(path.join(os.homedir(), f, 'stato.json'), 'utf8')); } catch (e) { return null; } };
const E = leggi('.etf-serie'), F = leggi('.oicr-serie');
const med = a => { const v = a.filter(Number.isFinite).sort((x, y) => x - y); return v.length ? v[v.length >> 1] : NaN; };
const r = v => v.slice(1).map((x, i) => ((1 + x / 100) / (1 + v[i] / 100) - 1) * 100);
const f2 = x => Number.isFinite(x) ? x.toFixed(2) : '-';
const giorno = ms => new Date(ms).toISOString().slice(0, 10);
const scarto = (v, n, salto) => { const a = r(v), b = r(n).slice(0, salto ? -salto : undefined), d = []; for (let i = 1; i <= Math.min(a.length, b.length, 36); i++) d.push(Math.abs(a[a.length - i] - b[b.length - i])); return med(d); };

async function serie(chiave, id, universo, dal, al, freq = 'monthly') {
  const u = `https://lt.morningstar.com/api/rest.svc/timeseries_cumulativereturn/${chiave}?id=${encodeURIComponent(id + ']2]0]' + universo)}&currencyId=EUR&idtype=Morningstar&frequency=${freq}&startDate=${dal}&endDate=${al}&outputType=COMPACTJSON`;
  try { const x = await fetch(u, { headers: H, signal: AbortSignal.timeout(30000) }); if (!x.ok) return 'HTTP ' + x.status; const j = JSON.parse(await x.text() || '[]'); return j.length ? j : 'vuota'; } catch (e) { return e.message; } finally { await new Promise(z => setTimeout(z, 300)); }
}
(async () => {
  if (E) {
    const nuove = Object.entries(E.fatti).filter(([k, x]) => x.serie && vecchie[k]).map(([k, x]) => [vecchie[k].split(',').map(Number), x.serie.split(',').map(Number)]);
    const mesi = Array.from({ length: 12 }, (_, i) => { const d = new Date(Date.UTC(2026, 10 - i, 0)); return [d.toISOString().slice(0, 7), med(nuove.map(([v, n]) => { const a = r(v), b = r(n).slice(0, -1); return Math.abs(a[a.length - 1 - i] - b[b.length - 1 - i]); }))]; });
    console.log(`A. ${nuove.length} ETF, scarto mediano per mese: ` + mesi.map(([m, x]) => m.slice(2) + ' ' + f2(x)).join('  '));
    const st = nuove.map(([v, n]) => scarto(v, n, 1)).filter(Number.isFinite);
    console.log(`   scarto per ETF: sotto 0,1 ${st.filter(x => x < 0.1).length}, 0,1-0,3 ${st.filter(x => x >= 0.1 && x < 0.3).length}, oltre 0,3 ${st.filter(x => x >= 0.3).length}`);
  } else console.log('A. manca ~/.etf-serie');
  const K1 = '1c6qh1t6k9', K2 = '9vehuxllxs', DAL = '2021-11-30';
  for (const isin of ['IE00B4L5Y983', 'LU0274209740', 'IE00BZ163H91', 'IE00B0M62X26']) {
    const id = E && E.id[isin]; if (!id) { console.log('B. ' + isin + ': codice assente'); continue; }
    const v = vecchie[isin].split(',').map(Number); console.log(`B. ${isin}  pubblicata: ${r(v).slice(-5).map(f2).join(' ')}`);
    for (const [n, k, al, salto] of [['canale 1, fine 31/10', K1, '2026-10-31', 0], ['canale 1, fine 30/11', K1, '2026-11-30', 1], ['canale 1, fine 31/12', K1, '2026-12-31', null], ['canale 2, fine 31/10', K2, '2026-10-31', 0], ['canale 2, fine 30/11', K2, '2026-11-30', 1]]) {
      const j = await serie(k, id, 'ETEXG$XMIL', DAL, al);
      if (!Array.isArray(j)) { console.log(`   ${n}: ${j}`); continue; }
      const s = salto === null ? Math.max(0, j.filter(p => giorno(p[0]) > '2026-10-31').length) : salto, w = j.map(p => p[1]);
      console.log(`   ${n}: scarto ${f2(scarto(v, w, s))}, ${j.length} punti | ` + r(w).slice(0, s ? -s : undefined).slice(-5).map(f2).join(' ') + ' | ' + j.slice(-4).map(p => giorno(p[0]).slice(2)).join(' '));
    }
  }
  if (F) for (const isin of ['LU0329204894']) {
    const id = F.id[isin]; if (!id) continue;
    for (const al of ['2026-10-31', '2026-11-30']) { const j = await serie(K2, id, 'FOITA$$ALL', DAL, al); console.log(`C. fondo ${isin}, fine ${al}: ` + (Array.isArray(j) ? r(j.map(p => p[1])).slice(-6).map(f2).join(' ') + ' | ' + j.slice(-4).map(p => giorno(p[0]).slice(2)).join(' ') : j)); }
  }
  const id = E && E.id.IE00B4L5Y983;
  if (id) { const j = await serie(K1, id, 'ETEXG$XMIL', '2026-08-25', '2026-11-30', 'daily'); console.log('D. giornaliera, MSCI World: ' + (Array.isArray(j) ? j.filter(p => /-(28|29|30|31)$/.test(giorno(p[0]))).map(p => giorno(p[0]).slice(5) + ' ' + f2(p[1])).join('  ') : j)); }
  console.log('FINE');
})();
