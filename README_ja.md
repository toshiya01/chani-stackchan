# チャニ — おしゃべりするｽﾀｯｸﾁｬﾝ ファームウェア

[English](./README.md) · [한국어](./README_ko.md) · **日本語**

**チャニ**は、M5Stack **CoreS3 ｽﾀｯｸﾁｬﾝ**を話し相手にするファームウェアです。
頭をトンと触って話しかけると、OpenAI のリアルタイム音声ですぐに答え、表情を変え、うなずきます。

公式の [ｽﾀｯｸﾁｬﾝ ファームウェア](https://github.com/stack-chan/stack-chan)（Apache 2.0）をもとにしています。標準の性格設定は韓国語ですが、日本語・英語でも話せます。

> このファームウェアには API キーが入っていません。各自の OpenAI キーを SD カードのファイルに書いて使います。

## できること

| 分類 | 機能 |
|---|---|
| 会話 | リアルタイム音声会話（韓国語・英語・日本語）、話の途中で割り込み、ウェブ検索 |
| 体 | 表情・目の形、話に合わせた首の動き、「上を向いて」「首を振って」などの言葉で動作 |
| 生活 | タイマー・アラーム、毎日のお知らせ、ToDo リスト、天気、Google カレンダー（読む・予定追加） |
| 記憶 | 「覚えて」と言ったことに加え、名前・好きなもの・約束などの大事なことを自分で覚える（新しい15件）、「忘れて」で削除 |
| 感覚 | カメラで見て説明、近づくと反応（近接センサー）、持ち上げ・トントンに反応、頭をなでる（2回なでるか3回ポンポンでハート）、暗いと夜モード |
| 遊び | じゃんけん・しりとり・20の扉、RFID カードで衣装（顔）を変える、ミニゲーム |
| 設定 | 声で音量・声の種類を変更、スマホ（Bluetooth）から設定 |
| 聴く | インターネットラジオ（「ラジオつけて」、頭をトンとすると停止） |
| パソコン | Claude Code などパソコンの MCP クライアントから届いたお知らせを話す（`mcpToken` が必要） |
| 実験機能 (v1.1) | しぐさで返事（`tiltAnswer`、初期はオフ — まだうまく認識できません）、夜は小さな声、写真日記（「これ撮っておいて」、SD カード `chani-photos`）、ラララで歌う、手で首のダンスを教える（「ダンス教えるね」→「踊って」）、近づいた人にあいさつ（`visitorPhoto`、初期はオフ） |

## 必要なもの

- M5Stack **CoreS3** ｽﾀｯｸﾁｬﾝ（M5StackChan）
- USB-C データケーブル、Chrome または Edge が使えるパソコン
- microSD カード（FAT32、32GB 以下推奨）
- [OpenAI API キー](https://platform.openai.com/api-keys) — **使った分だけ料金がかかります。** 利用上限を必ず設定してください。

## インストール（約30分）

### 1. ブラウザでファームウェアを書き込む（かんたん）

1. ｽﾀｯｸﾁｬﾝを USB でパソコンにつなぎます。
2. Chrome か Edge で **[チャニ インストールページ](https://toshiya01.github.io/chani-stackchan/)** を開きます。
3. **インストール** を押し、**`USB JTAG/serial debug unit`** と書かれたポートを選んで **接続** します。
4. 英語の画面で **Install Chani…** →「Erase device」のチェックを外す → **Next** → **Install** を押します。
5. **Installation complete** と出たら **Next** で閉じ、背面のリセットボタンを一度押します。

> インストールページは本体の設定（Wi-Fi・記憶）を消しません。まっさらにしたいときは「Erase device」にチェックを入れてください。

### 1-1. コマンドで書き込む（上級）

[Releases](https://github.com/toshiya01/chani-stackchan/releases) から `chani-cores3-v1.0.0.bin` をダウンロードして:

```bash
pip install esptool
esptool --chip esp32s3 write-flash 0x0 chani-cores3-v1.0.0.bin
```

> このファイル1つで書き込むと設定領域も消えます（初回インストール用）。設定を残して更新するときは Releases の部品ファイルを使います:
> `esptool --chip esp32s3 write-flash 0x0 bootloader.bin 0x8000 partition-table.bin 0x10000 chani-app.bin 0xfa0000 chani-mod.xsa`

### 2. SD カードに設定ファイルを置く

1. [`docs/chani/chani.example.json`](./docs/chani/chani.example.json) をダウンロードし、名前を **`chani.json`** に変えます。
2. テキストエディタで開き、`openaiApiKey` と `wifi` の名前・パスワードを自分のものにします。
3. SD カードの **いちばん上（フォルダの外）** に保存し、カードを差してリセットします。

起動のたびにこのファイルを読んで本体に保存します。値を変えたいときはファイルを直して再起動してください。

### 3. 話しかける

顔が表示されたら **頭をトン** と触って話しかけます。

- 「こんにちは、あなたは誰？」
- 「今日の天気は？」・「3分タイマーをセットして」・「今週の予定を教えて」
- 「できるだけ上を向いたままでいて」・「首を振って」
- 「もっと大きな声で」・「声を変えて」
- 「私の誕生日は5月3日。覚えて」
- 「前に何が見える？」（カメラ）

会話を終えるときは、もう一度頭をトンと触ります。

## 設定ファイルの項目（`chani.json`）

| 項目 | 意味 | 例 |
|---|---|---|
| `openaiApiKey` | **必須。** OpenAI API キー | `"sk-..."` |
| `wifi` | Wi-Fi の名前・パスワード。オープン Wi-Fi は `""`（接続後にログイン画面が出るものは使えません） | `{"ssid":"...","password":"..."}` |
| `wifiNetworks` | 追加で覚える Wi-Fi（最大10個、電波の強いものに接続） | `[{"ssid":"...","password":"..."}]` |
| `language` | 画面の言語 `ko` / `en` / `ja` / `zh-CN` | `"ja"` |
| `timezone` | タイムゾーン | `"Asia/Tokyo"` |
| `robotName` | ロボットの名前 | `"チャニ"` |
| `userName` | あなたの呼び名（空なら名前なし） | `"たろう"` |
| `voice` | 声 `noeul`（韓国語女性）`marin` `cedar` `harema`（日本語女性）`shida`（日本語男性）`gleam` `meridian` | `"harema"` |
| `weatherCity` | 天気の都市と座標（標準はソウル） | `{"name":"東京","latitude":35.68,"longitude":139.69}` |
| `extraInstructions` | 性格・話し方に追加する指示（1500字まで） | `"いつも日本語で短く答えて"` |
| `webSearch` / `camera` / `proximity` | ウェブ検索 / カメラ / 近接反応を切るときは `false` | `true` |
| `radio` / `nightQuiet` / `petting` | ラジオ / 夜の小さな声 / なでる反応を切るときは `false` | `true` |
| `visitorPhoto` | `true` で近づいた人を写真1枚で確かめてあいさつ（写真は OpenAI へ送信、1日10回まで） | `false` |
| `mcpToken` | パソコンからのお知らせ用の秘密の文字列（32文字以上）。同じ Wi-Fi で `http://<チャニのアドレス>:8080/mcp` | |
| `googleCalendar` | Google カレンダー連携（上級、下記参照） | |

日本語で話してほしいときは `"extraInstructions": "いつも日本語で答えて。"` と、日本語の声を設定してください。

**スマホから設定:** SD カードの代わりに、Chrome の ｽﾀｯｸﾁｬﾝ Web ツール（Bluetooth）→ 設定 →「チャニ（OpenAI）」でキー・名前・声を入れられます。スマホで入れた値がカードより優先されます。

### Google カレンダー（上級）

Google Cloud で OAuth クライアント（デスクトップアプリ）を作り、Calendar API を有効にして、下記の権限で refresh token を取得し `chani.json` に入れます。

```json
"googleCalendar": { "clientId": "...", "clientSecret": "...", "refreshToken": "..." }
```

必要な権限: `calendar.events`（予定の読み取り・追加）、`calendar.calendarlist.readonly`（共有カレンダー一覧）。Google カレンダーでチェックされたカレンダーを10個まで、1週間分の予定を30件まで読みます。

## トラブルシューティング

| 症状 | 対処 |
|---|---|
| 書き込み直後に画面が灰色・黒 | リセットボタンをもう一度押します（書き込み直後の初回起動でたまに起きます）。 |
| 頭を触っても答えない | `chani.json` がカードのいちばん上にあるか、キーが正しいか、Wi-Fi が 2.4GHz かを確認してください。 |
| 画面に `?` が出る | フォントにない文字です。Issue で知らせてください。 |
| 予定を知らない | そのカレンダーが Google カレンダーでチェックされているか、権限を2つとも許可したかを確認してください。以前にサインインした場合は、もう一度サインインして `chani.json` の `googleCalendar` を新しい値に替えてください。 |
| 音が途切れる | ルーターの近くで試してください。会話中はほかのインターネット通信をしない作りです。 |

## プライバシーと料金

- 会話の音声は OpenAI に送られます。カメラの写真は「見て」「撮っておいて」と頼んだときと、`visitorPhoto` をオンにしたときだけ送ります（`store:false`）。写真日記の写真は SD カードにだけ保存します。
- 天気は座標だけを Open-Meteo に送ります。本体は会話の内容やキーをログに残しません。
- **SD カードにキーがそのまま入っています。** カードを人に渡したり、なくしたりしないでください。
- OpenAI の料金はキーの持ち主にかかります。[利用上限](https://platform.openai.com/settings/organization/limits)を設定してください。

## 自分でビルド・コントリビュート

- [firmware/README.md](./firmware/README.md) の開発環境（Moddable SDK、ESP-IDF）を用意して、
  `npm run mod:build -- --mode=release mods/examples/openai_live_webrtc/manifest.release.json`
- チャニのコード: `firmware/mods/examples/openai_live_webrtc/`
- テスト: `npm run test:openai-live`
- バグやアイデアは [Issues](https://github.com/toshiya01/chani-stackchan/issues) へ、修正は Pull Request でお願いします。キーや Wi-Fi パスワードをコミットしないよう注意してください。

## ライセンス

- コード: [Apache License 2.0](./LICENSE)（元の ｽﾀｯｸﾁｬﾝと同じ）
- 韓国語フォント `StackchanKO-Medium`: NanumSquare Neo（© NAVER Corp.）のサブセット、[SIL Open Font License 1.1](./firmware/host/modules/ui/assets/fonts/StackchanKO-Medium.OFL.txt)
- 元の ｽﾀｯｸﾁｬﾝ README: [docs/upstream](./docs/upstream/README_ja.md)
