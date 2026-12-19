# Chrome Web Store 出展までの具体的ステップ

> *Maintainer-facing operations page, kept in Japanese. For product pages in English, see [Home](Home).*

> DomDom Inspector を Chrome Web Store に出展するための実手順。
> 手順の正本はリポジトリの [`PUBLISHING.md`](https://github.com/BoxPistols/domdom-inspector/blob/main/PUBLISHING.md) と
> [`docs/store-submission-readiness.md`](https://github.com/BoxPistols/domdom-inspector/blob/main/docs/store-submission-readiness.md)。
> このページはそれを「上から順に実行できる 1 本の流れ」にまとめたもの。**細部が食い違ったら正本が勝つ**。

> 🔒 **このページに書かないもの(クローズ扱い)**
> デベロッパーアカウントのメールアドレス・支払い情報・API キー・トークン類などの
> 個人情報 / 認証情報は、wiki にもリポジトリにも**一切書かない**。
> 手順中でそれらが必要な箇所は「自分のアカウントで」とだけ書く。

---

## 全体像

```
0. 前提ゲートを全部 green にする(機械)
1. 成果物を作る(zip / スクリーンショット)→ check:submission で実測
2. 目視 QA(機械で測れない項目だけ)
3. デベロッパー登録(初回のみ・$5)
4. ダッシュボードに入力(転記元はすべてリポジトリ内のファイル)
5. 審査に送信 → 待つ(却下されたら直して再送信)
6. 公開後: README / wiki / Release / 周知
```

順序依存はひとつだけ: **main に push してから** プライバシーポリシーの公開 URL を確認すること
(GitHub Pages は main の内容を配信するため。古い内容のまま審査に出すと申告と食い違う)。

---

## Step 0 — 前提ゲート(機械確認)

提出作業に入る前に、ローカルで全部 green を確認する:

```sh
pnpm install
pnpm lint && pnpm test && pnpm typecheck && pnpm build   # コミット前ゲート
pnpm e2e                                                 # 実 Chromium に拡張をロード
```

- CI は **PR でのみ走る**(docs だけの変更では走らない)。最後のコード PR の CI が green であること
- 未 push のコミットが無いこと(`check:submission` が実測する)
- プライバシーポリシーが公開 URL で最新であること:
  <https://boxpistols.github.io/domdom-inspector/PRIVACY> を開き、
  リポジトリの `PRIVACY.md` と同じ内容かを目視

## Step 1 — 成果物を作って実測する

```sh
pnpm build && pnpm shots && pnpm zip   # ビルド / スクショ再生成 / 提出 zip
pnpm check:submission                  # 提出前チェックを実測(全 pass が条件)
```

- 提出物は **`.output/domdom-inspector-<version>-chrome.zip`**
- `.output/` には旧版の zip が残るので、**`check:submission` の出力で版数を確認してから選ぶ**
- スクリーンショットは `docs/store-assets/{en,ja}/`(1280×800、実物から自動生成)
- 判定を文書の数字で信じない。**毎回スクリプトで測る**(数字は書いた瞬間に古くなる)

## Step 2 — 目視 QA(人間しか判定できない項目)

`docs/store-submission-readiness.md` が指す最新の目視項目を全部
(機械で測れないものだけに絞ってある。項目は機能の増減で変わるので、ここには列挙しない)。

実機で確認する前に版数を上げてビルドし、`chrome://extensions` の拡張カードの**版数が
今の版になっている**ことを先に見る(古いビルドを見て「動かない」と誤報した実績がある)。

## Step 3 — デベロッパー登録(初回のみ)

<https://chrome.google.com/webstore/devconsole/>

- 登録料 **$5**(一回きり)
- 登録に使うアカウント・支払い方法は各自のもの(ここには書かない)
- 公開者のメールアドレスはストアに表示されうるので、**公開してよいアドレス**で登録し、
  メール確認(verify)まで済ませる。デベロッパー名は **BoxPistols**(`PUBLISHING.md` に決定を記録済み)

## Step 4 — ダッシュボードに入力(転記元マップ)

入力はすべてリポジトリ内のファイルからの転記。**その場で文章を書かない**
(確定文言は `STORE_LISTING.md` / `PRIVACY.md` / `SECURITY.md` / `PUBLISHING.md` §4-2 の
四者同一で管理しており、ズレは審査で拾われる)。

| ダッシュボードの欄 | 転記元 |
|---|---|
| パッケージ(zip) | `.output/domdom-inspector-<version>-chrome.zip` |
| Summary / 詳細説明(en, ja) | `STORE_LISTING.md`(**英文が正**) |
| カテゴリ | Developer Tools |
| スクリーンショット | `docs/store-assets/en/` の画像 |
| Single purpose | `STORE_LISTING.md` の **Single purpose**(英文をそのまま) |
| 権限の正当化 | `STORE_LISTING.md` の **Permission justification**(`activeTab` / `scripting` / `contextMenus` + `optional_host_permissions`。`storage` は**要求していない**) |
| リモートコード | 「使用しない」 |
| Data usage | **全カテゴリ「収集しない」**。拡張は**ネットワーク要求を 1 つも発行せず、何も保存しない**(`PUBLISHING.md` §4-2) |
| プライバシーポリシー URL | <https://boxpistols.github.io/domdom-inspector/PRIVACY>(`STORE_LISTING.md` に記入済み) |
| Notes for reviewers | `PUBLISHING.md` の審査担当者向けメモをそのまま |
| 公開範囲 / 配布地域 | **`PUBLISHING.md` §4-3 の勧めに従う**: Unlisted で提出し「審査に通っても自動では公開しない」を選ぶ → 承認後に **Unlisted をまず手動で公開**し、ストア経由のインストールで動作確認 → Public へ変更する(公開範囲の変更は**もう一度審査に出す**ことになる)。配布地域は**全地域** |

特に重要な 2 点:

1. **審査担当者向けメモ(Notes for reviewers)を空にしない。**
   この拡張は「Inspect this page」を押したタブでだけ動く設計なので、
   手順を書かないと審査官の手元で「動かない」と判定される。文例は `PUBLISHING.md`。
2. **`*://*/*`(optional_host_permissions)の正当化。**
   「既定では未付与・『Allow on all sites』を自分でオンにした時のみ要求」を必ず書く
   (`STORE_LISTING.md` に確定文言がある)。

## Step 5 — 送信 → 審査

1. 必須項目が全部埋まったら **「審査のために送信」**
2. 審査は通常数時間〜数日。ステータスは devconsole に表示される
3. **却下されたら**: ダッシュボードに理由が出る。多いのは
   「権限の正当化不足」「プライバシー URL 不備」「説明と機能の不一致」。
   該当箇所を直して再送信すればよく、ペナルティは無い
4. **再提出は必ず版数を上げる**: CWS は同一バージョンの再アップロードを拒否する。
   `pnpm bump:patch` → `pnpm build && pnpm zip && pnpm check:submission` → アップロード

## Step 6 — 公開後にやること

1. **README(ja / en)にストアリンクを追加**(インストール節。ローカル zip の手順は「開発版」として残す)
2. **この wiki の [Home](Home)** の Quick start のプレースホルダをストア URL に差し替える
3. **GitHub Release** を作成(タグ = 公開した版。zip を添付すると、ストアを使えない環境への配布経路になる)
4. 周知(X / 記事 / コミュニティ)。文言のトーンは掲載文と同じ
   「誇張しない・競合を名指ししない・プライバシーは事実で言う」

## 更新のリリース(2 回目以降)

```sh
pnpm bump:patch          # CHANGELOG.md にも追記
pnpm build && pnpm zip
pnpm check:submission    # 全 pass を確認
```

ダッシュボードの当該アイテム → 新しいパッケージをアップロード → 送信。

⚠️ **送信やデータ保存を再び持ち込む機能(例: エディタ連携や BYOK AI 監査の再導入)を載せる版**は、
先に `PRIVACY.md` / `STORE_LISTING.md` / `SECURITY.md` / `PUBLISHING.md` §4-2 の申告を
すべて更新し、独立したリリースとして審査に出す(Data usage の申告やり直しが必要)。
現在の申告「ネットワーク要求ゼロ・保存ゼロ」はこの前提で成り立っている。

---

## 参照(手順の正本)

| ファイル | 役割 |
|---|---|
| [`PUBLISHING.md`](https://github.com/BoxPistols/domdom-inspector/blob/main/PUBLISHING.md) | 提出手順の詳細(データ申告 / 審査員向けメモ / 公開範囲の勧め) |
| [`STORE_LISTING.md`](https://github.com/BoxPistols/domdom-inspector/blob/main/STORE_LISTING.md) | ダッシュボードに貼る確定文言(英文が正) |
| [`docs/store-submission-readiness.md`](https://github.com/BoxPistols/domdom-inspector/blob/main/docs/store-submission-readiness.md) | 提出可否の判定書(数字は `pnpm check:submission` で毎回実測) |
| [`SECURITY.md`](https://github.com/BoxPistols/domdom-inspector/blob/main/SECURITY.md) | 権限の正当化と、grep で再現できる監査手順 |
| [`PRIVACY.md`](https://github.com/BoxPistols/domdom-inspector/blob/main/PRIVACY.md) | 公開プライバシーポリシー(GitHub Pages で配信) |
