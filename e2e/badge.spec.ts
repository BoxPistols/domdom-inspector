import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { muiThemeRootHtml } from './fixtures/muiThemeFiber';

/**
 * badge スモーク (P1): ビルド済み拡張を Chromium にロードし、
 * localhost ページで inspect モードが起動しデザインバッジが描画されることを確認する。
 * 事前条件: `pnpm build` 済みで .output/chrome-mv3 が存在すること。
 *
 * テスト1: inspector toggle → hover → overlay.show() → ensureMounted() → DOM 追加 (因果)
 * テスト2: ページのテーマを拡張が自力で発見 → hover → バッジに実トークン名 (end-to-end)
 */

const EXT_PATH = join(import.meta.dirname, '..', '.output', 'chrome-mv3');

// types.ts の BRIDGE_SOURCE と同値 ('domdom-inspector-bridge-2')。
// もし rename されたらこのテストも失敗する (意図的な回帰検知)。
const BRIDGE_SOURCE = 'domdom-inspector-bridge-2';

// extension が自動注入する localhost/* にマッチするオリジンで fixture を配信する。
// page.route() でインターセプトするため実際にサーバが必要ない。
const FIXTURE_ORIGIN = 'http://localhost:9901';

const FIXTURE_HTML = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>DomDom Badge E2E Fixture</title></head>
<body style="margin:0">
  <div
    id="target"
    style="
      width:200px;height:100px;
      background-color:#c62828;
      margin:16px;padding:8px;
      border-radius:8px;
      color:#fff;
      font-size:16px;
      font-family:sans-serif"
  >Inspect me</div>
</body>
</html>`;

let context: BrowserContext;

test.beforeAll(async () => {
  context = await chromium.launchPersistentContext(
    mkdtempSync(join(tmpdir(), 'ext-badge-')),
    {
      channel: 'chromium',
      args: [`--disable-extensions-except=${EXT_PATH}`, `--load-extension=${EXT_PATH}`],
    },
  );
  // 拡張は overlay を closed shadow DOM で作る (ページ隔離)。テストからバッジ文言を
  // 読めるよう attachShadow を open に強制し、host に __openRoot として退避する。
  // 拡張の MAIN world content script と同じ realm で Element.prototype を共有するため
  // このパッチが効く。attachShadow は hover 時に初めて呼ばれるので、document 生成時に
  // 仕込むこの init script が先行する。機能挙動は不変で、テストからの可視性だけを上げる。
  await context.addInitScript(() => {
    const orig = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (this: Element, init: ShadowRootInit): ShadowRoot {
      const root = orig.call(this, { ...init, mode: 'open' });
      (this as Element & { __openRoot?: ShadowRoot }).__openRoot = root;
      return root;
    };
  });
  // MV3 service worker の起動を確認 (拡張ロード完了の証拠)
  let [sw] = context.serviceWorkers();
  sw ??= await context.waitForEvent('serviceworker');
  void sw;
});

test.afterAll(async () => {
  await context.close();
});

/**
 * ThemeProvider を持つ React アプリの断面。**辞書は注入せず拡張が自力で発見する**
 * (v1 の実供給元と同じ経路 — issue #15 / #16)。テーマの値は fixture の実 CSS に合わせてある:
 * palette.error.main = #c62828 / spacing(1) = 8px / shape.borderRadius = 8px。
 */
const THEME_FIXTURE_HTML = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>DomDom Theme E2E Fixture</title></head>
<body style="margin:0">
  <div
    id="target"
    style="
      width:200px;height:100px;
      background-color:#c62828;
      margin:16px;padding:8px;
      border-radius:8px;
      color:#fff;
      font-size:16px;
      font-family:sans-serif"
  >Inspect me</div>
  ${muiThemeRootHtml({
    palette: { error: { main: '#c62828' }, background: { paper: '#ffffff' } },
    spacing: 8,
    shape: { borderRadius: 8 },
    typography: { htmlFontSize: 16, body1: { fontSize: '1rem' } },
  })}
</body>
</html>`;

// CSS 変数で宣言した要素 (color/bg/padding が var(--x) 由来)。変数名優先表示の検証用。
const VAR_FIXTURE_HTML = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>DomDom Var E2E Fixture</title>
<style>
  :root { --text: #eaedf4; --surface: #212a3c; --sp-2: 8px; }
  .card { color: var(--text); background: var(--surface); padding: var(--sp-2); font-size: 14px; }
</style></head>
<body style="margin:0"><div id="target" class="card">Var me</div></body>
</html>`;

// カスケードの罠 fixture。**どちらも「勝者ではない宣言の変数名」を出しうるケース**:
//  ① :where() は specificity 0 なので、同じ (0,1,0) の .btn が source order で勝つ → --right
//  ② レイヤ無しの通常宣言はレイヤ内の宣言に勝つ (specificity に関係なく) → --unlayered
// 以前は :where の中身を id として数え、@layer を素通りしていたため両方で誤答していた。
const CASCADE_FIXTURE_HTML = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Cascade traps</title>
<style>
  :root { --wrong: #ff0000; --right: #00ff00; --layered: #0000ff; --unlayered: #ffff00; --same-green: #008000; }
  :where(#hero) .btn { color: var(--wrong); }
  .btn { color: var(--right); }
  @layer base { #panel .chip { background-color: var(--layered); } }
  .chip { background-color: var(--unlayered); }
  /* ③ 監査 (2026-08-07) が blocker 級として実測した形。**同じ色**に解決する 2 宣言で、
     レイヤ内の方が specificity が高い (0,2,0 > 0,1,0)。値が一致するので「変数名だけが嘘」
     になり、値の突き合わせでは気づけない。勝者は非レイヤの .only なので var 名は出ない */
  @layer base { .a.b { color: var(--same-green); } }
  .only { color: rgb(0, 128, 0); }
</style></head>
<body style="margin:0">
  <div id="hero"><button id="btn" class="btn">where trap</button></div>
  <div id="panel"><span id="chip" class="chip">layer trap</span></div>
  <p id="samecolor" class="a b only">layer trap (same value)</p>
</body></html>`;

/** fixture ページを開き MAIN world content script の確立を待つ */
async function openFixture(html: string = FIXTURE_HTML) {
  const page = await context.newPage();
  // localhost/* 宛てのリクエストを fixture HTML で応答 (サーバ不要)
  await page.route(`${FIXTURE_ORIGIN}/**`, (route) => {
    route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
  });
  await page.goto(`${FIXTURE_ORIGIN}/`, { waitUntil: 'domcontentloaded' });
  // inspector.content.ts が document_start で設定する guard flag を待つ
  await page.waitForFunction(
    () => !!(window as unknown as Record<string, unknown>)['__DOMDOM_INSPECTOR_LOADED__'],
    { timeout: 5000 },
  );
  return page;
}

/**
 * inspect モードを起動し、toggle ハンドラの実行完了を待つ。
 * postMessage は task キューに載るため、後段に setTimeout(0) を積んで解決することで
 * 「toggle が処理済み」を保証し、後続の hover との順序依存 (フレーク) を排除する。
 */
async function activate(page: Page) {
  await page.evaluate(
    (src) =>
      new Promise<void>((resolve) => {
        window.postMessage({ source: src, type: 'toggle' }, '*');
        setTimeout(resolve, 0);
      }),
    BRIDGE_SOURCE,
  );
}

/** open 化した shadow root (無ければ通常の shadowRoot) の textContent を返す */
async function badgeText(page: Page): Promise<string> {
  return page.evaluate(() => {
    const host = document.querySelector('domdom-inspector-overlay') as
      | (Element & { __openRoot?: ShadowRoot })
      | null;
    const root = host?.__openRoot ?? host?.shadowRoot ?? null;
    // **バッジ要素だけ**を読む。shadow root 全体の textContent には overlay 自身の CSS
    // (<style> のテキスト) が含まれ、'8px' 等の px 値が CSS 側に多数あるため、
    // バッジが空でも px の assert が通ってしまう (偽陽性でテストが無意味になる)
    return root?.querySelector('.badge')?.textContent ?? '';
  });
}

/**
 * バッジのうち**由来 (実装で宣言された変数名) の表示だけ**を読む。CSS変数を照合の辞書にしてから
 * (issue #32)、値が一致した変数の名前は別の要素 (`.tk.ok`) に出る。由来の誤答を見るテストは
 * こちらで判定しないと、正しい値の一致を由来の誤答と取り違える
 */
async function provenanceText(page: Page): Promise<string> {
  return page.evaluate(() => {
    const host = document.querySelector('domdom-inspector-overlay') as
      | (Element & { __openRoot?: ShadowRoot })
      | null;
    const root = host?.__openRoot ?? host?.shadowRoot ?? null;
    return [...(root?.querySelectorAll('.badge .chip .var') ?? [])].map((e) => e.textContent).join(' ');
  });
}

/** バッジのうち、辞書に値が一致したトークン名の表示だけを読む */
async function tokenHitText(page: Page): Promise<string> {
  return page.evaluate(() => {
    const host = document.querySelector('domdom-inspector-overlay') as
      | (Element & { __openRoot?: ShadowRoot })
      | null;
    const root = host?.__openRoot ?? host?.shadowRoot ?? null;
    return [...(root?.querySelectorAll('.badge .chip .tk.ok') ?? [])].map((e) => e.textContent).join(' ');
  });
}

/**
 * 核心パス: inspector active → hover → overlay custom element が DOM に現れる。
 * toggle 前は未存在、hover 後に出現という双方向で因果を確認する。
 */
test('ホバーでデザインバッジが描画される', async () => {
  const page = await openFixture();

  // inspector を起動する前は overlay 要素が存在しないことを確認
  await expect(page.locator('domdom-inspector-overlay')).not.toBeAttached();

  await activate(page);
  await page.hover('#target');

  // overlay custom element が body 配下に追加される
  await expect(page.locator('domdom-inspector-overlay')).toBeAttached({ timeout: 3000 });

  await page.close();
});

/**
 * 【a11y / issue #18】**分類を色だけで伝えない (SC 1.4.1)。**
 *
 * バッジ先頭の分類ドットは色に加えて形 (円 / 四角 / ひし形) でも 3 分類を示す。
 * ここで見るのは「形状クラスが実際に付いて、CSS 側に対応する定義がある」こと —
 * 形状クラスを付け忘れても色は出るので、目視では気づきにくい壊れ方になる。
 */
test('分類ドットに色以外の手がかり (形状) が付く', async () => {
  const page = await openFixture();

  await activate(page);
  await page.hover('#target');
  await expect(page.locator('domdom-inspector-overlay')).toBeAttached({ timeout: 3000 });

  const dot = await page.evaluate(() => {
    const host = document.querySelector('domdom-inspector-overlay') as
      | (Element & { __openRoot?: ShadowRoot })
      | null;
    const root = host?.__openRoot ?? host?.shadowRoot ?? null;
    const cdot = root?.querySelector('.badge .name .cdot') as HTMLElement | null;
    if (!cdot) return null;
    const style = getComputedStyle(cdot);
    return {
      classes: [...cdot.classList],
      // 形状は border-radius / transform で表現する。既定値のままなら
      // クラスは付いているが CSS 定義が無い = 見た目は変わっていない
      borderRadius: style.borderRadius,
      transform: style.transform,
      background: style.backgroundColor,
    };
  });

  expect(dot).not.toBeNull();
  const shape = dot!.classes.find((c) => ['circle', 'square', 'diamond'].includes(c));
  expect(shape).toBeDefined();
  // 色も従来どおり出ている (形は色の置き換えではなく追加)
  expect(dot!.background).not.toBe('rgba(0, 0, 0, 0)');
  // 形が実描画に効いていること: 円なら丸め、四角/ひし形なら丸め無し + 回転
  if (shape === 'circle') expect(dot!.borderRadius).toBe('50%');
  else if (shape === 'diamond') expect(dot!.transform).not.toBe('none');
  else expect(dot!.borderRadius).toBe('0px');

  await page.close();
});

/**
 * トークン照合パス (end-to-end)。**v1 の実供給元と同じ経路で辞書を得る**:
 * ページの React 内部から ThemeProvider のテーマを拡張が自力で発見し
 * (`src/muiTheme.ts` → `parseMuiTheme`)、fixture の background-color #c62828 /
 * padding 8px / border-radius 8px に一致するトークン名がバッジに出る。
 * hover → inspectElement → annotateProp → matchColor/matchSize → hit → バッジ描画 まで
 * 一気通貫で通る。照合ロジック単体の網羅は tokenDict.test.ts が担保。
 *
 * **以前は bridge を騙った `tokens` postMessage で注入していた** が、その経路は利用者から
 * 到達できず、かつページによる偽装の穴だったため閉じた (issue #15 / #16)。
 */
test('ページのテーマから自動検出したトークン名がバッジに描画される', async () => {
  const page = await openFixture(THEME_FIXTURE_HTML);

  await activate(page); // toggle の処理内で attemptThemeExtract が走る
  await page.hover('#target');

  await expect(page.locator('domdom-inspector-overlay')).toBeAttached({ timeout: 3000 });

  // palette.error.main (#c62828) / spacing(1) (8px) / shape.borderRadius (8px) が
  // テーマ由来の名前として注釈される。show() は同期だがテーマ発見は非同期なので poll する
  await expect
    .poll(async () => badgeText(page), { timeout: 5000 })
    .toContain('palette.error.main');
  const text = await badgeText(page);
  expect(text).toContain('spacing(1)');
  expect(text).toContain('shape.borderRadius');

  await page.close();
});

/**
 * 【セキュリティ / issue #16】**ページが注入した辞書で「一致」を偽装できない。**
 *
 * MAIN world はページと同一信頼境界なので、ページ側 JS は bridge を騙った postMessage を
 * 投げられる (source 文字列を真似るだけ)。以前は `{type:'tokens'}` を受理していたため、
 * ページが自前の辞書を注入して**バッジに好きなトークン名で「一致」を表示させられた**。
 * この製品の出力は「実装がデザイン定義に従っているか」の検証結果なので、
 * ページから検証結果を偽装できてはいけない。
 */
test('ページが postMessage で注入した辞書は無視される (偽装した一致が出ない)', async () => {
  const page = await openFixture(); // テーマを持たない fixture = 辞書は空のまま

  // fixture の実際の値 (#c62828 / 8px) にわざと一致させた偽の辞書を注入する
  await page.evaluate(
    (src) =>
      new Promise<void>((resolve) => {
        window.postMessage(
          {
            source: src,
            type: 'tokens',
            payload: {
              colors: [{ name: 'FORGED_COLOR_TOKEN', r: 198, g: 40, b: 40, a: 1 }],
              sizes: [{ name: 'FORGED_SIZE_TOKEN', px: 8, category: 'space' }],
            },
          },
          '*',
        );
        setTimeout(resolve, 0);
      }),
    BRIDGE_SOURCE,
  );

  await activate(page);
  await page.hover('#target');
  await expect(page.locator('domdom-inspector-overlay')).toBeAttached({ timeout: 3000 });

  // 計測自体は動いている (テストが「何も描かれていないから緑」になっていないことの確認)
  await expect.poll(async () => badgeText(page), { timeout: 3000 }).toContain('#c62828');
  const text = await badgeText(page);
  expect(text).not.toContain('FORGED_COLOR_TOKEN');
  expect(text).not.toContain('FORGED_SIZE_TOKEN');

  await page.close();
});

/**
 * CSS 変数名優先 (既定): color/bg/padding が var(--x) 由来なら、生値でなく宣言変数名を主表示。
 * 実 Chrome の CSSOM 挙動 (matched-rule walk / var 入り shorthand 非展開) をここで固定する。
 */
test('宣言された CSS 変数名がバッジに主表示される', async () => {
  const page = await openFixture(VAR_FIXTURE_HTML);

  await activate(page);
  await page.hover('#target');

  await expect(page.locator('domdom-inspector-overlay')).toBeAttached({ timeout: 3000 });

  // color→--text / background→--surface / padding→--sp-2 の全変数名が出る
  await expect
    .poll(async () => badgeText(page), { timeout: 3000 })
    .toContain('--text');
  const text = await badgeText(page);
  expect(text).toContain('--surface');
  expect(text).toContain('--sp-2');

  await page.close();
});

/**
 * 【誤答の回帰】カスケードを取り違えて「由来でない CSS 変数名」を出さないこと。
 *
 * この製品は Tier2 (computed 値からの逆引き) を「由来でない変数名を由来と誤提示するのは
 * 検証の誠実性に反する」として却下している。ところが Tier1 の中で同じ誤りが起きていた:
 *  - `:where(#hero)` の中身を id として数えていた (仕様では :where は specificity 0)
 *  - `@layer` を素通りしていた (通常宣言はレイヤ無しが勝つ)
 * どちらも「実際には効いていない宣言の変数名」をバッジの主表示に出す = 看板機能の誤答。
 */
test('カスケードの勝者だけを由来として出す (:where / @layer)', async () => {
  const page = await openFixture(CASCADE_FIXTURE_HTML);
  await activate(page);

  await page.hover('#btn');
  await expect(page.locator('domdom-inspector-overlay')).toBeAttached({ timeout: 3000 });
  await expect.poll(() => badgeText(page), { timeout: 3000 }).toContain('--right');
  // :where() の中身を数えていた頃はこちらが出ていた
  expect(await provenanceText(page)).not.toContain('--wrong');

  await page.hover('#chip');
  await expect.poll(() => badgeText(page), { timeout: 3000 }).toContain('--unlayered');
  // @layer を素通りしていた頃はこちらが出ていた
  expect(await provenanceText(page)).not.toContain('--layered');

  // ③ **値が同じで変数名だけが嘘**になる形 (監査が blocker 級として実測したもの)。
  // レイヤ内の .a.b (0,2,0) が非レイヤの .only (0,1,0) より specificity は高いが、
  // 通常宣言はレイヤ無しが勝つ。勝者に var が無いので**変数名は出さず生値を出す**のが正しい
  await page.hover('#samecolor');
  await expect.poll(() => badgeText(page), { timeout: 3000 }).toContain('#008000');
  expect(
    await provenanceText(page),
    '由来でない変数名 (--same-green) を由来として出してはいけない',
  ).not.toContain('--same-green');
  // 値は :root の --same-green と同じなので、辞書との**値の一致**としては出る (issue #32)。
  // 由来とは別の要素に出ることまでを確かめる
  expect(await tokenHitText(page)).toContain('--same-green');

  await page.close();
});

/**
 * CSS 変数を照合の辞書にする (issue #32)。MUI の無い Tailwind v4 の形のページ:
 * 色は oklch で宣言され Chrome は computed を oklch のまま返す。余白は `calc(var(--spacing) * n)`。
 * 辞書は拡張がページの :root から自力で作る (テスト専用の注入は無い)。
 */
const TAILWIND_V4_FIXTURE_HTML = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Tailwind v4 shape</title>
<style>
  :root {
    --color-blue-500: oklch(62.3% 0.214 259.815);
    --color-white: #fff;
    --spacing: 0.25rem;
    --radius-md: 0.375rem;
    --text-sm: 0.875rem;
  }
  .btn {
    color: var(--color-white);
    background-color: var(--color-blue-500);
    padding: calc(var(--spacing) * 4);
    border-radius: var(--radius-md);
    font-size: var(--text-sm);
    margin: 0;
  }
</style></head>
<body style="margin:0"><button id="btn" class="btn">Tailwind</button></body></html>`;

test('CSS 変数の辞書: oklch の色と --spacing の倍数がバッジに一致として出る', async () => {
  const page = await openFixture(TAILWIND_V4_FIXTURE_HTML);
  await activate(page);
  await page.hover('#btn');
  await expect(page.locator('domdom-inspector-overlay')).toBeAttached({ timeout: 3000 });
  await expect.poll(() => tokenHitText(page), { timeout: 4000 }).toContain('--spacing × 4');
  // var() で書いた値は、由来の変数名 (紫) と一致したトークン名 (緑) が同じになる。
  // 同じ名前を 2 回並べず、由来の 1 回だけにする
  const text = await badgeText(page);
  for (const name of ['--color-blue-500', '--color-white', '--radius-md', '--text-sm']) {
    expect(text.split(name).length - 1, `${name} は 1 回だけ出る`).toBe(1);
  }
  expect(await tokenHitText(page)).not.toContain('--color-blue-500');
  // oklch の値は #hex で出す。元の値は、固定したときだけ画面に見える (要素の有無でなく描画を見る)
  expect(text).toContain('#2b7fff');
  const visibleOrig = () =>
    page.evaluate(() => {
      const host = document.querySelector('domdom-inspector-overlay') as (Element & { __openRoot?: ShadowRoot }) | null;
      const root = host?.__openRoot ?? host?.shadowRoot ?? null;
      return [...(root?.querySelectorAll('.badge .chip .orig') ?? [])]
        .filter((e) => e.getBoundingClientRect().width > 0)
        .map((e) => e.textContent);
    });
  expect(await visibleOrig()).toEqual([]);
  await page.click('#btn');
  await expect.poll(visibleOrig, { timeout: 3000 }).toContain('oklch(0.623 0.214 259.815)');
  await page.close();
});

/**
 * CSS 変数の読み取りがページに与える影響 (issue #32)。読み取りは長さを測る要素を `<html>` に
 * 足して外すので、ページの MutationObserver に見える。**検査がオフの間は一度も足さず**、
 * オンにしたら 1 回の読み取りで 1 度だけ足して外す (変数ごとに足したり書き換えたりしない)。
 */
test('CSS 変数の読み取り: 検査がオフの間は測る要素を足さず、オンで 1 往復だけ足す', async () => {
  const page = await openFixture(TAILWIND_V4_FIXTURE_HTML);
  await page.evaluate(() => {
    const w = window as unknown as { __probeAdds: number; __probeRemoves: number; __rootAttrs: number };
    w.__probeAdds = 0;
    w.__probeRemoves = 0;
    w.__rootAttrs = 0;
    const isProbe = (n: Node) => n instanceof HTMLElement && n.style.left === '-99999px';
    new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'attributes') w.__rootAttrs++;
        for (const n of m.addedNodes) if (isProbe(n)) w.__probeAdds++;
        for (const n of m.removedNodes) if (isProbe(n)) w.__probeRemoves++;
      }
    }).observe(document.documentElement, { childList: true, subtree: true, attributes: true });
  });
  // 注入直後の取得 (1 秒後) と間引きの窓 (2 秒) が過ぎるまで待つ。オフのままなので 0 のはず
  await page.waitForTimeout(3500);
  const counts = () =>
    page.evaluate(() => {
      const w = window as unknown as { __probeAdds: number; __probeRemoves: number; __rootAttrs: number };
      return { adds: w.__probeAdds, removes: w.__probeRemoves, attrs: w.__rootAttrs };
    });
  expect(await counts()).toEqual({ adds: 0, removes: 0, attrs: 0 });

  await activate(page);
  await page.hover('#btn');
  await expect.poll(() => tokenHitText(page), { timeout: 4000 }).toContain('--spacing × 4');
  const after = await counts();
  expect(after.adds).toBe(1);
  expect(after.removes).toBe(1);
  await page.close();
});

/**
 * 検査をオンにしたまま配色を切り替えたとき、CSS変数の辞書が新しい値に追いつくこと。
 * React の無いページには commit が来ないので、以前は次に検査をオンにするまで古い辞書のままだった。
 * 切り替え方は、OS の配色の設定 (prefers-color-scheme) と `<body>` の class の 2 通りを見る
 */
const SCHEME_FIXTURE_HTML = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Scheme switch</title>
<style>
  :root { --surface: #ffffff; --ink: #111111; }
  @media (prefers-color-scheme: dark) { :root { --surface: #202020; --ink: #eeeeee; } }
  :root:has(body.sepia) { --surface: #704214; --ink: #f5deb3; }
  /* 照合の結果 (緑のトークン名) で辞書を見るため、要素の側は var() を使わず値を直接書く。
     var() で書くと、由来の変数名と同じトークン名はバッジに出ない */
  #t { background: #ffffff; color: #111111; padding: 16px; width: 200px; }
  @media (prefers-color-scheme: dark) { #t { background: #202020; color: #eeeeee; } }
  body.sepia #t { background: #704214; color: #f5deb3; }
</style></head>
<body style="margin:0"><div id="t">target</div></body></html>`;

test('検査中に配色を切り替えても、CSS 変数の辞書が追いつく (OS の設定 / body の class)', async () => {
  const page = await openFixture(SCHEME_FIXTURE_HTML);
  await page.emulateMedia({ colorScheme: 'light' });
  await activate(page);
  // マウスを要素の外と中で動かし続けて、バッジに 2 つの変数名が出るのを待つ
  const hitsAfterMoving = async () => {
    await page.mouse.move(400, 300);
    await page.mouse.move(40, 20);
    return tokenHitText(page);
  };
  await expect.poll(hitsAfterMoving, { timeout: 5000 }).toContain('--surface');

  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await page.evaluate(() => getComputedStyle(document.getElementById('t')!).backgroundColor)).toBe('rgb(32, 32, 32)');
  await expect.poll(hitsAfterMoving, { timeout: 5000 }).toContain('--surface');
  expect(await tokenHitText(page)).toContain('--ink');

  await page.emulateMedia({ colorScheme: 'light' });
  await page.evaluate(() => document.body.classList.add('sepia'));
  expect(await page.evaluate(() => getComputedStyle(document.getElementById('t')!).backgroundColor)).toBe('rgb(112, 66, 20)');
  await expect.poll(hitsAfterMoving, { timeout: 5000 }).toContain('--surface');
  expect(await tokenHitText(page)).toContain('--ink');
  await page.close();
});

/**
 * 余白の auto と % は、計算後の値では px になる (`0 auto` → `0px 451px`、`7%` → `70.2031px`)。
 * 画面の幅で決まる値なので、倍数の指摘に出してはいけない。作り手が書いた px の指摘は残す。
 * 幅は 4 の倍数にならない値に固定する (割り切れると、直す前のコードでも指摘が出ず検証にならない)
 */
const AUTO_MARGIN_CASES: { id: string; css: string; parent?: string; value: string; warn?: string }[] = [
  { id: 'center', css: 'margin: 0 auto', value: '0px auto' },
  { id: 'left', css: 'margin-left: auto', value: '0px 0px 0px auto' },
  { id: 'flex', css: 'margin-left: auto', parent: 'display: flex', value: '0px 0px 0px auto' },
  { id: 'logical', css: 'margin-inline: auto', value: '0px auto' },
  { id: 'mixed', css: 'margin: 13px auto', value: '13px auto', warn: '13px' },
  { id: 'percent', css: 'margin-left: 7%', value: '0px 0px 0px 7% (70.2px)' },
  { id: 'padpercent', css: 'padding: 13px 7%', value: '13px 7% (70.2px)', warn: '13px' },
  { id: 'fixed', css: 'margin-left: 567px', value: '0px 0px 0px 567px', warn: '567px' },
];
const AUTO_MARGIN_FIXTURE_HTML = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Auto margin</title>
<style>
  body { margin: 0; width: 1003px; }
  .t { width: 101px; height: 20px; background: #ccddee; }
  ${AUTO_MARGIN_CASES.map((c) => `#${c.id} { ${c.css}; }`).join('\n  ')}
</style></head>
<body>${AUTO_MARGIN_CASES.map((c) => `<div style="${c.parent ?? ''}"><div class="t" id="${c.id}"></div></div>`).join('')}</body></html>`;

test('余白の auto と % は書かれた形で出し、倍数の指摘から外す (書かれた px の指摘は残す)', async () => {
  const page = await openFixture(AUTO_MARGIN_FIXTURE_HTML);
  await activate(page);
  for (const c of AUTO_MARGIN_CASES) {
    await page.hover(`#${c.id}`);
    await expect.poll(() => badgeText(page), { message: c.css, timeout: 3000 }).toContain(c.value);
    const text = await badgeText(page);
    // 指摘の文に出る px は、書かれた値だけ
    if (c.warn) expect(text.split('⚠')[1], c.css).toMatch(new RegExp(`^[^\\d]*${c.warn}[^\\d/]`));
    else expect(text, c.css).not.toContain('⚠');
  }
  await page.close();
});

/**
 * 【他拡張との共存】React DevTools のグローバルフックを奪わないこと。
 *
 * RDT の installHook は `if (target.hasOwnProperty('__REACT_DEVTOOLS_GLOBAL_HOOK__')) return;`
 * で**丸ごと降りる**。こちらが document_start で先にシムを置くと **RDT が沈黙する**
 * (実測: RDT 7.0.1 で 6 試行中 4 回)。他拡張の中核機能を壊してよい理由は無いので、
 * グローバルの所有権は主張しない — それでも計測は DOM の Fiber から成立する。
 */
test('React DevTools のグローバルフックを自分から作らない', async () => {
  const page = await openFixture();

  const owns = await page.evaluate(() =>
    Object.prototype.hasOwnProperty.call(window, '__REACT_DEVTOOLS_GLOBAL_HOOK__'),
  );
  expect(owns, '拡張がフックを設置していないこと').toBe(false);

  // フックが無くても計測は動く (Fiber は DevTools と無関係に DOM に付く)
  await activate(page);
  await page.hover('#target');
  await expect(page.locator('domdom-inspector-overlay')).toBeAttached({ timeout: 3000 });
  await expect.poll(() => badgeText(page), { timeout: 3000 }).toContain('#c62828');

  await page.close();
});

/**
 * 【セキュリティ / 誤答】ページからの不正 settings で計測が凍らないこと。
 *
 * MAIN world はページと同一信頼境界なので、防御の主目的は権限昇格ではなく
 * **「誤答させられないこと」**。以前は生 payload をそのまま overlay に渡していたため、
 * `payload:{}` を 1 回投げるだけで colors が消え、以後 show() が例外で落ちて
 * **どの要素をホバーしても前の要素の値を出し続ける**状態を外部から作れた (実測)。
 */
test('ページが投げた空の settings で計測が凍らない', async () => {
  const page = await openFixture(CASCADE_FIXTURE_HTML);
  await activate(page);

  await page.hover('#btn');
  await expect.poll(() => badgeText(page), { timeout: 3000 }).toContain('--right');

  // bridge を騙って空 payload を送る
  await page.evaluate(
    (src) =>
      new Promise<void>((resolve) => {
        window.postMessage({ source: src, type: 'settings', payload: {} }, '*');
        setTimeout(resolve, 50);
      }),
    BRIDGE_SOURCE,
  );

  // 別要素へ移ると、その要素の値が出る (前の要素の値で凍らない)
  await page.hover('#chip');
  await expect.poll(() => badgeText(page), { timeout: 3000 }).toContain('--unlayered');
  expect(await badgeText(page)).not.toContain('--right');

  await page.close();
});

/**
 * v1 で到達不能なサーフェス (render/tree) の実 DOM を作らないこと (監査 2026-08-07)。
 * 以前は mount のたびに canvas + 2D context / stats / rctl / tree の 4 要素を
 * 使われないままページごとに注入していた。遅延生成に変えた回帰を固定する。
 */
test('モード ON + ホバーでも到達不能なサーフェスの DOM を作らない', async () => {
  const page = await openFixture();
  await activate(page);
  await page.hover('#target');
  await expect(page.locator('domdom-inspector-overlay')).toBeAttached({ timeout: 3000 });

  const surfaces = await page.evaluate(() => {
    const host = document.querySelector('domdom-inspector-overlay') as
      | (Element & { __openRoot?: ShadowRoot })
      | null;
    const root = host?.__openRoot ?? host?.shadowRoot ?? null;
    if (!root) return null;
    return {
      canvas: root.querySelectorAll('.render-canvas').length,
      stats: root.querySelectorAll('.stats').length,
      rctl: root.querySelectorAll('.rctl').length,
      tree: root.querySelectorAll('.tree').length,
      // 生きているサーフェスは存在する (テストが「何も無いから 0」になっていない証拠)
      badge: root.querySelectorAll('.badge').length,
    };
  });
  expect(surfaces).toEqual({ canvas: 0, stats: 0, rctl: 0, tree: 0, badge: 1 });

  await page.close();
});

/**
 * ページ側 JS が overlay host ごと DOM から外しても、次の描画で**ピルごと**復元される
 * (以前はモード ON のまま終了導線 (ピル) だけが消えた — 監査 2026-08-07)。
 */
test('ページが overlay を外してもモードピルが復元される', async () => {
  const page = await openFixture();
  await activate(page);
  await page.hover('#target');
  await expect(page.locator('domdom-inspector-overlay')).toBeAttached({ timeout: 3000 });

  const pillVisible = () =>
    page.evaluate(() => {
      const host = document.querySelector('domdom-inspector-overlay') as
        | (Element & { __openRoot?: ShadowRoot })
        | null;
      const root = host?.__openRoot ?? host?.shadowRoot ?? null;
      return !!root?.querySelector('.inspect-pill.on');
    });
  expect(await pillVisible(), 'ON 直後はピルが出ている').toBe(true);

  // ページが host を丸ごと外す (仮想 DOM の巻き戻し・body 差し替え相当)
  await page.evaluate(() => document.querySelector('domdom-inspector-overlay')?.remove());
  await expect(page.locator('domdom-inspector-overlay')).not.toBeAttached();

  // 次のホバーで overlay が再マウントされ、ピルも一緒に戻る。
  // いったん #target の外 (素の body) へ動かして選択を変えないと、同一要素の
  // pointermove は早期 return して再描画が走らない
  await page.mouse.move(600, 400);
  await page.hover('#target');
  await expect(page.locator('domdom-inspector-overlay')).toBeAttached({ timeout: 3000 });
  await expect.poll(pillVisible, { timeout: 3000 }).toBe(true);

  await page.close();
});

test('狭い画面で下端に寄ったバッジが、右下のピルに重ならない', async () => {
  // 上に余白の無い背の高い要素は、バッジが下へ回って画面の下端に寄せられる。
  // 幅460ではバッジが横いっぱいになり、ピルの位置と重なっていた
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"></head>
<body style="margin:0"><div id="tall" style="position:absolute;left:0;top:2px;width:440px;height:calc(100vh - 8px);background:#c62828"></div></body></html>`;
  const page = await openFixture(html);
  await page.setViewportSize({ width: 460, height: 700 });
  await activate(page);
  await page.hover('#tall');
  await expect(page.locator('domdom-inspector-overlay')).toBeAttached({ timeout: 3000 });
  const rects = () =>
    page.evaluate(() => {
      const host = document.querySelector('domdom-inspector-overlay') as
        | (Element & { __openRoot?: ShadowRoot })
        | null;
      const root = host?.__openRoot ?? host?.shadowRoot;
      const b = root?.querySelector('.badge')?.getBoundingClientRect();
      const p = root?.querySelector('.inspect-pill.on')?.getBoundingClientRect();
      if (!b || !p || b.width === 0 || p.width === 0) return null;
      const overlap = b.left < p.right && b.right > p.left && b.top < p.bottom && b.bottom > p.top;
      return { overlap, badgeBottom: Math.round(b.bottom), pillTop: Math.round(p.top) };
    });
  await expect.poll(rects, { timeout: 3000 }).not.toBeNull();
  const r = await rects();
  expect(r?.overlap).toBe(false);
  expect(r!.badgeBottom).toBeLessThanOrEqual(r!.pillTop);
  await page.close();
});

test('style-srcを厳しく指定したページでも、バッジの見た目が当たる', async () => {
  // nonce付きのstyle-srcは、拡張がshadow rootに入れる<style>要素も止める。止まると
  // 検査は始まっているのに何も見えない。実際のサイトで起きた形をlocalhostで再現する
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style nonce="e2e">#target { width: 200px; height: 100px; padding: 8px; background: #c62828; }</style>
</head><body><div id="target">CSP</div></body></html>`;
  const page = await context.newPage();
  const violations: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && m.text().includes('Content Security Policy')) violations.push(m.text());
  });
  await page.route(`${FIXTURE_ORIGIN}/**`, (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      headers: { 'Content-Security-Policy': "style-src 'self' 'nonce-e2e'" },
      body: html,
    }),
  );
  await page.goto(`${FIXTURE_ORIGIN}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () => !!(window as unknown as Record<string, unknown>)['__DOMDOM_INSPECTOR_LOADED__'],
    { timeout: 5000 },
  );
  await activate(page);
  await page.hover('#target');
  await expect(page.locator('domdom-inspector-overlay')).toBeAttached({ timeout: 3000 });

  // CSSが当たっていればバッジは固定配置で暗い背景を持つ。当たらないとstaticで透明になる
  const look = () =>
    page.evaluate(() => {
      const host = document.querySelector('domdom-inspector-overlay') as
        | (Element & { __openRoot?: ShadowRoot })
        | null;
      const badge = (host?.__openRoot ?? host?.shadowRoot)?.querySelector('.badge');
      if (!badge) return 'no badge';
      const s = getComputedStyle(badge);
      return `${s.position} ${s.backgroundColor}`;
    });
  await expect.poll(look, { timeout: 3000 }).toBe('fixed rgba(20, 20, 24, 0.92)');
  expect(violations.map((v) => v.slice(0, 160))).toEqual([]);
  await page.close();
});

test('クリックで固定すると、バッジのボタンを実際のマウスで押して範囲を広げ・狭められる', async () => {
  // 上下キーを知らなくても範囲を変えられることの確認。固定していないバッジはマウスに
  // 付いて選び直されるので、ボタンまで動かせること自体が固定の効き目になる
  const page = await openFixture(`<!DOCTYPE html><html><body style="margin:0">
<section id="outer" style="padding:24px;background:#eef1f5">
  <div id="target" style="width:200px;height:60px;padding:8px;background:#c62828;color:#fff">Pin me</div>
</section></body></html>`);
  await activate(page);
  await page.hover('#target');
  const badge = () =>
    page.evaluate(() => {
      const host = document.querySelector('domdom-inspector-overlay') as
        | (Element & { __openRoot?: ShadowRoot })
        | null;
      const root = host?.__openRoot ?? host?.shadowRoot;
      const b = root?.querySelector('.badge');
      const buttons = [...(b?.querySelectorAll('.nav button') ?? [])].map((x) => {
        const r = x.getBoundingClientRect();
        const icon = x.querySelector('svg')?.getBoundingClientRect();
        return { text: x.textContent ?? '', icon: icon ? icon.width : 0, x: r.left + r.width / 2, y: r.top + r.height / 2, h: r.height, disabled: (x as HTMLButtonElement).disabled };
      });
      return { name: b?.querySelector('.name')?.textContent ?? '', hint: b?.querySelector('.nav .hint')?.textContent ?? '', buttons };
    });

  // 固定前: ボタンは無く、キーと固定の案内だけが出る
  await expect.poll(async () => (await badge()).hint, { timeout: 3000 }).toMatch(/↑↓/);
  expect((await badge()).buttons).toHaveLength(0);

  await page.click('#target');
  const pinned = await badge();
  expect(pinned.name).toContain('<div>');
  expect(pinned.buttons).toHaveLength(3);
  for (const b of pinned.buttons) expect(b.h).toBeGreaterThanOrEqual(44);
  // 矢印は文字ではなく18pxのアイコンで出す。解除のボタンは名前で動きを伝えるので矢印を持たない
  expect(pinned.buttons.map((b) => b.icon)).toEqual([18, 18, 0]);
  for (const b of pinned.buttons) expect(b.text).not.toMatch(/[↑↓]/);

  // ボタンまでマウスを動かす途中で選択が移らない
  const wider = pinned.buttons[0];
  await page.mouse.move(wider.x, wider.y, { steps: 8 });
  expect((await badge()).name).toContain('<div>');
  await page.mouse.click(wider.x, wider.y);
  await expect.poll(async () => (await badge()).name).toContain('<section>');

  const narrower = (await badge()).buttons[1];
  expect(narrower.disabled).toBe(false);
  await page.mouse.click(narrower.x, narrower.y);
  await expect.poll(async () => (await badge()).name).toContain('<div>');

  // ホバーで選び直すボタンを押すとボタンが消え、案内だけに戻る
  const unpin = (await badge()).buttons[2];
  await page.mouse.click(unpin.x, unpin.y);
  await expect.poll(async () => (await badge()).buttons.length).toBe(0);

  await page.close();
});
