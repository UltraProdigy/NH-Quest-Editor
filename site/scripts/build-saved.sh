#!/usr/bin/env bash
# Builds the saved versions in $VERSIONS into public/data/v/ (build-site.yml, from site/). A file of its own so
# that the cache key covers it. $INPUTS is what the key was made from; "current" says it was still so.
set -e

# Quests, trades and NEI ordering from the modpack's tag for the version; items, icons,
# recipes and GUI textures from its export. One at a time, to keep the disk free.
built=()
for v in $VERSIONS; do
  echo "::group::$v"
  out="public/data/v/$v"
  src="../saved/$v"
  rm -rf "$out" "$src"
  mkdir -p "$out" "$src"
  git -c advice.detachedHead=false clone -q --depth 1 --branch "$v" --filter=blob:none --sparse \
    https://github.com/GTNewHorizons/GT-New-Horizons-Modpack "$src/modpack"
  git -C "$src/modpack" sparse-checkout set config/betterquesting config/NEI config/vendingmachine
  # The tag's own date, so that building a version again gives the same files as were uploaded to R2.
  GENERATED_AT=$(git -C "$src/modpack" log -1 --format=%cI)
  export GENERATED_AT
  node scripts/game-data.ts "game-data-$v" "$src" > "$src.out"
  stages=$(sed -n 's/^stages=//p' "$src.out")
  built+=("$v=$(git -C "$src/modpack" rev-parse HEAD)=$(sed -n 's/^inputs=//p' "$src.out")")
  rm "$src.out"
  QUESTS_REPO=GTNewHorizons/GT-New-Horizons-Modpack \
  QUESTS_COMMIT=$(git -C "$src/modpack" rev-parse HEAD) \
  QUESTS_DATE=$(git -C "$src/modpack" log -1 --format=%cI) \
    npm run data:quests -- "$src/modpack/config/betterquesting/DefaultQuests" "$out/questbook.json"
  # Only the editor reads the raw files, and saved versions are view-only.
  rm "$out/quests-raw.json"
  DAILY_TAG="$v" GAME_DATA_STAGES="$stages" npm run data:items -- "$src/export.json.gz" "$src/icons" "$out/questbook.json" "$out"
  if [ -f "$src/gui-textures.tar.gz" ]; then tar -xzf "$src/gui-textures.tar.gz" -C "$out"; fi
  DAILY_TAG="$v" npm run data:recipes -- "$src/export.json.gz" "$src/icons" "$out/nei" \
    --ordering "$src/modpack/config/NEI/handlerordering.csv"
  rm -rf "$src"
  echo "::endgroup::"
done

if [ "${built[*]}" = "$INPUTS" ]; then
  echo "current=true" >> "$GITHUB_OUTPUT"
else
  echo "::warning title=Saved versions not cached::A tag or release changed during the build: ${built[*]} instead of $INPUTS."
fi
