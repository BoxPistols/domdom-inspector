# DomDom Inspector

[![CI](https://github.com/BoxPistols/domdom-inspector/actions/workflows/ci.yml/badge.svg?event=pull_request)](https://github.com/BoxPistols/domdom-inspector/actions/workflows/ci.yml)

[English](./README.en.md) | **日本語**

**Hover any element to see its design values — and match them against your design tokens.**
A zero-config Chrome extension for design measurement on any website: MUI, Tailwind, CSS Modules, or plain CSS.

どんなサイトでも要素にホバーするだけで色・余白・角丸・タイポグラフィを計測し、デザイントークンと照合できる Chrome 拡張。

## Features / 機能

- **Inspect mode** (`Alt+I` on Windows/Linux, `Option+Shift+I` on Mac; exit with `Esc`) — hover any element to see a floating badge with its computed design values: text color, background, spacing (margin/padding), border-radius, typography
- **Rogue-value detection** — spacing that is not a multiple of 4px is flagged (`tokenLint.ts`), making design-system drift visible at a glance
- **Design token matching (zero config)** — on MUI pages the theme is auto-detected from `ThemeProvider`; matched values are annotated with the token name, unmatched values flagged as rogue with the nearest token (`muiTheme.ts` / `tokenDict.ts`)
- **MUI theme auto-detection** — when the page uses MUI, the theme (palette / spacing / border radius / font sizes) is read from its `ThemeProvider` and merged into token matching automatically — nothing to paste or configure
- **CSS variable names** — when a value is declared with a CSS variable (`var(--text)`), the badge shows the variable name so you can verify the UI is built on your design tokens
- Rendered-by list (`Alt+Click`, `Option+Click` on Mac) — lists the components that rendered the element. Display only; on React dev builds the badge also shows the source file name and line number
- Shadow DOM and iframes — inspects elements inside open shadow roots and inside iframes
- **Parent/child navigation** — click to pin the selection, then use the badge buttons (or `↑` / `↓`) to widen it to the parent or narrow it to the child; works on any site including plain HTML/CSS (DOM ancestry, not just React)
- Works anywhere — React apps (dev or production build) and non-React pages alike. On React development builds, component names are shown as context (blue = MUI / green = your code / gray = other); design measurement itself never requires React
- **Bilingual** — English / Japanese UI, switches with the browser locale

## 読めるもの・見分けられないもの

| | Reactの開発ビルド | 本番のサイト |
|---|---|---|
| 色・余白・角丸・文字サイズ | 読める | 読める |
| 宣言されたCSS変数名 | 読める | 読める |
| MUIのテーマとの一致(トークン名) | 読める | 読める |
| `:root`のCSS変数との一致(変数名) | 読める | 読める |
| MUI / 自作 / その他の分類 | ソースのパスで判定する | `Mui…`のクラス名でMUIだけを見分ける。自作のコンポーネントを含め、それ以外はグレーで出る |
| Alt+Clickのコンポーネント名 | 読める | 読めない(一覧が空になる) |
| ファイル名と行番号 | 読める | 読めない |

Reactを使わないページでも、上の表の色・余白・角丸・文字サイズ・宣言されたCSS変数名・`:root`のCSS変数との一致は読めます。

バッジに出るCSS変数名は2種類あります。

- 宣言された変数名: その要素に`color: var(--text)`のように書かれている名前。変数の値を変えれば追従する
- 値の一致: 計算後の値が`:root`の変数やMUIのテーマの値と同じ、という意味の名前。同じ値を直接書いた要素にも出るので、変数を使っている証拠にはならない

見分けられないもの:

- 値をテーマ経由で書いたか、同じ値を直接書いたか。どちらも画面に出る値が同じになる
- sx・styled・インラインstyleのどれで書いたか。sxとstyledはemotionが同じ形のクラス(`css-…`)にする

> v0.6.0で削除した機能 / Removed in v0.6.0 — トークンカバレッジのサイドパネル。照合の辞書がMUIのテーマに限られていたため。CSS変数を辞書にする形での再検討はissue [#32](https://github.com/BoxPistols/domdom-inspector/issues/32)。

> v0.5.0で削除した機能 / Removed in v0.5.0 — エディタ連携(クリックでソースをエディタで開く機能と、その設定UI)、コンポーネントツリー、レンダープロファイリング、Page Vitals、Markdownレポート、BYOK AI監査の実装を削除した。コードはgitの履歴にある。再導入の検討はissue [#4](https://github.com/BoxPistols/domdom-inspector/issues/4) / [#5](https://github.com/BoxPistols/domdom-inspector/issues/5) / [#11](https://github.com/BoxPistols/domdom-inspector/issues/11)に残してある。モードを足すときの手順は`CLAUDE.md`の「4点配線」。

## Setup / セットアップ

```sh
pnpm install
pnpm dev        # 開発 (自動リロード付きで Chrome が起動)
pnpm build      # .output/chrome-mv3 に成果物 + 同期フォルダ (OneDrive 等) へ自動展開
pnpm build:only # 同期せずビルドだけ
pnpm sync       # 既存の成果物を同期フォルダへ展開するだけ
pnpm bump:patch # version を +0.0.1 (minor/major も可)。manifest/zip に自動反映
pnpm test       # ユニットテスト (vitest)
pnpm e2e        # popup スモーク (playwright、要 pnpm build)
```

手動読み込み: `pnpm build` 後、`chrome://extensions` → デベロッパーモード → 「パッケージ化されていない拡張機能を読み込む」→ `.output/chrome-mv3`

### 複数 PC で共有する (OneDrive 等) / Multi-PC dev sync

**`pnpm build` が同期フォルダへの展開まで自動で行う。** build 成果物を**実ファイルとしてコピー**し、複数 PC で同一の unpacked 拡張を共有できるようにする(symlink は OneDrive 同期で壊れるため実体コピー)。

- **内容が同じときは書かない**(OneDrive が毎ビルドで同じファイルを再アップロードしないため)
- **展開先が特定できない環境(CI・他人のクローン)では警告のみで build は成功する**
- 展開先の解決順: `EXT_SYNC_DIR` 環境変数 → `.env.local` の `EXT_SYNC_DIR` → macOS 自動検出(`~/Library/CloudStorage/OneDrive-*/Extensions`)→ Windows 自動検出(`%OneDrive%` 等)→ `~/OneDrive/Extensions`
- 別 PC / 別 OS では `.env.local` に `EXT_SYNC_DIR=/path/to/OneDrive/Extensions` を書く(`.env.local` は git 管理外)
- 展開後、各 PC で `chrome://extensions` → 「パッケージ化されていない拡張機能を読み込む」→ `<同期フォルダ>/domdom-inspector`。更新後は拡張の「更新」ボタン(⟳)で反映

## Using on deployed sites / デプロイ済みサイトでの利用

権限は最小化してある。既定で自動有効なのは `localhost` / `127.0.0.1` のみ:

1. 検査したいサイトを開き、拡張アイコン →「このページを検査」を押す
2. 許可の確認は出ず、そのまま検査が始まる。ショートカット(WindowsとLinuxはAlt+I、MacはOption+Shift+I)でも同じ。ボタンやショートカットを押したときにChromeがそのタブにだけ与える一時的な権限(`activeTab`)で動く
3. 右クリックの「この要素を検査」を、ボタンを押さずにどのサイトでも使いたいときは、popupのスイッチ「すべてのサイトで使う」をオンにする(任意)

ページを読むだけで、ページ内容の保存もリモートコード実行もしない。拡張はネットワーク要求を1つも発行せず、何も保存しない。出荷するJSに`fetch` / `XMLHttpRequest` / `WebSocket` / `sendBeacon`が無いことは`pnpm check:submission`が走査して確かめる。詳細は[`SECURITY.md`](./SECURITY.md)。

## Shortcuts / ショートカット

- `Alt+I`(WindowsとLinux) / `Option+Shift+I`(Mac) — インスペクトモード切替(popupの「使い方」内の「ショートカットを変更…」から `chrome://extensions/shortcuts` で再割当可能)
- `Alt+Click`(Macは`Option+Click`) — その要素を描画したコンポーネントの一覧を表示
- クリック — 選択を固定する。バッジに範囲を広げる(外側)・狭める(内側)・ホバーで選び直すボタンが出る。もう一度クリックで解除
- `↑` / `↓` — 範囲を外側へ広げる / 内側へ狭める(固定していなくても使える)
- `Esc` — 固定を解除。固定していなければインスペクトモード解除

popup のショートカット表示は `chrome.commands.getAll()` の実バインドを OS 表記で出す(WindowsはAlt+I、Macは⌥⇧I)。

## i18n

`chrome.i18n` で英語 (`default_locale`) と日本語に対応。ブラウザの UI 言語で自動切替。
- カタログ: `public/_locales/{en,ja}/messages.json`(単一の真実のソース)
- MAIN world は拡張 API を使えないため、bridge (ISOLATED) が `browser.i18n` で解決した文字列を postMessage で注入。英語をコード内の既定値として持ち、解決前でも動作する
- popup は `data-i18n` 属性で流し込み、ヘルプは UI 言語で英/日ブロックを出し分け
- 表示を確かめるときは、popupの最下行の「表示言語」で日本語・英語に一時的に切り替えられる。popupとそのタブのバッジに効き、タブを読み込み直すとChromeの言語に戻る(何も保存しない)

## Store distribution / ストア配信 (Chrome Web Store)

一般公開 (Public) + 全地域 前提。**公開手順の全ステップは [`PUBLISHING.md`](./PUBLISHING.md) に集約**。掲載文・権限説明の下書きは `STORE_LISTING.md`、プライバシーポリシー本文は `PRIVACY.md`。アイコンは `public/icon/{16,32,48,96,128}.png`。

配布用 zip は `pnpm zip`(→ `.output/domdom-inspector-<version>-chrome.zip`)。

## Architecture / アーキテクチャ

```
entrypoints/
  inspector.content.ts  MAIN world / document_start。フック確立 + インスペクタ本体
  bridge.content.ts     ISOLATED world。トグル指示の中継 + i18n 注入
  background.ts         ショートカットと右クリックメニュー → タブへ指示、全フレームのON/OFF同期
  popup/                対象ページの表示・検査の開始・全サイト許可・使い方
src/
  hook.ts            __REACT_DEVTOOLS_GLOBAL_HOOK__ への piggyback (自分からは設置しない)
  fiber.ts           要素情報の解決 (design-only / safe / dev の 3 段フォールバック)
  ownerStack.ts      React 19のOwner StacksからJSXの位置を取り出す (表示用)
  source.ts          ソース位置の表記の正規化 (表示用)
  muiTheme.ts        MUIテーマをFiberから発見する
  designStyle.ts     computed style からのデザイン値抽出 (純関数)
  cssVars.ts         値の背後で宣言されたCSS変数名の回収
  tokenDict.ts       トークン辞書の組み立てと照合 (純関数)
  tokenLint.ts       4px グリッド野良値検出 (純関数)
  classify.ts        MUI / 自作 / サードパーティ分類 (純関数)
  overlay.ts ほか    Shadow DOM 隔離のハイライト / デザインバッジ (overlayDom / overlayFormat / overlayStyles)
  inspector.ts       インスペクトモードの状態機械
  matches.ts         既定の対象オリジン (localhost / 127.0.0.1)
  types.ts           共有の型と文言の既定値
```

要素情報は 3 段フォールバック: React 無し → computed style のみ(`isReact:false`)/ production React → クラス名推定 + デザイン値 / dev React → コンポーネント名も解決。**デザイン計測は React 非依存**。

### 既知の制約 / Known limitations

- production ビルドでは自作コンポーネント名は原理的に取得不可(デザイン計測は全ビルドで動作)
- RSC(Server Components)はクライアント側 Fiber が無いためコンポーネント名対象外
- sandbox iframe(opaque origin)は注入対象外(blob/srcdoc iframe は対応済み)

## Documents / ドキュメント

| 目的 | ファイル |
|------|---------|
| 開発ガイド(アーキテクチャ/規約/地雷/テスト戦略) | [`CLAUDE.md`](./CLAUDE.md) |
| セキュリティ(監査エビデンス/脅威モデル/権限正当化) | [`SECURITY.md`](./SECURITY.md) |
| 配布(A: ローカル zip / B: Chrome Web Store) | [`PUBLISHING.md`](./PUBLISHING.md) |
| 掲載文・プライバシー | [`STORE_LISTING.md`](./STORE_LISTING.md) / [`PRIVACY.md`](./PRIVACY.md) |
| フェーズ計画(将来機能) | [`docs/ROADMAP.md`](./docs/ROADMAP.md) |
