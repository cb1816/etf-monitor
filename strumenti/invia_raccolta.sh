#!/bin/bash
# Una tantum (23/12/2026): manda su GitHub la raccolta gia' fatta, anche se non coincide con le serie vecchie, per farla controllare.
# Non pubblica: il controllo di GitHub la ferma, e decide Corrado. Uso: bash invia_raccolta.sh <cartella di etf-monitor>
set -euo pipefail
cd "$1"
[ -z "$(git status --porcelain --untracked-files=no)" ] && [ "$(git branch --show-current)" = "main" ] || { echo "La cartella non e' pulita sul ramo main: mi fermo."; exit 1; }
git pull -q --ff-only
RAMO="serie-$(date +%Y-%m-%d-%H%M)"
git checkout -q -b "$RAMO"
trap 'git checkout -q -- data/series.json api/data.js; git checkout -q main; echo "Non riuscito: non ho cambiato niente."' ERR
node - "$PWD" <<'J'
const fs=require('fs'),path=require('path'),os=require('os'),d=process.argv[2];
const st=JSON.parse(fs.readFileSync(path.join(os.homedir(),'.etf-serie','stato.json'),'utf8'));
const s={};for(const k of st.isin)if(st.fatti[k]&&st.fatti[k].serie)s[k]=st.fatti[k].serie;
if(st.fine!=='2026-11-30'||Object.keys(s).length<2300)throw new Error('raccolta incompleta');
fs.writeFileSync(path.join(d,'data','series.json'),JSON.stringify(s));
const f=path.join(d,'api','data.js'),t=fs.readFileSync(f,'utf8'),n=t.replace(/const SERIE_FINE = '[^']+';/,"const SERIE_FINE = '30/11/2026';");
if(n===t)throw new Error('SERIE_FINE non aggiornata');fs.writeFileSync(f,n);
console.log(Object.keys(s).length+' serie preparate');
J
git add data/series.json api/data.js
git commit -q -m "Serie storiche degli ETF a novembre 2026, da controllare: Morningstar ha cambiato lo storico"
trap - ERR
git checkout -q main
git push -q -u origin "$RAMO" 2>/dev/null
echo "INVIATO per il controllo: $RAMO"
