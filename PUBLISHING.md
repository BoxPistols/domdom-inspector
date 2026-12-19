# 配布マニュアル — DomDom Inspector

配布は 2 通り。用途で選ぶ。

| | A: ローカル zip 配布 | B: Chrome Web Store |
|---|---|---|
| 対象 | 社内・チーム・限定メンバー | 一般/広く共有 |
| 審査 | なし(即配布) | あり(数時間〜数日) |
| 準備 | `pnpm zip` のみ | 下記ブロッカーあり |
| 更新 | zip 再配布(各自再読込) | 再アップロード + 審査 |
| 現状 | **✅ 今すぐ可能** | **提出物は完成。残りはアカウント登録と入力(「B. Chrome Web Store公開」の節)** |

セキュリティ説明が要る配布先には [`SECURITY.md`](./SECURITY.md) を添付する(監査エビデンス付き)。

---

## A. ローカル zip 配布(社内・限定メンバー)

審査不要。今すぐできる。

```sh
pnpm install
pnpm test && pnpm typecheck   # 全 green を確認
pnpm zip                      # → .output/domdom-inspector-<version>-chrome.zip
```

**メンバーへの案内(そのまま送れる):**
1. 配布された zip を任意の場所に**解凍**する
2. Chrome で `chrome://extensions` を開く
3. 右上「**デベロッパー モード**」を ON
4. 「**パッケージ化されていない拡張機能を読み込む**」→ 解凍したフォルダを選択
5. 任意のサイトでショートカット(WindowsとLinuxは`Alt+I`、Macは`Option+Shift+I`。localhostは自動。その他はポップアップの
   「このページを検査」→ Chromeの確認で許可 → 使用可能)

> 注: Chrome は zip を直接読み込めない(要解凍)。`.crx` 署名配布は鍵管理が要るため、
> 社内なら「解凍 + パッケージ化されていない拡張機能を読み込む」が最も簡単。
> 更新時は新しい zip を配り、各自カードの 🔄 で再読み込み(または再読み込み)。

**IT/セキュリティ審査を求められたら**: `SECURITY.md` を提示。「送信・保存・外部コード実行
なし」を grep で再現証明できる。

---

## B. Chrome Web Store 公開(Public / 全世界)

**一般公開 (Public) + 全地域** 想定 (2026-08-06 にオーナーが決定。旧: Unlisted)。
所要: 初回 60〜90 分 + 審査待ち。

> 公開範囲がPublicでもUnlistedでも、ポリシーの要求と審査の手順は同じである(公式の文書
> https://developer.chrome.com/docs/webstore/cws-dashboard-distribution の「All visibility settings have the same policy requirements and will go through the same review process.」)。
> 掲載文の品質 (誇張・スパム的表現の禁止)・スクリーンショットの実物一致・単一目的の明確さを
> 見られるのは、どちらでも変わらない。次の3点は先に満たしてある:
> - **掲載文と実装の一致**: v1 に無い機能を掲載文・審査官メモ・ポリシーのどこにも書かない
>   (2026-08-06 に 4 文書を同時に狭めた)
> - **単一目的の明確さ**: 「デザイン値の計測とデザインシステムとの照合」1 つに絞ってある
> - **データ申告**: 全カテゴリ「収集しない」(第三者への送信ゼロ)。Public では申告の齟齬が
>   停止理由になりやすい
掲載文 [`STORE_LISTING.md`](./STORE_LISTING.md) / プライバシー本文 [`PRIVACY.md`](./PRIVACY.md)。

> **提出可否の実測サマリは [`docs/store-submission-readiness.md`](./docs/store-submission-readiness.md)。**
> 何が機械で確認済みで、あと何を人手でやれば送信できるかを 1 枚にしてある。

**送信の前に必要なこと:**
1. プライバシーポリシーの公開URL — 済み。GitHub Pagesで
   https://boxpistols.github.io/domdom-inspector/PRIVACY に公開している(「2. プライバシーポリシーを公開URLでホストする」の節)
2. デベロッパー登録($5、事業者かどうかの申告、2段階認証)と送信(手動操作。「3. デベロッパー登録」の節)
3. **審査リスク: `*://*/*` 権限**の正当化 → 申請の権限説明に `SECURITY.md` の要旨を貼る
4. **審査担当者向けメモ(テスト手順)を必ず書く** — 審査官が任意の公開サイトで
   ショートカットを押しても、既定では何も起きない(localhost以外は、popupの
   「このページを検査」からChromeの許可確認に応じる必要がある)。手順を書かないと「動かない」と判定される。
   §5-0 の文例をそのまま使う
5. 実機 QA(`docs/manual-verification-20260806.md` の③目視)

> スクリーンショットは `pnpm shots` で生成済み (`docs/store-assets/{en,ja}/`、1280×800 × 4 枚)。
> UI を変えたら回し直す (§7)。

> 拡張はデータを収集しない。v0.5.0でエディタ連携とBYOK AI監査の実装を削除したので、
> ネットワーク要求を1つも発行せず、何も保存しない(出荷するJSに送信APIが無いことは
> `pnpm check:submission`が走査して確かめる)。データ申告は「4-2. プライバシー」の節のとおり全カテゴリ
> 「収集しない」で出す (`STORE_LISTING.md` / `PRIVACY.md` / `SECURITY.md` と四者同一)。
> AI監査を再導入するときは申告を直すこと: https://github.com/BoxPistols/domdom-inspector/issues/11

---

## 0. 事前チェックリスト

公開作業に入る前に、ローカルで全て green を確認する。

```sh
pnpm install
pnpm lint        # ESLint (any / @ts-ignore / console.log / 境界契約)
pnpm test        # vitest (件数は書かない — 実行して測る)
pnpm typecheck   # tsc --noEmit
pnpm build       # .output/chrome-mv3
```

- [ ] lint / test / typecheck / build が通る
- [ ] `public/icon/{16,32,48,96,128}.png` が存在する
- [ ] `public/_locales/{en,ja}/messages.json` が存在する
- [ ] 本番manifestのpermissionsが`activeTab`/`scripting`/`contextMenus` + `optional_host_permissions: *://*/*`(`.output/chrome-mv3/manifest.json`で確認。正当化はSECURITY.md)
- [ ] `minimum_chrome_version` が manifest に入っている(依存 API の下限。現在 119)
- [ ] `package.json` の `version` が公開したい版になっている(`CHANGELOG.md` の最新と一致)
- [ ] **未 push のコミットが無い** — `PRIVACY.md` を GitHub Pages で公開する場合、
      push されていない内容は配信されない(古いポリシーが公開される事故になる)

> バージョンは `package.json` の `version` が manifest に反映される。**更新のたびに必ず上げる**
> (CWS は同一バージョンの再アップロードを拒否する)。

---

## 1. 配布用 zip の作成

```sh
pnpm zip
```

生成物: **`.output/domdom-inspector-<version>-chrome.zip`**(例: `.output/domdom-inspector-0.1.0-chrome.zip`)。
これが CWS にアップロードするファイル。

> `pnpm zip` は内部で `pnpm build` 相当を実行してから固める。`.output/chrome-mv3/` を手動 zip
> しても良いが、`.output` などの余計なファイルを含めないため `pnpm zip` を使う。

---

## 2. プライバシーポリシーを公開 URL でホストする 【必須】

CWS はプライバシー慣行の申告にあたり、公開された URL を要求する。**本リポジトリは既に public
のため、`PRIVACY.md` を公開 URL にするのは GitHub Pages を有効化するだけで済む。**

**A. GitHub Pages(推奨 — 本文が repo と同期し、更新漏れが起きない)**
1. GitHub の repo → Settings → Pages → Source を `Deploy from a branch`、
   Branch を `main` / `/ (root)` にして有効化
2. 数十秒後、`PRIVACY.md` が `https://<user>.github.io/<repo>/PRIVACY` で公開される
   (Pages は `.md` を HTML に変換する)
3. その URL を控える(§4-2 のプライバシーポリシー URL 欄に入力)

**B. GitHub Gist(Pages を有効化したくない場合)**
1. https://gist.github.com/ を開く
2. ファイル名 `domdom-inspector-privacy.md`、本文に `PRIVACY.md` を貼り付け
3. 「Create public gist」→ 表示された URL を控える
   (※ repo 側の `PRIVACY.md` を更新したら Gist も手で更新すること)

> 参照用に GitHub の blob URL
> (`https://github.com/<user>/<repo>/blob/main/PRIVACY.md`)をそのまま使うことも可能だが、
> 審査では「プライバシーポリシー専用のページ」であることが明快な Pages URL が無難。

> Public では**プライバシーポリシー URL が必須**。審査で必ず参照される。

---

## 3. デベロッパー登録($5・初回のみ)

1. https://chrome.google.com/webstore/devconsole/ にアクセス(Google アカウントでログイン)
2. 初回は **一回限りの登録料 $5** を支払う(Google Paymentsで決済する)
3. 開発者情報(公開連絡先メール等)を登録し、メールアドレスの確認を済ませる
4. 事業者(trader)か非事業者かを申告する。無料で配布し、商売として扱わないなら非事業者。
   事業者を選ぶと、氏名・住所・電話番号がEUの利用者に表示される
   (https://developer.chrome.com/docs/webstore/program-policies/trader-verification-faq)
5. Googleアカウントの2段階認証を有効にしておく(公開に必要)

決めたこと(2026-12-15):

- 公開には、普段のものと分けた公開専用のGoogleアカウントを使う。
- デベロッパー名はBoxPistolsにする。プライバシーポリシーのURL(https://boxpistols.github.io/domdom-inspector/PRIVACY)とリポジトリにすでに出ている名前で、新しく個人の情報を出さずに済む。
- 2026-08-02〜08-17のコミット91件の作者欄に残る個人のメールアドレスは、履歴を書き換えずに残す。書き換えにはforce pushが要り、`refs/pull/*`に古いコミットが残るので完全には消えず、手間と失敗の危険に見合わない。今のコミットはGitHubのnoreplyのアドレスで記録している。

---

## 4. 新規アイテムの作成とアップロード

1. デベロッパーダッシュボードで **「新しいアイテム」** をクリック
2. §1 の zip(`.output/domdom-inspector-<version>-chrome.zip`)をアップロード
3. アップロード後、各タブを埋める(次項)

### 4-1. ストアの掲載情報 (Store listing)

`STORE_LISTING.md` から転記する。

- **名前**: DomDom Inspector(manifest から自動でも可)
- **概要 (Summary)**: `STORE_LISTING.md` の Summary(132 文字以内)
- **説明 (Description)**: `STORE_LISTING.md` の Detailed description
- **カテゴリ**: Developer Tools
- **言語**: 既定 English(日本語対応は `_locales` により自動。掲載文の各言語版は任意で追加可)
- **アイコン**: 128×128 は zip 内 `icon/128.png` が使われる(別途アップロード不要な場合あり)
- **スクリーンショット**: **1280×800** を 4 枚。**`pnpm shots` で生成済み** →
  `docs/store-assets/en/` (英語掲載用) / `docs/store-assets/ja/` (日本語掲載用)。詳細は §7

### 4-2. プライバシー (Privacy practices)

> **原則: この 3 ファイルは同じことを言っていなければならない** —
> 本書 §4-2(入力手順)/ `STORE_LISTING.md`(確定文言)/ `PRIVACY.md`(公開ポリシー本文)。
> 審査官はフォームの申告とポリシー本文を突き合わせる。片方だけ直さないこと。

- **単一目的の説明 (Single purpose)**: `STORE_LISTING.md` の **Single purpose** を
  そのまま貼る(英文が正)。要旨:
  「web ページ UI のデザイン値を計測し、そのページが依って立つデザインシステムと照合する —
  ユーザーが指した要素の色/余白/角丸/タイポグラフィを読み取り、ページから見つかった
  デザイントークンと突合する。」
  - **v1 の搭載機能はすべてこの 1 目的に奉仕する**ことを示す: MUI テーマ自動取得は
    ページ自身から照合辞書を作るため / 右クリックメニューはポインタの下の要素で同じ計測を始めるため。
  - コンポーネントツリー、レンダープロファイリング、エディタ連携はv0.5.0で実装を削除したので
    申告に含めない。再導入するなら、この単一目的も同時に広げ直すこと
    (2026-08-01施行の新ポリシー: 収集データは開示済み単一目的に厳密に必要な範囲のみ)
- **権限の正当化 (Permission justification)** — SECURITY.md の権限表を転記:
  - `activeTab`: 「このページを検査」かショートカットを押したタブだけを検査する
  - `scripting`: そのタブ(と「すべてのサイトで使う」をオンにした時)へのインスペクタ注入
  - `contextMenus`: 右クリックに「この要素を検査」を追加
    (ページへのアクセス権限は増えない。メニューは実際に動作する範囲にのみ表示)
  - `optional_host_permissions` (`*://*/*`): すべてのページにインスペクタを入れておき、右クリックの「この要素を検査」をボタンなしで使うため。既定未付与で、
    「すべてのサイトで使う」をオンにした時のみ要求。個々のサイトは`activeTab`で検査する
    (localhostは静的コンテンツスクリプトで対応)
- **リモートコード**: 「使用しない」を選択(動的コード取得なし。拡張はネットワーク要求を
  発行しないので、コードを取得して実行する経路が無い)
- **データ利用 (Data usage)** — 全カテゴリを「収集しない」で申告する。
  拡張はネットワーク要求を1つも発行せず、何も保存しない。ページのDOMとcomputed styleは
  メモリ内で読むだけなので、開発者側に届くデータは無い(`SECURITY.md`のgrep手順で、
  出荷するJSに送信APIが無いことを確かめられる)。
  - ☐ website content / PII / authentication information / 健康 / 金融・決済 /
    個人的通信 / 位置情報 / ウェブ履歴 / ユーザー行動 — **すべて未チェック**
  - 「第三者への販売なし」「無関係な用途に使わない」「信用調査に使わない」すべてにチェック
  - AI監査を再導入するバージョンでは、この申告をWebsite content = YES /
    Authentication information = YESに直すこと (直さないと虚偽申告になる)
  - **プライバシーポリシー URL**: §2 で用意した URL を入力(本文 = `PRIVACY.md`。
    上記 2 カテゴリの申告と本文が一致していることを送信前に目視確認する)

### 4-3. 公開設定 (Distribution)

- 公開範囲: 最後はPublic(一般公開)にする(2026-08-06の決定)。最初の提出の公開範囲は、提出のときに利用者が選ぶ。
  - 勧めは、最初にUnlisted(URLを知る人だけが入れられる)で出し、利用者がストアから入れて動くのを確かめてからPublicに変えること。理由は、zipから入れたときとストアから入れたときの違い(権限の表示、更新の届き方)を、検索に載る前に1回見られるため。
  - 公開範囲をUnlistedからPublicに変えると、もう一度審査に出すことになる。公式の文書では、掲載・配布・プライバシーの情報を変えたらダッシュボードで更新して審査に出す(https://developer.chrome.com/docs/webstore/update)。審査を省ける変更の条件に「公開範囲などのほかの変更が無いこと」がある(https://developer.chrome.com/docs/webstore/skip-review)。UnlistedからPublicへの変更そのものを名指しした記述は、確かめた範囲の文書には無い。
  - この2回目の審査に何日かかるかは、確かめていない。
- **配布地域**: **全地域 (すべての国)** — 「世界公開」の要求
- 対象地域: 全地域(任意)

---

## 5. 送信して審査へ

### 5-0. 審査担当者向けメモ(「Notes for reviewers」欄)【必須】

本拡張は **localhost 以外では既定で何も起きない**(host 権限がユーザー明示許可制のため)。
手順を書かないと審査官の手元で「動かない」と判定される。次の文面をそのまま貼る:

```
How to test:
1. Install and open any public website.
2. Click the extension icon, then press "Inspect this page" (or press Alt+I; Option+Shift+I on Mac).
   No permission prompt appears: the extension uses activeTab for that one tab.
3. Inspecting starts right away — just hover any element and a
   badge shows its measured design values. (Press Esc to exit; press "Inspect
   this page" or the shortcut to start again.)
4. On localhost, or after turning on "Allow on all sites" in the popup, right-click
   any element and choose "Inspect this element" — same result without the keyboard.
5. On a page built with MUI, the badge additionally shows design-token names
   (palette / spacing / radius / typography) read from the app's own theme —
   no configuration needed.
6. The extension makes no network requests and stores nothing; there are no
   settings to configure.
Note: localhost / 127.0.0.1 works without step 2 (static content script).
```

### 5-1. 送信

1. すべての必須項目が緑になったら **「審査のために送信」**
   - 送信の画面に、審査に通ったらすぐ公開するかのチェックボックスがある。勧めは、チェックを外して自動では公開しないこと。理由は、審査の期間が3日以内から数週間までばらつくので、公開する時刻を利用者が選べるようにするため。最後に選ぶのは利用者。
   - チェックを外すと、審査に通ったあと「公開できる状態」で止まる。審査が終わってから30日以内に公開しないと下書きに戻り、もう一度審査に出すことになる(https://developer.chrome.com/docs/webstore/update の「Deferred publishing option」)。送信したあとでも、アイテムのメニューの「Defer publish」で同じ扱いにできる(https://developer.chrome.com/docs/webstore/publish)。
2. 審査は通常 数時間〜数日。人手の審査では、掲載文・スクリーンショット・権限の正当化まで見られる。`*://*/*` を持つため
   「権限の正当化」が最も指摘されやすい箇所 — `SECURITY.md` の要旨を必ず貼る
3. 承認後はストアの検索に載り、誰でもインストール・自動更新される。
   **段階的ロールアウト (パーセンテージ公開)** を使うと影響範囲を絞れる (§6 参照)

> 却下された場合はダッシュボードに理由が表示される。多くは「権限の正当化不足」「プライバシー
> URL 不備」「説明と機能の不一致」。該当箇所を直して再送信する。

---

## 6. 更新のリリース手順(2 回目以降)

1. `package.json` の `version` を上げる(例 `0.1.0` → `0.1.1`)
2. `pnpm zip` で新しい zip を生成
3. ダッシュボードの当該アイテム → 新しいパッケージをアップロード → 送信
4. データ送信を伴う機能を追加するバージョン(BYOK AI監査の再導入等)は、「4-2. プライバシー」の節のデータ申告と
   `PRIVACY.md` / `STORE_LISTING.md` / `SECURITY.md` を先に更新し、独立したリリースとして
   審査に出す(送信経路の新設・送信内容の拡大は申告のやり直しが必要)
5. 利用者から見える機能・操作・ショートカットを増減したバージョンは、`docs/wiki-draft/` の
   各ページも同じリリースで直し、`./docs/wiki-draft/PUSH_WIKI.sh` で公開する。
   `src/docsConsistency.test.ts` は wiki の下書きも走査するが、検出できるのは削除済み機能の
   名前だけで、新しい機能の書き漏れや操作の説明の古さは見つけられない(削除済みの機能を
   wiki が説明し続けた状態に、2026-10と2026-12の2回気づくのが遅れた)

> 段階的ロールアウト(パーセンテージ公開)を使うと、更新の影響範囲を絞れる。

---

## 7. スクリーンショット(自動生成)

**`pnpm shots` で 1280×800 の提出用画像を生成する。** 出力先 `docs/store-assets/{en,ja}/`。

```sh
pnpm build    # 先に成果物を作る (同期も自動で走る)
pnpm shots    # 実 Chromium にビルド済み拡張をロードして撮影
```

| ファイル | 内容 |
|---|---|
| `01-badge-design-values.png` | ホバーで計測値 + **宣言された CSS 変数名** + 野良値警告 (テーマを持たないページ) |
| `02-token-matching.png` | トークン名の注釈 (緑) と外れ値の最近傍サジェスト (黄) |
| `03-token-hit.png` | 色 / spacing / radius / font がすべてトークンに一致した要素 |
| `04-any-styling.png` | ユーティリティクラス / 素の CSS のページでも計測できる |

**辞書は注入していない。** 02 / 03 は撮影用ページに置いた ThemeProvider の断面から
**拡張が本番と同じ経路で自力にテーマを発見**している (以前は到達不能な postMessage 経路で
注入していた = 実物と一致しなかった。issue #15)。スクリプトは撮る前にバッジ文言を実測し、
一致トークン名が出ていなければ**失敗して止まる**ので、壊れた状態の画像が出ることはない。

**なぜ自動化したか**: Public 公開ではスクリーンショットが実物と一致していなければならない
(合成・モックは不可)。手撮りだと UI を変えるたびに古い画像が残り、掲載文と実装の不一致として
審査で拾われる。ビルド済み拡張を実 Chromium にロードして撮れば、要件を満たしたまま何度でも
作り直せる。**UI を変えたら `pnpm shots` を回し直す。**

掲載言語ごとに撮っている。既定の掲載言語は `en` (manifest の `default_locale`) なので
**`en/` を主に使い**、日本語の掲載文を出すときだけ `ja/` を追加する。

> **locale の強制について**: 拡張の i18n はブラウザの UI 言語に従うが、macOS の Chromium は
> `--lang` も `LANG`/`LC_ALL`/`LANGUAGE` も無視してシステムロケールを使う (実測)。開発機が
> 日本語だと英語の画像が撮れないため、スクリプトは `_locales/<locale>/messages.json` の
> **実在する文字列**を実 UI 経路 (bridge の `i18n` postMessage / `chrome.i18n` の解決先) に
> 流し込んでいる。文言を作っていないので「実物と一致」は損なわない。

### popup の画像だけは手撮り(任意)

popup は自動生成に含めていない。Playwright の各ページは別ウィンドウ扱いになるため、popup の
`tabs.query({active:true,currentWindow:true})` が常に自分自身を返し、**CTA が disabled +
「このページは検査できません」の状態でしか撮れない**(撮影方法の副作用)。
`chrome.tabs.query` を偽装すれば撮れるが、それは「API を偽装した画面」であって実物ではない。

popup の画像が要る場合だけ手で撮る:
1. localhost のアプリを開く → ツールバーの拡張アイコンをクリック
2. `Cmd+Shift+4` で popup の範囲を撮る → 1280×800 のキャンバスに配置
   (掲載は必須ではない。上記 4 枚で機能は十分に伝わる)

---

## 付録: 提出物の対応表

| CWS の入力欄 | このリポジトリの出典 |
|--------------|---------------------|
| パッケージ (zip) | `pnpm zip` → `.output/domdom-inspector-<version>-chrome.zip` |
| 概要 / 説明 | `STORE_LISTING.md` |
| 単一目的 / 権限正当化 / データ申告 | `STORE_LISTING.md`(Privacy 節)+ 本書 §4-2 |
| プライバシーポリシー URL | §2 でホストした URL(本文は `PRIVACY.md`) |
| 審査担当者向けメモ (Notes for reviewers) | 本書 §5-0 の文面 |
| アイコン 128px | `public/icon/128.png` |
| スクリーンショット | **`pnpm shots` で生成済み** (`docs/store-assets/{en,ja}/` × 4 枚) |
