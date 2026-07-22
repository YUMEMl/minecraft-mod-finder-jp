#!/usr/bin/env python3
"""Cross-platform local server for MOD FINDER."""

from __future__ import annotations

import argparse
import functools
import http.server
import pathlib
import threading
import webbrowser


ROOT = pathlib.Path(__file__).resolve().parent


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="MOD FINDERをローカルで起動")
    parser.add_argument("--host", default="127.0.0.1", help="待受アドレス（既定: 127.0.0.1）")
    parser.add_argument("--port", type=int, default=4173, help="待受ポート。0で自動選択（既定: 4173）")
    parser.add_argument("--no-browser", action="store_true", help="ブラウザを自動で開かない")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    if not (ROOT / "index.html").is_file():
        raise SystemExit("index.htmlが見つかりません。サイトのフォルダ内で実行してください。")

    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT))
    server = http.server.ThreadingHTTPServer((args.host, args.port), handler)
    host, port = server.server_address[:2]
    browser_host = "127.0.0.1" if host in {"0.0.0.0", "::"} else host
    url = f"http://{browser_host}:{port}/"
    print(f"READY {url}", flush=True)
    print("終了するには Ctrl+C を押してください。", flush=True)

    if not args.no_browser:
        threading.Timer(0.35, webbrowser.open, args=(url,)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nサーバーを終了します。", flush=True)
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
