import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { muiThemeRootHtml } from './fixtures/muiThemeFiber';

/**
 * バッジの誤答を防ぐ回帰テスト。計算値・宣言元の変数名 (`.var`)・値の一致 (`.tk.ok`) は
 * 別々に間違いうるので、分けて読む。片方が正しくても、もう片方の誤りは見落とせる。
 *
 * 事前条件: `pnpm build` 済みで .output/chrome-mv3 が存在すること。
 */

const EXT_PATH = join(import.meta.dirname, '..', '.output', 'chrome-mv3');
const BRIDGE_SOURCE = 'domdom-inspector-bridge-2';
const FIXTURE_ORIGIN = 'http://localhost:9907';

let context: BrowserContext;

test.beforeAll(async () => {
  context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'ext-accuracy-')), {
    channel: 'chromium',
    args: [`--disable-extensions-except=${EXT_PATH}`, `--load-extension=${EXT_PATH}`],
  });
  // overlay は closed shadow DOM。バッジを読むため open に強制する (badge.spec と同じ手法)
  await context.addInitScript(() => {
    const orig = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (this: Element, init: ShadowRootInit): ShadowRoot {
      const root = orig.call(this, { ...init, mode: 'open' });
      (this as Element & { __openRoot?: ShadowRoot }).__openRoot = root;
      return root;
    };
  });
  if (!context.serviceWorkers().length) await context.waitForEvent('serviceworker');
});

test.afterAll(async () => {
  await context.close();
});

async function open(head: string, body: string): Promise<Page> {
  const page = await context.newPage();
  await page.route(`${FIXTURE_ORIGIN}/**`, (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<!DOCTYPE html><html><head><meta charset="utf-8">${head}</head><body style="margin:0">${body}</body></html>`,
    }),
  );
  await page.goto(`${FIXTURE_ORIGIN}/`, { waitUntil: 'load' });
  await page.waitForFunction(() => '__DOMDOM_INSPECTOR_LOADED__' in window);
  await toggle(page);
  return page;
}

async function toggle(page: Page) {
  await page.evaluate(
    (src) =>
      new Promise<void>((resolve) => {
        window.postMessage({ source: src, type: 'toggle' }, '*');
        setTimeout(resolve, 0);
      }),
    BRIDGE_SOURCE,
  );
}

/** バッジの中で selector に当たる要素の文字。バッジが隠れていれば空 */
async function read(page: Page, selector: string): Promise<string> {
  return page.evaluate((sel) => {
    const host = document.querySelector('domdom-inspector-overlay') as
      | (Element & { __openRoot?: ShadowRoot })
      | null;
    const badge = host?.__openRoot?.querySelector<HTMLElement>('.badge');
    if (!badge || getComputedStyle(badge).display === 'none') return '';
    if (!sel) return badge.textContent ?? '';
    return [...badge.querySelectorAll(sel)].map((e) => e.textContent).join(' ');
  }, selector);
}
const badge = (page: Page) => read(page, '');
const declared = (page: Page) => read(page, '.chip .var');
const hits = (page: Page) => read(page, '.chip .tk.ok');

/** 対象の計算値がバッジに出るまで待つ。前の要素のバッジを読まないための目印 */
async function hoverUntil(page: Page, selector: string, value: string) {
  await page.hover(selector);
  await expect.poll(() => badge(page), { timeout: 4000 }).toContain(value);
}

test('単位の無い --spacing や幅のキーワードを、余白のトークンにしない', async () => {
  const page = await open(
    `<style>
      :root { --spacing: 2; --space-kw: max-content; --space-pct: calc(50% + 28px); }
      #a { padding: 13.36px } #b { padding: 20px } #c { padding: 28px }
    </style>`,
    '<p id="a">a</p><p id="b">b</p><p id="c">c</p>',
  );
  await hoverUntil(page, '#a', '13.36px');
  await page.waitForTimeout(300); // 辞書は次のタスクで届く。届いた後の表示を見る
  expect(await hits(page)).not.toContain('--spac');
  expect(await badge(page)).toContain('⚠');
  await hoverUntil(page, '#b', '20px');
  expect(await hits(page)).not.toContain('--spac');
  await hoverUntil(page, '#c', '28px');
  expect(await hits(page)).not.toContain('--spac');
  await page.close();
});

test('有効な長さは残す (rem / calc() / 測る要素の幅と同じ 13.37px)', async () => {
  const page = await open(
    `<style>
      :root { --space-rem: 0.25rem; --space-calc: calc(1rem + 4px); --space-odd: calc(13.37px); }
      #a { padding: 4px } #b { padding: 20px } #c { padding: 13.37px }
    </style>`,
    '<p id="a">a</p><p id="b">b</p><p id="c">c</p>',
  );
  await page.hover('#a');
  await expect.poll(() => hits(page)).toContain('--space-rem');
  await page.hover('#b');
  await expect.poll(() => hits(page)).toContain('--space-calc');
  await page.hover('#c');
  await expect.poll(() => hits(page)).toContain('--space-odd');
  await page.close();
});

test('MUIのテーマの4色目以降だけが変わっても、照合の辞書を作り直す', async () => {
  const page = await open(
    '<style>#t { color: #cc0000 }</style>',
    `<p id="t">t</p>${muiThemeRootHtml({
      palette: { a: '#111111', b: '#222222', c: '#333333', d: '#cc0000' },
      spacing: 8,
      shape: { borderRadius: 8 },
      typography: { htmlFontSize: 16 },
    })}`,
  );
  await page.hover('#t');
  await expect.poll(() => hits(page), { timeout: 5000 }).toContain('palette.d');

  const setD = (theme: string, text: string) =>
    page.evaluate(
      ([d, c]) => {
        const el = document.getElementById('theme-root') as unknown as Record<
          string,
          { return: { memoizedProps: { value: { palette: Record<string, string> } } } }
        >;
        el['__reactFiber$e2e'].return.memoizedProps.value.palette.d = d;
        document.getElementById('t')!.style.color = c;
      },
      [theme, text],
    );
  await setD('#003399', '#003399');
  await toggle(page);
  await page.waitForTimeout(2100); // テーマの取得は2秒に1回まで
  await toggle(page);
  await page.mouse.move(400, 400);
  await page.hover('#t');
  await expect.poll(() => badge(page), { timeout: 5000 }).toContain('#003399');
  await expect.poll(() => hits(page), { timeout: 5000 }).toContain('palette.d');

  // 古い値には一致しない
  await setD('#003399', '#cc0000');
  await expect.poll(() => badge(page), { timeout: 5000 }).toContain('#cc0000');
  expect(await hits(page)).not.toContain('palette.d');
  await page.close();
});

const PIN_THEME = `<style>
  :root { --ink: #c60000 }
  :root.dark, :root[data-theme="dark"] { --ink: #0011aa }
  @media (prefers-color-scheme: dark) { :root { --ink: #0011aa } }
  #t { color: var(--ink) }
  @property --fade { syntax: '<color>'; inherits: true; initial-value: #c60000 }
  :root { --fade: #c60000; transition: --fade 400ms }
  :root.dark { --fade: #0011aa }
  #fade { color: var(--fade) }
  #slow { color: var(--ink); transition: color 400ms }
</style>`;

for (const [name, target, change] of [
  ['htmlのclass', '#t', (p: Page) => p.evaluate(() => document.documentElement.classList.add('dark'))],
  ['htmlのdata-theme', '#t', (p: Page) => p.evaluate(() => (document.documentElement.dataset.theme = 'dark'))],
  ['OSの配色', '#t', (p: Page) => p.emulateMedia({ colorScheme: 'dark' })],
  ['色が動きながら変わる要素', '#slow', (p: Page) => p.evaluate(() => document.documentElement.classList.add('dark'))],
  ['変数の値が動きながら変わるページ', '#fade', (p: Page) => p.evaluate(() => document.documentElement.classList.add('dark'))],
] as const) {
  test(`固定中に配色が変わったら、マウスを動かさなくても色と一致名がそろう: ${name}`, async () => {
    const page = await open(PIN_THEME, '<p id="t">t</p><p id="slow">slow</p><p id="fade">fade</p>');
    await page.emulateMedia({ colorScheme: 'light' });
    await page.click(target, { force: true });
    await expect.poll(() => badge(page)).toContain('#c60000');
    await expect.poll(() => badge(page)).not.toContain('≠');
    // 直前の測り直しから時間を空ける (変化の直後に測る条件にする)
    await page.waitForTimeout(400);
    await change(page);
    await expect.poll(() => badge(page), { timeout: 3000 }).toContain('#0011aa');
    await page.waitForTimeout(300);
    const text = await badge(page);
    expect(text).toContain('#0011aa');
    expect(text).not.toContain('≠');
    await page.close();
  });
}

for (const cls of ['a', 'b']) {
  test(`:is() の中のカンマで宣言元を取り違えない (.${cls})`, async () => {
    const page = await open(
      `<style>
        :root { --ink: #aa0000; --other: #0000aa }
        #one { color: var(--ink) }
        #one:is(.a,.b) { color: var(--other) }
      </style>`,
      `<p id="one" class="${cls}">x</p>`,
    );
    await hoverUntil(page, '#one', '#0000aa');
    expect(await declared(page)).toContain('--other');
    expect(await declared(page)).not.toContain('--ink');
    await page.close();
  });
}

test('属性の値に # があっても、宣言元の詳細度を取り違えない', async () => {
  const page = await open(
    `<style>
      :root { --wrong: #aa0000; --right: #0000aa }
      :is([href="#section"], .link) { color: var(--wrong) }
      .link.active { color: var(--right) }
    </style>`,
    '<p id="t" class="link active">x</p>',
  );
  await hoverUntil(page, '#t', '#0000aa');
  expect(await declared(page)).toBe('--right');
  await page.close();
});

test('スタイルシート自身のmediaと無効の状態を見る', async () => {
  const page = await open(
    `<style>:root { --screen: #aa0000; --print: #0000aa; --off: #00aa00 } #t { color: var(--screen) }</style>
     <style media="print">#t { color: var(--print) }</style>
     <style id="off">#t { color: var(--off) }</style>
     <script>document.getElementById('off').sheet.disabled = true</script>`,
    '<p id="t">x</p>',
  );
  await hoverUntil(page, '#t', '#aa0000');
  expect(await declared(page)).toBe('--screen');

  await page.emulateMedia({ media: 'print' });
  await page.mouse.move(400, 400);
  await hoverUntil(page, '#t', '#0000aa');
  expect(await declared(page)).toBe('--print');
  await page.close();
});

test('Shadow DOMの外側の規則を、内側の要素の宣言元にしない', async () => {
  const page = await open(
    `<style>:root { --outer: #aa0000; --inherited: #00aa00 } button.a { color: var(--outer) }</style>`,
    `<div id="h1"></div><div id="h2"></div>
     <script>
       const mk = (id, css) => {
         document.getElementById(id).attachShadow({ mode: 'open' }).innerHTML =
           '<style>' + css + '</style><button class="a">' + id + '</button>';
       };
       mk('h1', '.a { color: #0000aa }');
       mk('h2', '.a { color: var(--inherited) }');
     </script>`,
  );
  await hoverUntil(page, '#h1 button', '#0000aa');
  expect(await declared(page)).not.toContain('--outer');
  await hoverUntil(page, '#h2 button', '#00aa00');
  expect(await declared(page)).toContain('--inherited');
  await page.close();
});

test('入れ子のCSSを、親の規則が当たる要素だけの宣言として扱う', async () => {
  const page = await open(
    `<style>
      :root { --right: #aa0000; --alien: #aa0000; --child: #0000aa; --bare: #00aa00 }
      p { color: var(--right) }
      #nobody { &:hover { color: var(--alien) } }
      #box { & .in { color: var(--child) } }
      #bare { @media all { color: var(--bare) } }
    </style>`,
    '<p id="t">t</p><div id="box"><p class="in" id="in">in</p></div><p id="bare">bare</p>',
  );
  await hoverUntil(page, '#t', '#aa0000');
  expect(await declared(page)).toContain('--right');
  expect(await declared(page)).not.toContain('--alien');
  await hoverUntil(page, '#in', '#0000aa');
  expect(await declared(page)).toContain('--child');
  await hoverUntil(page, '#bare', '#00aa00');
  expect(await declared(page)).toContain('--bare');
  await page.close();
});

test('固定した要素が消えたら、次のホバーで別の要素を測れ、Esc 1回で終わる', async () => {
  const page = await open(
    '<style>#gone { padding: 8px } #next { padding: 12px }</style>',
    '<button id="gone">gone</button><p id="next">next</p>',
  );
  await page.click('#gone', { force: true });
  await expect.poll(() => badge(page)).toContain('8px');
  await page.evaluate(() => document.getElementById('gone')!.remove());
  await hoverUntil(page, '#next', '12px');
  await page.keyboard.press('Escape');
  await expect.poll(() => badge(page)).toBe('');
  const clicked = page.evaluate(
    () => new Promise((r) => document.getElementById('next')!.addEventListener('click', () => r(true))),
  );
  await page.click('#next', { force: true });
  expect(await clicked).toBe(true);
  await page.close();
});
