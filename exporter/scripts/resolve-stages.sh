#!/usr/bin/env bash
# Usage: resolve-stages.sh <stages> [version]
# Checks an export.yml stage list the way the exporter reads it (Stages.java) and prints
# key=value lines for $GITHUB_OUTPUT. Fails on an unknown stage or a list with nothing to run.
# With a saved version, books and structures are dropped: those clients ship no guide pack, and structures are latest only.
set -euo pipefail
set -f

all="data items quests books structures"
implemented="data items quests books structures"
# Only when named: not in "all" and not needed for a full export.
extra="lang"
spec=$(printf '%s' "${1:-}" | tr '[:upper:],' '[:lower:] ')
[ -n "${spec// /}" ] || spec=all

asked=" "
for s in $spec; do
  if [ "$s" = all ]; then
    asked=" $all "
    continue
  fi
  case " $all $extra " in
    *" $s "*) ;;
    *) echo "Unknown export stage \"$s\"; known: all, ${all// /, }, ${extra// /, }" >&2; exit 1 ;;
  esac
  case "$asked" in *" $s "*) ;; *) asked="$asked$s " ;; esac
done

version=${2:-}
dropped=
if [ -n "$version" ]; then
  implemented=" $implemented "
  for s in books structures; do
    implemented="${implemented/ $s / }"
    case "$asked" in *" $s "*) asked="${asked/ $s / }"; dropped="${dropped:+$dropped,}$s" ;; esac
  done
  if [ -n "$dropped" ] && [ -z "${asked// /}" ]; then
    echo "Saved version $version runs no books or structures stage." >&2
    exit 1
  fi
fi

has() { case "$asked" in *" $1 "*) return 0 ;; esac; return 1; }
# In the exporter's order, so the list reads the same in the summary and stages.json.
requested=() run=() pending=()
for s in $all $extra; do
  has "$s" || continue
  requested+=("$s")
  case " $implemented $extra " in *" $s "*) run+=("$s") ;; *) pending+=("$s") ;; esac
done
on() { case " ${run[*]-} " in *" $1 "*) echo true ;; *) echo false ;; esac; }

added=false
if [ "$(on items)" = true ] && [ "$(on data)" = false ]; then
  # Item icons are found by walking the recipes.
  run=(data "${run[@]}")
  added=true
fi
complete=true
for s in $implemented; do [ "$(on "$s")" = true ] || complete=false; done

if [ ${#run[@]} -eq 0 ]; then
  echo "No stage with an exporter in \"${1:-}\" (${pending[*]-} have none yet)." >&2
  exit 1
fi

join() { local IFS=,; echo "$*"; }
echo "requested=$(join "${requested[@]}")"
echo "run=$(join "${run[@]-}")"
echo "not_exported=$(join "${pending[@]-}")"
echo "data=$(on data)"
echo "items=$(on items)"
echo "quests=$(on quests)"
echo "books=$(on books)"
echo "structures=$(on structures)"
echo "lang=$(on lang)"
echo "data_added=$added"
echo "dropped=$dropped"
echo "complete=$complete"
