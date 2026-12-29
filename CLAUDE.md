# CLAUDE.md — DomDom Inspector 開発ガイド

全セッションの冒頭に読み込まれる。**新しい機能・保守を始める前に必ずここを読むこと。**

## プロダクト概要

React/MUI コンポーネントのインスペクタ Chrome 拡張 (WXT + TypeScript, MV3)。
- **コア(React汎用)**: ホバー識別と、描画元のコンポーネント一覧の表示。
  スタイル手法(Tailwind/CSS/styled)に依存しない。React Fiberを読む。
- **MUI 固有**: 分類の「青=MUI」判別 + 将来のデザイントークン計測。
- **デザイナー向け production 対応**: デプロイ済み App でも computed-style デザイン検査
  (色/余白/角丸)+ 野良値検出が動く(M1/M2/M3)。
- ターゲットはエンジニアだけでなく**デザイナー/ステークホルダー**。localhost 前提にしない。

現状(バージョン番号は`package.json`が正。ここに書くと古くなる):
配線は「ホバーした要素を計測し、利用者のトークンと照合する」の1本。
inspect(designバッジ + tokenDict照合 + 野良値 + CSS変数名の優先表示(`cssVars.ts` Tier1)
+ Alt+Clickの描画元リスト(表示のみ。行を押してもエディタは開かない)
+ shadow DOM貫通(open rootは最内要素まで / closedはホストで止まる))/
MUIテーマ自動取得(`muiTheme.ts`がFiberから発見 → `tokenDict.parseMuiTheme`が変換)。
Reactの開発ビルドではバッジにファイル名と行番号を出す(表示のみ)。入口はショートカットAlt+Shift+I、popupの「このページを検査」、
右クリックメニューの「この要素を検査」の3つ。
**照合辞書の供給元はMUIテーマと`:root`のCSS変数(`cssVarTokens.ts`)の2つだけ** — トークン JSON 貼り付けは v1 の配線から外し
([#13](https://github.com/BoxPistols/domdom-inspector/issues/13))、
**MAIN world の `tokens` 受信も閉じた** (ページが辞書を注入して「一致」を偽装できた /
[#16](https://github.com/BoxPistols/domdom-inspector/issues/16))。e2e と撮影も実供給元
(テーマとCSS変数の自動検出)を使う = **テスト専用の裏口を持たない**。
**モードの ON/OFF は全フレームで 1 つ**: 変化したフレームが bridge → background に通知し、
background が全フレームへ冪等な `inspect-on`/`inspect-off` を配る。トグルはトップフレーム
(`frameId: 0`) だけに送り、ピルとトーストもトップだけが出す
([#14](https://github.com/BoxPistols/domdom-inspector/issues/14))。

拡張はネットワーク要求を1つも発行せず、何も保存しない。権限は`activeTab` / `scripting` /
`contextMenus`と`optional_host_permissions: *://*/*`で、`storage`は持たない。
出荷JSに`fetch(` / `XMLHttpRequest` / `WebSocket` / `sendBeacon`が無いことは
`pnpm check:submission`が走査する。この事実に`SECURITY.md` / `PRIVACY.md` /
`STORE_LISTING.md` / `PUBLISHING.md`の申告とREADME(ja/en)が依存しているので、送信や保存を
足すときは5箇所を同時に直す。`src/docsConsistency.test.ts`が、削除済みの機能がこれらの
文書に残っていないかを毎回走査する。

popupの部品は、対象ページの表示(ホスト名と状態)、主ボタン「このページを検査」(未許可の
サイトでも`activeTab`でそのタブだけ検査を始める)、スイッチ「すべてのサイトで使う」、「使い方」(操作の一覧と凡例。長い説明はREADME)、表示言語の
切り替え(確かめるための一時的なもの。選択はタブのbridgeが覚え、保存しない)。設定項目は無い。

v0.5.0で実装を削除したもの(コードはgitの履歴にある):
- エディタ連携(クリックと右クリックメニューからソースを開く機能、popupの「高度な設定」、
  source mapの取得)。AIエージェントで開発する現場では用途が薄く、この機能だけのために
  設定UI・ネットワーク要求・文言・ページから任意のパスを開かせる攻撃面を抱えていた。
- コンポーネントツリー、レンダープロファイリング、Page Vitals、Markdownレポート。
  productionではReactがコンポーネント名をminifyするので読めず、devならReact DevToolsがあり、
  レンダー可視化はreact-scanの拡張がある。
- BYOK AIデザイン監査。

v0.6.0で削除したもの: トークンカバレッジ(ページ全体の一致率を出すサイドパネル)と、
サイドパネルの権限。照合の辞書がMUIのテーマに限られ、どのページのDOMでも読めるという軸と
合わなかった。CSS変数を辞書にする形での再検討は
[#32](https://github.com/BoxPistols/domdom-inspector/issues/32)。

再導入の検討はissue [#4](https://github.com/BoxPistols/domdom-inspector/issues/4) /
[#5](https://github.com/BoxPistols/domdom-inspector/issues/5) /
[#11](https://github.com/BoxPistols/domdom-inspector/issues/11)に残してある。
モードを足すときは本ファイル地雷3の4点配線に従う。
詳細 `docs/ROADMAP.md` / 判断の根拠 `docs/assessment-20260802-store-readiness.md` / 監査の記録は `docs/audit-20260807-deep.md` / 提出可否は `docs/store-submission-readiness.md` (数字は `pnpm check:submission` が実測)。日付つきの記録はv0.5.0より前の状態を書いている。

## アーキテクチャ(2 world 構成 — 最重要)

```
background.ts (SW) ── commands / 右クリックメニュー / 全フレームのON/OFF同期
  │ tabs.sendMessage
bridge.content.ts (ISOLATED) ── browser.* 可。i18nを解決
  │ window.postMessage (同一 window 内のみ)
inspector.content.ts (MAIN, document_start) ── ページ JS と同環境。browser.* 不可
  └ hook.ts / fiber.ts / inspector.ts / overlay.ts
popup/ ── 検査の開始・全サイト許可 (browser.* 可)
```
**鉄則: MAIN worldは`browser.*`を使えない。** i18nはbridgeが解決し、postMessageで
共有`strings`オブジェクトをin-place更新する。

## 地雷(踏むと時間を溶かす)

1. **i18n は 3 箇所同期**: 文字列追加/変更は `src/types.ts` の `DEFAULT_STRINGS` +
   `public/_locales/{en,ja}/messages.json` を**同時に**。欠けると bridge が壊れる。`src/i18n.test.ts` が機械検知。
2. **locale/manifest を変えたら `pnpm wxt prepare`**(i18n 型と manifest 型を再生成)。
3. **新モード = 4点配線 + Esc**: wxt.config commands / background COMMANDS / bridge onMessage /
   inspector.content handler(+ new + Esc 中央ハンドラ)。規約 `enable/disable/toggle/onEscape/applySettings`、DI `(hookState, overlay, strings)`。
4. **Fiber内部はReactバージョン依存**。`type Fiber = any`はfiber/muiTheme内のみ許容(ESLintの許可リストは`eslint.config.js`)。
   **production は `_debug*` 剥離** → `devMode=false` でセーフモード縮退。
5. **dev/productionの二面性**: dev=全機能 / production=自作名とソース位置の表示は不可、
   computed-styleデザイン検査(M2)+野良値(M3)のみ。両方壊さない。
6. **任意オリジン**: popupの「このページを検査」とショートカットは`activeTab`でexecuteScript(即時、
   そのタブだけ)。許可ダイアログは出さない(出すとpopupが閉じて以降の処理が止まり、許可だけ
   残って何も始まらなかった)。永続の登録は「すべてのサイトで使う」のときだけで、backgroundが
   permissions.onAddedでも作り直す。executeScriptのfilesは先頭スラッシュ必須。

## 規約

- **`any`/`@ts-ignore` 禁止**(例外: Fiber 内部のみ)。**`console.log` 非 commit**。
- **ユーザー可視文字列は必ず i18n**。テスト可能なロジックは純関数化(getter/mock で注入可能に)。
- コメント日本語、仕様 FR-xx/NFR-xx。命名 PascalCase/use-/UPPER_SNAKE_CASE。

## テスト戦略(①機械 / ③目視 の分離)

- **①機械(自動)**: 純ロジックはvitest+happy-dom。mockの手本はfiber/muiTheme.test.ts。
  DOM 依存は `// @vitest-environment happy-dom`。数値は既知正解値で校正。
- **③目視(人間)**: 見た目/60fps/操作感/双方向連動/実権限フロー。勝手に PASS にしない。
- **②実測 probe (人間の目の代わり)**: GUI をまたぐ機能は「目で見て確認」を繰り返すと必ず抜ける。
  実測できる区間まで機械に寄せる。前例: `pnpm check:submission`(出荷JSとmanifestを走査)、
  `pnpm shots`(撮る前にバッジの文言を実測し、合わなければ失敗して止まる)。
  判定材料は測ってから採用する(フォーカス移動での成否判定は、同じ操作で結果がばらつき
  使えなかった)。
- **実機確認を頼む前に patch を上げる** (`CHANGELOG.md` に追記)。版数が変わらないと、拡張カードを
  見ても ⟳ が効いたのか古いビルドを見ているのか区別できない。**Chrome が読むのは同期フォルダ側**
  (`scripts/sync-extension.mjs` の展開先) で、`pnpm build` が自動で展開する
  (内容が同じときは書かない / 展開先が無い環境では警告のみで build は成功する)。
  以前は build と同期が別コマンドで、3 日前のビルドを見せて「機能が出ない」と報告された実績がある。
  権限を追加した回は特に、同期していないと ⟳ を押しても manifest が古いままで絶対に動かない。
- **コミット前ゲート**: `pnpm lint && pnpm test && pnpm typecheck && pnpm build` 全 green(locale を触ったら先に `pnpm wxt prepare`)。ESLint は any 禁止(Fiber allowlist)/ @ts-ignore 禁止 / console.log 禁止 / design 経路の Fiber import 禁止(境界契約)を機械強制。e2e は `pnpm e2e`(別ゲート)。

## ワークフロー(fable-emu)

非自明な変更は `/plan`(scout→planner→計画ファイル→承認→EXECUTE→`/verify` 独立検証)。
1手が重い設計は `/bestof`。機械証拠(test/typecheck/build)を根拠にコミット。
メモリはネイティブ project memory 一本(repo に memory/ を作らない)。

## セキュリティ / リリース

- セキュリティ: `SECURITY.md`(要点: ページを読むが、送らず、保存しない。ネットワーク要求を
  発行しないことは、出荷JSをgrepして確かめられる(`pnpm check:submission`が毎回実測)。
  リモートコードなし。AIを再導入するならAPIキーは専用のストレージキーに置き、MAIN worldへ
  流れる値に混ぜない)。
- 配布: `PUBLISHING.md`(A=ローカル zip / B=Chrome Web Store の2通り)。`pnpm zip` → 更新は version を上げる。

## 保留バックログ(次回以降 1つずつ)

- ~~フレームワーク非依存デザイン検査~~ ✅ 完了(inspectElement が Fiber 無し要素で isReact:false の design-only 情報を返す)
- ~~全サイト一度だけ許可モード~~ ✅ 完了(popup の toggle。permissions.request/remove + registerContentScripts *://*/* + executeScript 即時。bridge/inspector に二重注入ガード)
- ~~アプリ内セキュリティ開示~~ ✅ 完了(全サイト許可ボタン直下に `hintAllSites`「ページを読むだけ。外部送信・ページ内容保存・リモートコード実行なし」を配置。commit 6f095ea)
- ~~iframe 内対応 (FR-13)~~ ✅ 完了(allFrames + matchOriginAsFallback を静的登録・動的登録・executeScript 全箇所に適用。blob: iframe での動作確認済み。sandbox opaque origin は対象外)
- Phase 3 デザインリント(MUI テーマ取得)/ Phase 4 レポート / Phase 5 BYOK AI
