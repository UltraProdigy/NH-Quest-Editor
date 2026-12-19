#!/usr/bin/env bash
# Run by `gradlew test`: the stage lists export.yml accepts, refuses and passes on.
set -u
here=$(cd "$(dirname "$0")" && pwd)
fails=0

expect() { # stages, expected "run|complete|data|items|quests" or "error"
  local got
  if out=$(bash "$here/resolve-stages.sh" "$1" 2>/dev/null); then
    get() { printf '%s\n' "$out" | sed -n "s/^$1=//p"; }
    got="$(get run)|$(get complete)|$(get data)|$(get items)|$(get quests)"
  else
    got=error
  fi
  if [ "$got" != "$2" ]; then
    echo "FAIL: stages='$1': got $got, want $2"
    fails=$((fails + 1))
  fi
}

expect all "data,items,quests|true|true|true|true"
expect "" "data,items,quests|true|true|true|true"
expect "data,items,quests" "data,items,quests|true|true|true|true"
expect "quests items data books" "data,items,quests|true|true|true|true"
expect data "data|false|true|false|false"
expect items "data,items|false|true|true|false"
expect quests "quests|false|false|false|true"
expect "data,quests" "data,quests|false|true|false|true"
expect " Quests, DATA quests,," "data,quests|false|true|false|true"
expect "data books" "data|false|true|false|false"
expect "items quests" "data,items,quests|true|true|true|true"
expect books error
expect "books,structures" error
expect "data,icons" error
expect "*" error

out=$(bash "$here/resolve-stages.sh" all)
case "$out" in *"requested=data,items,quests,books,structures"*"not_exported=books,structures"*) ;;
  *) echo "FAIL: all should request every stage and leave books, structures not exported"; fails=$((fails + 1)) ;; esac
out=$(bash "$here/resolve-stages.sh" items)
case "$out" in *"requested=items"*"data_added=true"*) ;;
  *) echo "FAIL: items should add data"; fails=$((fails + 1)) ;; esac

if [ "$fails" -gt 0 ]; then exit 1; fi
echo "resolve-stages: all cases pass"
