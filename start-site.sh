#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)

if command -v python3 >/dev/null 2>&1; then
  exec python3 "$SCRIPT_DIR/start_site.py" "$@"
fi

if command -v python >/dev/null 2>&1 && python -c 'import sys; raise SystemExit(0 if sys.version_info.major == 3 else 1)'; then
  exec python "$SCRIPT_DIR/start_site.py" "$@"
fi

printf '%s\n' 'Python 3が見つかりません。Python 3をインストールしてから再実行してください。' >&2
exit 1
