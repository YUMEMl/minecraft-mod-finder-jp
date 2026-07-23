# MOD FINDER

Minecraft Japan Wikiの「MOD一覧」と、Wiki未掲載のModrinth人気MODを、目次・Loader・Minecraft Version・カテゴリ・掲載元・キーワードで絞り込めるシンプルな表形式のサイトです。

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

## データについて

- 掲載件数: 合計1,423件（Wiki 586件＋Modrinth追加837件）
- Modrinth追加分: ダウンロード数上位1,000件からWiki掲載分など163件を重複除外
- Modrinth追加837件の説明は、簡潔な日本語へ変換
- 英語の原文も内蔵し、日本語・英語どちらの説明語句でも検索可能
- 掲載元フィルターで「Minecraft Japan Wiki」「Modrinth」を切り替え可能
- オンライン時はMinecraft Japan Wiki APIからWiki一覧を自動更新
- APIへ接続できない場合も、Wiki・Modrinth双方の内蔵スナップショットで表示
- 目次の上に導入案内と5色のバージョン識別色表を表示
- Wiki由来のVersionセルは参照元の動作確認色を反映
- 12カテゴリの目次はLoader・Version・検索語・掲載元と連動し、該当件数を表示
- 0件のカテゴリは無効化し、目次から他条件を保持したままカテゴリを切替可能
- 検索結果は該当する全MODを表示
- 全MODに「直接DL」と「配布ページ」を表示
- 右側に機能追加・MOD掲載・バグ報告用のGitHub案内を表示
- Loader表示の下から写真ギャラリーを新規タブで表示
- Loaderを1つ＋Versionを選択した時だけ、完全一致を確認できた直接DLを有効化
- Modrinthは公式APIで完全一致を照合し、CurseForgeは公式ファイルID付きURLの内蔵スナップショットから完全一致を選択
- 完全一致を確認できないMODは誤ファイルを取得せず、直接DLを無効表示。配布ページから手動選択可能
- MOD名・説明・作者・SMP・VersionをWiki風の一覧表で表示
- ダーク／ライトモード切替（初期設定はダーク、前回の選択状態を保存）
- Loader表記がない項目は、参照元Wikiの掲載方針に基づきForgeとして分類

導入可否は、各MOD行の「配布ページ」から最新の公式情報を確認してください。

## アクセス解析

公開サイトではGoogle Analytics 4（測定ID: `G-X2BQ5KWDEY`）を使用しています。ローカル起動時の閲覧を集計に混ぜないため、`yumeml.github.io`で公開されたページだけ計測します。

## ファイル構成

- `index.html` — ページ本体
- `styles.css` — レスポンシブデザイン
- `app.js` — 検索、絞り込み、Wiki同期
- `start_site.py` — Windows／Linux／macOS共通のローカルサーバー
- `start-site.sh` — Linux／macOS用起動スクリプト
- `start-site.command` — macOSダブルクリック起動用
- `data/mods-data.js` — `file://`でも動く内蔵データ
- `data/mods.json` — 同じデータのJSON版
- `data/modrinth-data.js` — Wiki未掲載のModrinth追加データ
- `data/modrinth.json` — Modrinth追加データのJSON版
- `data/curseforge-files-data.js` — `file://`でも使えるLoader・Version完全一致のCurseForgeファイル情報
- `data/curseforge-files.json` — 同じCurseForgeファイル情報のJSON版
- `assets/favicon-creeper-v2.png` — icon
  

## クレジットとライセンス

データ参照元: [Minecraft Japan Wiki — MOD一覧](https://minecraftjapan.miraheze.org/wiki/MOD%E4%B8%80%E8%A6%A7) ／ [Modrinth — Mods](https://modrinth.com/mods)

Minecraft Japan Wikiの参照データは [Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.ja) に基づき再構成しています。本サイトも参照データを含む形で非営利・継承条件を守って利用してください。Modrinth追加分は各プロジェクトの配布ページへリンクしています。

MinecraftはMojang Studiosの商標です。このサイトは非公式コミュニティツールであり、Mojang StudiosおよびMinecraft Japan Wikiの公式サービスではありません。
