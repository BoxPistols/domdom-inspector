# Chrome Web Store 提出可否 — 2026-08-06 実測

配信形態: **Public(一般公開)+ 全地域**。**対象版はここに書かない** — `pnpm check:submission` が
`package.json` と manifest と zip の一致を実測する (数字を書くと必ず古くなる)。

このファイルは「何が終わっていて、あと何をすれば送信できるか」を示す。
⬜ は人間の操作が必要。手順の詳細は [`PUBLISHING.md`](../PUBLISHING.md)。

## 数字は毎回測る — `pnpm check:submission`

```sh
pnpm build && pnpm shots && pnpm zip   # 成果物を作る
pnpm check:submission                   # 提出前チェックを実測して PASS/FAIL (件数は出力が示す)
```

**この文書に数字を書かない。** 実際に「対象版」と「未 push 件数」を書いた直後、自分の
コミットで両方古くなった (2 回)。
**古い判定書は旧 zip をアップロードする事故を生む**ので、判定は必ずスクリプトで測る。

スクリプトが測るもの: 版数の一致 (package.json ↔ manifest) / 提出 zip が今の版で存在 /
permissions と optional_host_permissions / minimum_chrome_version / default_locale /
commands / アイコン 5 サイズ / _locales / description と Summary の文字数 (上限 132) /
**送信 API が許可した 1 経路のみ**かつその経路が実在すること / その経路がローカル
開発オリジンのガードの内側にあること / 成果物に外部エンドポイントが残っていない /
**温存実装が出荷 JS に載っていない** /
**スクリーンショットが 1280×800** (PNG ヘッダから実寸を読む) / 旧画像の残骸 /
追跡先へ未pushのコミット / mainへ未反映のコミット / 提出zipの中身がビルド結果と同じこと。

---

## 1. 実装・品質ゲート (機械確認済み)

**件数は書かない** (書いた直後に自分のコミットで古くなる)。下のコマンドで毎回測る:

```sh
pnpm lint && pnpm test && pnpm typecheck && pnpm build   # コミット前ゲート
pnpm e2e                                                  # 実 Chromium に拡張をロード
```

| 項目 | 何を担保しているか |
|---|---|
| ✅ lint (ESLint) | `any` / `@ts-ignore` / `console.log` / design 経路 ↛ Fiber の境界契約 |
| ✅ unit テスト (vitest + happy-dom) | 純ロジック。既知正解値で校正 |
| ✅ typecheck (`tsc --noEmit`) | 型 |
| ✅ build | `.output/chrome-mv3` + 同期フォルダへの展開 |
| ✅ e2e (実 Chromium) | バッジ / 変数名カスケード / 右クリック / **iframe のモード同期** / popup / 偽装辞書の無効化 |
| ✅ 提出 zip | 版数一致・危険物ゼロ (source map / .env / テスト / .DS_Store) を `check:submission` が実測 |

## 2. manifest (ビルド成果物の実測)

| 項目 | 値 |
|---|---|
| ✅ version | `package.json` ↔ manifest ↔ zip の一致を実測 |
| ✅ permissions | `activeTab` / `scripting` / `contextMenus` |
| ✅ optional_host_permissions | `*://*/*` (**既定では未付与**) |
| ✅ minimum_chrome_version | `119` (依存 API の下限の最大値 = `matchOriginAsFallback`) |
| ✅ default_locale | `en` |
| ✅ commands | `toggle-inspect` のみ (配線のあるものだけ) |
| ✅ アイコン | `16/32/48/96/128.png` すべて存在 |
| ✅ _locales | `en` / `ja` |

## 3. 掲載文・申告 (機械確認済み)

| 項目 | 実測 |
|---|---|
| ✅ Summary の文字数 (上限 132) | en **125** / ja **63** |
| ✅ manifest description (上限 132) | en **110** / ja **76** |
| ✅ 掲載文内の競合名・誇張表現 | **なし** (react-scan / React DevTools / best / 最高 / No.1 等を機械検索) |
| ✅ 単一目的の四者同一 | `STORE_LISTING.md` / `PUBLISHING.md` §4-2 / `PRIVACY.md` / `SECURITY.md` |
| ✅ Data usage 申告 | **全カテゴリ「収集しない」** |
| ✅ 送信経路 | **ゼロ**。出荷JSに`fetch(` / `XMLHttpRequest` / `WebSocket` / `sendBeacon`が無いことを`check:submission`が走査する |
| ✅ 永続化するもの | なし (`storage`権限を持たない) |
| ✅ v1 に無い機能の宣言 | **全廃** (ツリー / レンダー計測 / AI / トークン貼り付け / エディタ連携 / カバレッジのパネル) |

## 4. スクリーンショット (自動生成済み)

| 項目 | 実測 |
|---|---|
| ✅ 1280×800 × 4 枚 × 2 言語 | `docs/store-assets/{en,ja}/` |
| ✅ 実物一致 | ビルド済み拡張が実 Chromium で描画したもの (`pnpm shots` で再生成) |
| ✅ 到達可能な状態だけを写す | 辞書は注入せず**拡張がページのテーマを自力で検出**する。撮影前にバッジ文言を実測し、一致トークン名が無ければ**撮影を失敗させる** (issue #15) |

UI を変えたら **`pnpm shots` を回し直す**。popup の画像だけは自動生成に含めていない
(理由と手撮り手順は `PUBLISHING.md` §7)。

## 5. セキュリティ (機械確認済み)

| 項目 | 実測 |
|---|---|
| ✅ ネットワーク送信API | 0件。v0.5.0でエディタ連携を削除し、出荷JSに`fetch(` / `XMLHttpRequest` / `WebSocket` / `sendBeacon`が無いことを`check:submission`が走査する |
| ✅ 動的コード評価 / 外部 script 注入 | 0 件 |
| ✅ 認証情報の保存 | なし |
| ✅ ページからのpostMessageの偽装 | 特権操作なし。MAIN worldはページと同じ`window`でbridgeの文言を受けるので、ページは自分のページの上に出るオーバーレイの文言を書き換えられる。拡張の権限やほかのタブには届かない。bridgeが覚える表示言語の上書きは、拡張自身(popup)からのメッセージだけを受ける |
| ✅ 検証結果の偽装 | **照合辞書の受信経路を閉じた** (issue #16)。ページが辞書を注入して「一致」を出させられない。残る限界 (ページが自分のテーマを偽る) は `SECURITY.md` に明記 |
| ✅ テスト専用の裏口 | **無い**。e2e と撮影も実供給元 (MUI テーマ自動検出) を使う |

---

## 残っている作業 — この順序で行う

### 手順1・2(済み): mainへの反映とプライバシーポリシーの公開

変更はPRでmainへ入れている。GitHub Pagesは有効化済みで、`PRIVACY.md`は
https://boxpistols.github.io/domdom-inspector/PRIVACY で公開されている (Pagesはmainの内容を
配信する)。提出の直前に、このURLを開いて最終更新日と内容が`PRIVACY.md`と同じか確かめる。

### ⬜ 手順 3: デベロッパー登録($5・初回のみ)

https://chrome.google.com/webstore/devconsole/

### ⬜ 手順 4: ③目視 QA

提出するzipを解凍し、`chrome://extensions`の「パッケージ化されていない拡張機能を読み込む」で
読み込んで、次を実機で見る。e2eが確かめていない、実際のキーと実際のpopupの操作だけに絞った。
`manual-verification-20260806.md`はv0.5.0で削除したエディタ連携を前提にしているので使わない。

- 公開サイトでpopupの「このページを検査」を押すと、許可の確認なしで検査が始まる。`Esc`で終える
- 検査していない状態でショートカット(WindowsとLinuxは`Alt+I`、Macは`Option+Shift+I`)を押すと始まり、もう一度押すと終わる(押すたびに切り替わる)
- 検査中に要素をクリックして固定し、バッジの「広げる」「狭める」で範囲が変わる
- 「すべてのサイトで使う」をオンにすると、Chromeの許可の確認が出て、右クリックの「この要素を検査」が出る
- popupの表示言語でEnglishを選ぶと、バッジとピルが英語になる
- 右下のピル、開始のトースト、バッジが重ならない

### ⬜ 手順 5: アップロードと入力

1. `.output/domdom-inspector-<version>-chrome.zip` をアップロード
   (**版数は `pnpm check:submission` の出力で確認する**)
   (`.output/`に前のバージョンのzipが残っていると`check:submission`が注意を出すので、消してから選ぶ)
2. 掲載情報 = `STORE_LISTING.md` から転記 (英文が正)
3. スクリーンショット = `docs/store-assets/en/` の 4 枚
4. プライバシー慣行 = `PUBLISHING.md` §4-2 のとおり (全カテゴリ「収集しない」)
5. 公開範囲 = **Public** / 配布地域 = **全地域**
6. 審査担当者向けメモ = `PUBLISHING.md` §5-0 の文面をそのまま貼る

### ⬜ 手順 6: 送信

---

## 判定

**実装・提出物・申告の側は提出可能な状態にある。** 残るのは、アカウント登録・目視QA・
ダッシュボードへの入力という**人間の操作だけ**。
