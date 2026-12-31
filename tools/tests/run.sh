#!/bin/sh
# 回帰テストをまとめて流す。先にサーバーを立てておく： npx http-server -p 8123 -s -c-1 .
# 使い方: sh tools/tests/run.sh [スクリーンショットの出力先]   （出力先の既定は /tmp/leopa-tests）
# 環境変数: CHROME（Chromium のパス）、PLAYWRIGHT（playwright モジュールのパス）、BASE（既定 http://localhost:8123）
OUT=${1:-/tmp/leopa-tests}
mkdir -p "$OUT"
cd "$(dirname "$0")"
for t in first kids2 pairfast card expo3 expo-crickets img nutrition study family behavior movement pairplan pair-recommend incubator sitter sorting names show-batch dex secret-morphs yokozuna phoenix activities playpen speed36 large-save themed-decor cage-sets care-note recovery offline compare compare-3d drinking care-groups sale-lock sitter-order show-best show-rating gallery new-year; do
  echo "== $t"
  if node "$t.js" "$OUT" > "$OUT/$t.log" 2>&1; then
    tail -3 "$OUT/$t.log"
  else
    tail -25 "$OUT/$t.log"
    exit 1
  fi
done
