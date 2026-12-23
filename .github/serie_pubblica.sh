#!/bin/bash
# Usato da .github/workflows/serie.yml, sul main appena scaricato: controlla il ramo $RAMO e, se tutto torna, pubblica i soli file $FILE.
set -uo pipefail
ferma() {   # niente su main: decide Corrado
  echo "NON pubblicato: $1"
  local testo="@cb1816 le serie storiche NON sono state pubblicate: $1. Finche' non si risolve restano quelle di prima. Incolla questo messaggio a Claude."
  gh pr create --base main --head "$RAMO" --title "Serie storiche da controllare" --body "$testo" || gh issue create --title "Serie storiche da controllare" --body "$testo Ramo: $RAMO"
  exit 0
}
git fetch -q origin "$RAMO" || ferma "ramo non leggibile"
capo=$(git rev-parse FETCH_HEAD)
altri=$(git diff --name-only "$(git merge-base HEAD "$capo")" "$capo" | grep -vxF -f <(printf '%s\n' $FILE) || true)
[ -z "$altri" ] || ferma "il ramo cambia anche altri file ($(echo $altri))"
mkdir -p "$RUNNER_TEMP/vecchia" "$RUNNER_TEMP/nuova"
git archive HEAD data/series.json api/data.js | tar x -C "$RUNNER_TEMP/vecchia"
git archive "$capo" data/series.json api/data.js | tar x -C "$RUNNER_TEMP/nuova" || ferma "file mancanti"
esito=$(node strumenti/verifica_serie.js "$RUNNER_TEMP/vecchia" "$RUNNER_TEMP/nuova") || ferma "$esito"
echo "$esito"
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
for i in 1 2 3; do
  git checkout -q "$capo" -- $FILE || ferma "file mancanti"
  node --test test/*.test.js >/dev/null || ferma "i test del progetto non passano con le serie nuove"
  # autore Corrado, committente il bot: Vercel (piano Hobby) pubblica solo i commit del titolare, come in avvisi.yml
  git commit -q --author="cb1816 <291466477+cb1816@users.noreply.github.com>" -m "$esito" || ferma "nessuna novita' rispetto a quelle pubblicate"
  if git push -q origin HEAD:main; then
    n=$(gh issue create --title "Serie storiche aggiornate" --body "@cb1816 fatto, non serve niente da parte tua. $esito") && gh issue close "$n"
    for v in $(gh issue list --state open --search "Serie storiche ferme in:title" --json number -q '.[].number'); do gh issue close "$v"; done
    exit 0
  fi
  git fetch -q origin main; git reset -q --hard origin/main
done
ferma "GitHub non ha accettato la pubblicazione"
