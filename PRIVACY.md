# Privacy Policy — DomDom Inspector

_Last updated: 2026-12-13_

DomDom Inspector ("the extension") is an inspector for how a web page's UI is implemented:
it measures the design values (colors, spacing, border-radius, typography) of page elements
and matches them against the user's design tokens. On React pages it additionally labels an
element with the component that renders it. This policy explains what the extension does
and does not do with your data.

**Single purpose**: the extension exists to measure the design values of a web page's UI
and check them against the design system that page is built on. Every feature serves that
one purpose, and no data is collected for any purpose at all.

## Summary

- **No telemetry, no analytics, no tracking.** The extension does not collect usage data.
- The extension issues no network requests. It has no backend, and the shipped code
  contains no `fetch`, `XMLHttpRequest`, `WebSocket` or `sendBeacon` call. Nothing you
  inspect leaves your machine.
- Nothing is stored. The extension has no settings and does not hold the `storage`
  permission. What it reads from a page is kept in memory only while it is displayed.
- **Localhost works out of the box; other sites are opt-in.** The extension activates
  automatically on `localhost` / `127.0.0.1`. Any other site is inspected only when you
  press "Inspect this page" or the shortcut on that tab (or turn on "Allow on all sites"),
  and even then it only reads the page — page content is never stored.

## Data the extension stores

None. The extension has no settings to remember and writes nothing to disk.

Versions before 0.5.0 kept their settings in the browser's extension storage (`chrome.storage.local`):
the editor choice, path mappings, and project folder paths detected on localhost pages. After the
update to 0.5.0 that data stays in your browser profile until you remove the extension, because an
extension without the `storage` permission cannot delete it. Version 0.5.0 and later never read it
and never send it. Removing the extension deletes it.

The extension reads the page's DOM and computed styles in memory to display design values.
When the page uses React, it also reads React's in-memory component tree to show component
names as context (and, if enabled, the MUI theme object to derive token names). This
information is used only to render the on-screen overlay and is **not stored, and not
transmitted**.

## Data the extension does NOT collect

- No page content, DOM, text, form input, or screenshots are stored or sent anywhere.
- No personal information and no browsing history.
- **Credentials of the sites you visit are never read.** The extension does not read login
  forms, passwords, cookies, or session tokens of any page it inspects, and it stores no
  authentication information of any kind.
- No analytics or crash reporting.

## Permissions

- `activeTab` — to read the current tab's origin when you open the popup.
- `scripting` — to inject the inspector into origins you have enabled.
- `contextMenus` — to add "Inspect this element" to the right-click menu. This grants no additional access to page content.
- `sidePanel` — to show the coverage result next to the page being measured. This grants no
  additional access to page content, and the result is held in memory only — it is never
  stored and never sent.
- Host access — `localhost` / `127.0.0.1` is covered by a static content script. Any other
  origin is covered by `optional_host_permissions` (`*://*/*`), which is **not granted by
  default** and is requested only when you press "Inspect this page" on a site for the first
  time, or turn on "Allow on all sites".

The extension does not fetch or execute any remote code, and reads the page only to render
the on-screen overlay — page content is never stored, and never transmitted, on any origin.
It issues no network requests of any kind, so there is no outbound path for your data to
leave your device.

## Contact

Questions or requests: open an issue at the project's repository, or email the developer.

---

# プライバシーポリシー — DomDom Inspector

_最終更新: 2026-12-13_

DomDom Inspector(以下「本拡張機能」)は、web ページの UI 実装を検査するツールです。
ページ上の要素のデザイン値(色・余白・角丸・タイポグラフィ)を計測し、利用者のデザイン
トークンと照合します。Reactのページでは、その要素を描画しているコンポーネント名を併記します。
本ポリシーは、本拡張機能がデータをどう扱うか(扱わないか)を説明します。

**単一目的**: 本拡張は「web ページ UI のデザイン値を計測し、そのページが依って立つ
デザインシステムと照合する」ためだけに存在します。全機能がこの 1 目的に奉仕し、
いかなる目的のためのデータ収集も行いません。

## 要約

- **テレメトリ・分析・トラッキングは一切なし。** 利用状況データを収集しません。
- ネットワーク要求を発行しません。バックエンドを持たず、出荷するコードに`fetch` /
  `XMLHttpRequest` / `WebSocket` / `sendBeacon`の呼び出しがありません。検査した内容が
  端末の外へ出ることはありません。
- 何も保存しません。設定項目が無く、`storage`権限も持ちません。ページから読んだ値は、
  表示している間メモリ上に置くだけです。
- **localhost は自動、その他のサイトはオプトインです。** `localhost` / `127.0.0.1` では自動で
  有効化されます。その他のサイトは、そのタブで「このページを検査」かショートカットを押した時(または「すべてのサイトで使う」をオンにした時)のみ検査対象になり、その場合も
  ページを読むだけです。ページ内容を保存することはありません。

## 本拡張機能が保存するデータ

ありません。記憶する設定が無く、ディスクには何も書きません。

0.5.0より前のバージョンは、設定をブラウザの拡張機能用ストレージ(`chrome.storage.local`)に保存していました。保存していたのは、エディタの選択、パスの対応表、localhostのページから検出したプロジェクトのフォルダのパスです。0.5.0に更新した後も、このデータは拡張機能を削除するまでブラウザのプロファイルに残ります。`storage`権限を持たない拡張機能はこれを消せないためです。0.5.0以降はこのデータを読まず、送信もしません。拡張機能を削除すると消えます。

デザイン値の表示のためにページの DOM と computed style をメモリ上で読み取ります。ページが
React を使用している場合は、コンポーネント名の補足表示のために React のメモリ上のコンポーネント
ツリーも読み取ります(有効時は MUI テーマオブジェクトからのトークン名導出にも使用)。これらは
画面オーバーレイの描画にのみ使用し、**保存しません。送信もしません。**

## 収集しないもの

- ページの内容・DOM・テキスト・入力値・スクリーンショットの保存/送信は一切行いません。
- 個人情報・閲覧履歴を扱いません。
- **訪問先サイトのログイン情報や Cookie は読みません。** 検査対象ページのログインフォーム・
  パスワード・Cookie・セッショントークンを読み取ることはなく、**認証情報を一切保存しません。**
- 分析やクラッシュレポートを行いません。

## 権限

- `activeTab` — ポップアップを開いた時に現タブの origin を取得するため。
- `scripting` — あなたが有効化したオリジンにインスペクタを注入するため。
- `contextMenus` — 右クリックメニューに「この要素を検査」を追加するため。ページ内容への
  追加アクセス権は生じません。
- `sidePanel` — 計測結果を対象ページと並べて表示するため。ページ内容への追加アクセス権は
  生じません。計測結果はメモリ上にのみ保持し、保存も送信もしません。
- ホストアクセス — `localhost` / `127.0.0.1` は静的コンテンツスクリプトで対応。その他の
  オリジンは `optional_host_permissions`(`*://*/*`)で対応しますが、これは **既定では未付与** で、
  「すべてのサイトで使う」をオンにした時のみ要求します。個々のサイトは、ボタンやショートカットを押した時にChromeがそのタブにだけ与える一時的な権限(`activeTab`)で検査します。

リモートコードの取得・実行は行いません。ページの読み取りは画面オーバーレイの描画のためだけに行い、
ページ内容はどのオリジンでも保存・送信しません。ネットワーク要求を発行しないので、
データが端末の外へ出る経路がありません。

## お問い合わせ

質問・要望はリポジトリの Issue、または開発者へのメールでお願いします。
