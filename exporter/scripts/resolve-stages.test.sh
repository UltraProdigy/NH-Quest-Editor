#!/usr/bin/env bash
# Run by `gradlew test`: the stage lists export.yml accepts, refuses and passes on.
set -u
here=$(cd "$(dirname "$0")" && pwd)
fails=0

expect() { # stages, publish, expected "run|complete|data|items|quests" or "error"
  local got
  if out=$(bash "$here/resolve-stages.sh" "$1" "$2" 2>/dev/null); then
    get() { printf '%s\n' "$out" | sed -n "s/^$1=//p"; }
    got="$(get run)|$(get complete)|$(get data)|$(get items)|$(get quests)"
  else
    got=error
  fi
  if [ "$got" != "$3" ]; then
    echo "FAIL: stages='$1' publish=$2: got $got, want $3"
    fails=$((fails + 1))
  fi
}

expect all true "data,items,quests|true|true|true|true"
expect "" true "data,items,quests|true|true|true|true"
expect "data,items,quests" true "data,items,quests|true|true|true|true"
expect "quests items data books" false "data,items,quests|true|true|true|true"
expect data false "data|false|true|false|false"
expect items false "data,items|false|true|true|false"
expect quests false "quests|false|false|false|true"
expect "data,quests" false "data,quests|false|true|false|true"
expect " Quests, DATA quests,," false "data,quests|false|true|false|true"
expect "data books" false "data|false|true|false|false"
expect data true error
expect quests true error
expect books false error
expect "books,structures" false error
expect "data,icons" false error
expect "*" false error

out=$(bash "$here/resolve-stages.sh" all false)
case "$out" in *"requested=data,items,quests,books,structures"*"not_exported=books,structures"*) ;;
  *) echo "FAIL: all should request every stage and leave books, structures not exported"; fails=$((fails + 1)) ;; esac
out=$(bash "$here/resolve-stages.sh" items false)
case "$out" in *"requested=items"*"data_added=true"*) ;;
  *) echo "FAIL: items should add data"; fails=$((fails + 1)) ;; esac

if [ "$fails" -gt 0 ]; then exit 1; fi
echo "resolve-stages: all cases pass"
