#!/usr/bin/env bash
# Run by `gradlew test`: the stage lists export.yml accepts, refuses and passes on.
set -u
here=$(cd "$(dirname "$0")" && pwd)
fails=0

expect() { # stages, expected "run|complete|data|items|quests|books" or "error", optional saved version
  local got
  if out=$(bash "$here/resolve-stages.sh" "$1" "${3:-}" 2>/dev/null); then
    get() { printf '%s\n' "$out" | sed -n "s/^$1=//p"; }
    got="$(get run)|$(get complete)|$(get data)|$(get items)|$(get quests)|$(get books)"
  else
    got=error
  fi
  if [ "$got" != "$2" ]; then
    echo "FAIL: stages='$1' version='${3:-}': got $got, want $2"
    fails=$((fails + 1))
  fi
}
has() { # stages, version, expected substring of the output
  case "$(bash "$here/resolve-stages.sh" "$1" "$2")" in *"$3"*) ;;
    *) echo "FAIL: stages='$1' version='$2' should print $3"; fails=$((fails + 1)) ;; esac
}

expect all "data,items,quests,books|true|true|true|true|true"
expect "" "data,items,quests,books|true|true|true|true|true"
expect "data,items,quests" "data,items,quests|false|true|true|true|false"
expect "quests items data books" "data,items,quests,books|true|true|true|true|true"
expect data "data|false|true|false|false|false"
expect items "data,items|false|true|true|false|false"
expect quests "quests|false|false|false|true|false"
expect books "books|false|false|false|false|true"
expect "data,quests" "data,quests|false|true|false|true|false"
expect " Quests, DATA quests,," "data,quests|false|true|false|true|false"
expect "data books" "data,books|false|true|false|false|true"
expect "items quests" "data,items,quests|false|true|true|true|false"
expect "items quests books" "data,items,quests,books|true|true|true|true|true"
expect "books,structures" "books|false|false|false|false|true"
expect structures error
expect "data,icons" error
expect "*" error

# A saved version has no guide pack: books is dropped, and the rest is still a full export.
expect all "data,items,quests|true|true|true|true|false" 2.9.1
expect "" "data,items,quests|true|true|true|true|false" 2.9.1
expect "data,items,quests" "data,items,quests|true|true|true|true|false" 2.9.1
expect "quests books" "quests|false|false|false|true|false" 2.9.1
expect books error 2.9.1
expect "books,structures" error 2.9.1
has all 2.9.1 "requested=data,items,quests,structures"
has all 2.9.1 "dropped=books"
has quests 2.9.1 "dropped="$'\n'
has all "" "dropped="$'\n'

has all "" "requested=data,items,quests,books,structures"
has all "" "not_exported=structures"
has items "" "data_added=true"
has items "" "requested=items"

if [ "$fails" -gt 0 ]; then exit 1; fi
echo "resolve-stages: all cases pass"
