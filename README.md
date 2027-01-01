# MOD FINDER

Minecraft Japan Wikiの「MOD一覧」と、Wiki未掲載のModrinth人気MODを、目次・Loader・Minecraft Version・カテゴリ・掲載元・お気に入り・キーワードで絞り込めるシンプルな表形式のサイトです。

## 開き方

`index.html` をダブルクリックしてください。サーバーやインストール作業は不要です。

ローカルサーバーで確認する場合は、このフォルダで次を実行します。

```powershell
python -m http.server 4173
```

その後、ブラウザで `http://localhost:4173` を開きます。

## 対応環境

- Windows 10／11
- Linux（x86_64／ARM64）
- macOS（Apple Silicon／Intel）
- Chrome、Firefox、Edge、Safariの現行版

このサイトはブラウザで動く静的サイトなので、CPUアーキテクチャ固有の実行ファイルは使用しません。`index.html` を直接開く方法はすべての対応OSで利用できます。

ローカルサーバーを自動起動する場合:

- Windows: `py start_site.py`
- Linux: `./start-site.sh`
- macOS: `start-site.command` をダブルクリック、または `./start-site.sh`

Linux／macOSで実行権限がない場合は、最初に `chmod +x start-site.sh start-site.command` を実行してください。Python 3のみ使用し、追加ライブラリは不要です。

## データと主な機能

- 掲載件数: 合計1,449件（Wiki 597件＋Modrinth追加852件）
- Modrinth追加分: ダウンロード数上位1,000件からWiki掲載分など148件を重複除外
- Modrinth追加852件の説明は、簡潔な日本語へ変換（英語原文も内蔵しツールチップおよび日英検索に対応）
- Wiki掲載MODのうちModrinth／CurseForgeで確認できる項目は過去Version履歴も統合し、`1.21.1` や `1.20.1` など旧Version指定でも漏れなく検索可能
- 掲載元フィルターで「Minecraft Japan Wiki」「Modrinth」を切り替え可能
- オンライン時はMinecraft Japan Wiki APIからWiki一覧を自動更新（内蔵データの複数Version履歴・ID・お気に入り状態も維持）
- APIへ接続できない場合も、Wiki・Modrinth双方の内蔵スナップショットで表示
- 目次の上に導入案内と6色のバージョン識別色表（`26.x`・`1.21.x`・`1.20.x`・`1.19.x`、新世代バージョンへ動的追従）を表示
- Version選択は `26.x シリーズすべて` などのシリーズ一括指定と、`26.4.1`・`1.21.1` などの個別Version指定の両方に対応
- スペース区切りによる複数語AND検索と、`-語句` による除外検索に対応
- 複数MOD Loader選択時の一致条件を「いずれか (OR)」「すべて (AND)」で切替可能
- 各MOD行の「☆／★」でお気に入り保存（ブラウザ内 `localStorage` 保存）・お気に入りのみ絞り込み・Markdown一覧コピー出力に対応
- 「○ マルチ(SMP)対応のみ」「↓ 直接DL可能のみ」のクイック絞り込みに対応
- 並び順は「参照元・掲載順」「人気順（DL数順）」「更新が新しい順」「Versionの新しい順」「名前順」に対応
- Wikiのバッジから抽出した前提MODタグ（例：`Fabric API`、`Cloth Config API`）をクリックして即座に検索可能
- Loaderを1つ＋個別Versionを選択した時だけ、完全一致を確認できた直接DLを有効化（Modrinth公式API＋CurseForgeファイルID内蔵スナップショット 11,578組）
- ダーク／ライトモード切替（初期設定はダーク、前回の選択状態を保存）
- Loader表記がない項目は、参照元Wikiの掲載方針に基づきForgeとして分類

導入可否は、各MOD行の「配布ページ」から最新の公式情報を確認してください。

## データスナップショットの更新方法

追加ライブラリ不要（Python 3標準ライブラリのみ）で、最新のWiki・Modrinth上位1,000件・CurseForge直接DLファイル情報を一括再取得できます。

```bash
python3 scripts/update_data.py
python3 scripts/sync_readme_counts.py
```

オプション:

- `--skip-curseforge`: CurseForgeファイルIDの再取得を省略して高速更新
- `--dry-run`: ファイル書き出しを行わず取得と検証のみ実行

GitHub上では `.github/workflows/update-data.yml` により、毎週自動（およびActionsタブからの手動実行）でスナップショットを更新できます。

## ファイル構成

- `index.html` — ページ本体
- `styles.css` — レスポンシブデザイン
- `app.js` — 検索、絞り込み、お気に入り管理、Wiki同期
- `start_site.py` — Windows／Linux／macOS共通のローカルサーバー
- `start-site.sh` — Linux／macOS用起動スクリプト
- `start-site.command` — macOSダブルクリック起動用
- `scripts/update_data.py` — Wiki・Modrinth・CurseForge内蔵スナップショット更新スクリプト
- `scripts/sync_readme_counts.py` — スナップショット検証・README件数同期スクリプト
- `.github/workflows/update-data.yml` — GitHub Actions定期自動更新ワークフロー
- `data/mods-data.js` / `data/mods.json` — Wiki掲載MOD内蔵スナップショット
- `data/modrinth-data.js` / `data/modrinth.json` — Wiki未掲載のModrinth追加データ
- `data/curseforge-files-data.js` / `data/curseforge-files.json` — Loader・Version完全一致のCurseForgeファイル情報
- `assets/favicon-creeper-v2.png` — サイトアイコン
- `assets/loaders/*` — 各MOD Loader（NeoForge、Forge、Fabric、Quilt、LiteLoader、Rift、ModLoader、Legacy Fabric、Babric、Ornithe）のアイコン

## クレジットとライセンス

データ参照元: [Minecraft Japan Wiki — MOD一覧](https://minecraftjapan.miraheze.org/wiki/MOD%E4%B8%80%E8%A6%A7) ／ [Modrinth — Mods](https://modrinth.com/mods)

Minecraft Japan Wikiの参照データは [Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.ja) に基づき再構成しています。本サイトも参照データを含む形で非営利・継承条件を守って利用してください。Modrinth追加分は各プロジェクトの配布ページへリンクしています。

MinecraftはMojang Studiosの商標です。このサイトは非公式コミュニティツールであり、Mojang StudiosおよびMinecraft Japan Wikiの公式サービスではありません。
