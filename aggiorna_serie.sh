#!/bin/bash
# Aggiorna le serie storiche degli ETF fino all'ultimo mese chiuso e le propone su GitHub. Dal Mac:
#   cd ~/etf-monitor && git pull && ./aggiorna_serie.sh
# Puo' durare molte ore: Morningstar fa pause obbligate. Si puo' interrompere (Ctrl+C) e rilanciare: riprende da dove era.
# Non pubblica niente: crea un ramo, e il merge lo fa Corrado.
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/.homebrew/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
command -v node >/dev/null || { echo "Node non trovato su questo Mac."; exit 1; }
LAVORO="$HOME/.etf-serie"
pulito() { [ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "Ci sono modifiche non salvate in $(pwd): mi fermo per non mescolarle."; exit 1; }; }
pulito
[ "$(git branch --show-current)" = "main" ] || { echo "La cartella non e' sul ramo main: mi fermo."; exit 1; }

SVEGLIO=""; command -v caffeinate >/dev/null && SVEGLIO="caffeinate -i"   # il Mac non va in stop durante la raccolta
$SVEGLIO node strumenti/raccogli_serie.js "$LAVORO"

pulito
git pull --ff-only
RAMO="serie-$(date +%Y-%m-%d-%H%M)"
git checkout -b "$RAMO"
# se qualcosa va storto prima del salvataggio, si torna a main com'era
trap 'git checkout -q -- data/series.json api/data.js; git checkout -q main; git branch -q -D "$RAMO"; echo "Non ho cambiato niente."' ERR
node strumenti/raccogli_serie.js "$LAVORO" --applica
node --test test/*.test.js >/dev/null
git add data/series.json api/data.js
git commit -q -m "Serie storiche degli ETF rigenerate fino all'ultimo mese chiuso"
trap - ERR
git checkout -q main
git push -q -u origin "$RAMO"
URL="https://github.com/cb1816/etf-monitor/compare/main...$RAMO?expand=1"
echo; echo "FATTO. Per pubblicare: apri la pagina, premi «Create pull request» e poi «Merge»."; echo "$URL"
if [ "${SERIE_APRI:-si}" = "si" ] && command -v open >/dev/null; then open "$URL" || true; fi
