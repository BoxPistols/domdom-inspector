import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, test, type BrowserContext } from '@playwright/test';

// popup スモーク (ST-4): ビルド済み拡張を実 Chromium にロードし、
// popup が開いて主要 UI (検査ボタン / パネル / 全サイトの許可) が描画されることを確認する。
// 事前条件: `pnpm build` 済みで .output/chrome-mv3 が存在すること。

const EXT_PATH = join(import.meta.dirname, '..', '.output', 'chrome-mv3');

let context: BrowserContext;
let extensionId: string;

test.beforeAll(async () => {
  context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'ext-e2e-')), {
    channel: 'chromium',
    args: [`--disable-extensions-except=${EXT_PATH}`, `--load-extension=${EXT_PATH}`],
  });
  // MV3 の service worker から拡張 ID を得る (未起動なら起動を待つ)
  let [sw] = context.serviceWorkers();
  sw ??= await context.waitForEvent('serviceworker');
  extensionId = new URL(sw.url()).host;
});

test.afterAll(async () => {
  await context.close();
});

test('popup が開き主要 UI が描画される', async () => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);

  await expect(page.locator('#inspect')).toBeVisible();
  await expect(page.locator('#allSites')).toBeVisible();

  // 削除した機能のUIが戻っていないこと。UIだけ生えると、掲載文の単一目的や
  // 「何も保存しない・送信しない」の申告と食い違う
  for (const id of ['#editor', '#pathMappings', '#devSection', '#aiSection', '#tokensJson', '#openPanel']) {
    await expect(page.locator(id)).toHaveCount(0);
  }

  // i18n が解決されボタンに文言が入っている (生キーや空でない)
  const label = (await page.locator('#inspect').textContent())?.trim() ?? '';
  expect(label.length).toBeGreaterThan(0);
  expect(label).not.toContain('popupInspect');
  await page.close();
});

test('検査できないページでは操作が disabled になり、理由が出る', async () => {
  // 「押せるのに何も起きない」を防ぐ設計 (動かない機能は disabled + 理由を表示)。
  // popup 単体で開くと対象タブが http(s) でないため、検査できない側に落ちる
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(page.locator('#inspect')).toBeDisabled();
  const status = page.locator('#status');
  await expect(status).toBeVisible();
  expect((await status.textContent())?.trim().length ?? 0).toBeGreaterThan(0);
  await page.close();
});

test('12px 未満の文字が無い (popup)', async () => {
  for (const name of ['popup']) {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/${name}.html`);
    const small = await page.evaluate(() => {
      for (const d of document.querySelectorAll('details')) d.open = true;
      return [...document.querySelectorAll<HTMLElement>('body *')]
        .filter((el) => el.childNodes.length && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim()))
        .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 12)
        .map((el) => `${el.tagName}.${el.className}`);
    });
    expect(small, name).toEqual([]);
    await page.close();
  }
});

/**
 * Chrome の action popup は 600px を超えるとスクロールバーが出る。
 * 既定表示 (details 閉) は**最も長い locale (ja)** でも 600px 未満に収める
 * (実測で ja 604px に膨らんで超えていた — 監査 2026-08-07)。
 * ランナーの UI 言語に依存しないよう、ja の実文字列を chrome.i18n に流し込んで測る。
 */
test('既定表示の高さが ja でも 600px 未満 (popup のスクロールバーを出さない)', async () => {
  const { readFileSync } = await import('node:fs');
  const raw = JSON.parse(
    readFileSync(join(import.meta.dirname, '..', 'public', '_locales', 'ja', 'messages.json'), 'utf8'),
  ) as Record<string, { message: string }>;
  const messages = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, v.message]));

  const page = await context.newPage();
  await page.addInitScript(
    ({ msgs }) => {
      const api = (globalThis as unknown as { chrome?: { i18n?: Record<string, unknown> } }).chrome;
      if (!api?.i18n) return;
      api.i18n.getMessage = (key: string) => msgs[key] ?? '';
      api.i18n.getUILanguage = () => 'ja-JP';
    },
    { msgs: messages },
  );
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await page.waitForTimeout(200);

  // 既定 = details 閉
  const height = await page.evaluate(() => {
    for (const d of document.querySelectorAll('details')) d.open = false;
    return document.body.scrollHeight;
  });
  expect(height, 'details 閉の既定表示').toBeLessThan(600);

  await page.close();
});

test('版数が見出しに出る (⟳ が効いたか拡張管理ページを開かずに判別できる)', async () => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  const shown = (await page.locator('#version').textContent())?.trim() ?? '';
  // **ビルド成果物の manifest と突き合わせる。** ハードコードした版数だと bump の
  // たびにテストが嘘になり、逆に UI 側の値をそのまま使うと何も検証しないテストになる
  const built = JSON.parse(readFileSync(join(EXT_PATH, 'manifest.json'), 'utf8')) as {
    version: string;
  };
  expect(shown).toBe(`v${built.version}`);
  expect(shown).toMatch(/^v\d+\.\d+\.\d+$/);
  await page.close();
});

/**
 * popup の主ボタンから、実ページの検査が始まること。
 *
 * Playwright では popup を「拡張のアイコンから開いた状態」にできない (各ページが別ウィンドウ
 * 扱いで、`tabs.query({active:true})` が popup 自身を返す)。対象タブの解決だけを差し替え、
 * そこから先 (状態の判定 → メッセージ送信 → content script が検査を始める) は実物を通す。
 */
async function openPopupFor(target: { id: number; url: string }) {
  const popup = await context.newPage();
  await popup.addInitScript((tab) => {
    const api = (globalThis as unknown as { chrome: { tabs: { query: unknown } } }).chrome;
    api.tabs.query = async () => [tab];
    // 成功時に popup は自分を閉じる。閉じるとページごと消えるので、テストでは止める
    window.close = () => {};
  }, target);
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  return popup;
}

/**
 * 直前に開いたタブの id。url での絞り込みは host permission が無いと効かない
 * (url が伏せられる) ので、開いた順で取る。各テストは開いてすぐ呼ぶ
 */
async function lastTabId(): Promise<number> {
  const [sw] = context.serviceWorkers();
  return sw.evaluate(async () => {
    type Tabs = { tabs: { query(q: object): Promise<{ id: number }[]> } };
    const tabs = await (globalThis as unknown as { chrome: Tabs }).chrome.tabs.query({});
    return tabs[tabs.length - 1].id;
  });
}

test('localhost では主ボタンが有効で、押すと実ページの検査が始まる', async () => {
  const origin = 'http://localhost:9911';
  const page = await context.newPage();
  await page.route(`${origin}/**`, (route) =>
    route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!DOCTYPE html><body><p id="t">x</p></body>' }),
  );
  await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('domdom-inspector-overlay')).not.toBeAttached();

  const popup = await openPopupFor({ id: await lastTabId(), url: `${origin}/` });
  await expect(popup.locator('#host')).toHaveText('localhost:9911');
  await expect(popup.locator('#inspect')).toBeEnabled();
  await expect(popup.locator('#status')).toHaveAttribute('data-mark', '●');

  await popup.locator('#inspect').click();
  // 検査が始まるとページに overlay が挿入される (開始のトーストを出すため)
  await expect(page.locator('domdom-inspector-overlay')).toBeAttached({ timeout: 3000 });

  await popup.close();
  await page.close();
});

test('未許可のサイトでも主ボタンが押せ、このタブだけで動くことを先に伝える', async () => {
  const origin = 'https://app.example.test';
  const page = await context.newPage();
  await page.route(`${origin}/**`, (route) =>
    route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!DOCTYPE html><body>x</body>' }),
  );
  await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' });

  const id = await lastTabId();
  const popup = await openPopupFor({ id, url: `${origin}/` });
  await expect(popup.locator('#host')).toHaveText('app.example.test');
  await expect(popup.locator('#inspect')).toBeEnabled();
  await expect(popup.locator('#status')).toHaveAttribute('data-mark', '○');
  // 許可を求めず、そのタブにだけ注入して始める (activeTab)
  await expect(popup.locator('#status')).toContainText(/No permission prompt|許可の確認はありません/);

  await popup.close();
  await page.close();
});

test('開始できなかったときは、Chromeの理由を出し、リロードを勧めない', async () => {
  // テストのpopupはツールバーから開いていないのでactiveTabが無く、注入は必ず失敗する。
  // 理由を捨てると、再読み込みで直るのかを利用者が判断できない (実際に誤った案内になった)
  const origin = 'https://denied.example.test';
  const page = await context.newPage();
  await page.route(`${origin}/**`, (route) =>
    route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!DOCTYPE html><body>x</body>' }),
  );
  await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' });

  const popup = await openPopupFor({ id: await lastTabId(), url: `${origin}/` });
  await expect(popup.locator('#inspect')).toBeEnabled();
  await popup.locator('#inspect').click();
  const status = popup.locator('#status');
  await expect(status).toHaveAttribute('data-mark', '–');
  // Chromeの英語の理由がそのまま入る (文言の言語はどちらでもよい)
  await expect(status).toContainText(/Chrome(の理由| said): .*(permission|access)/i);
  await expect(status).not.toContainText(/リロード|Reload/);
  await expect(page.locator('domdom-inspector-overlay')).toHaveCount(0);

  await popup.close();
  await page.close();
});

test('使い方の本文は、ボタンの文言と同じ言語で出る', async () => {
  // ブラウザの表示言語 (getUILanguage) と、Chromeが選んだ文言の言語は食い違うことがある。
  // 使い方だけ別の言語で出ないことを、見えている文字から確かめる
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  const label = (await popup.locator('#inspect').textContent()) ?? '';
  const visible = popup.locator('[data-help]:not([hidden])');
  await expect(visible).toHaveCount(1);
  const shown = await visible.getAttribute('data-help');
  expect(shown).toBe(/[ぁ-んァ-ン一-龯]/.test(label) ? 'ja' : 'en');
  await popup.close();
});

test('表示言語を切り替えると、popupとそのタブのオーバーレイが同じ言語になり、開き直しても続く', async () => {
  // 確かめるための一時的な切り替え。保存はせず、タブのcontent scriptが覚えている
  const origin = 'http://localhost:9913';
  const page = await context.newPage();
  // オーバーレイは閉じたshadow rootなので、中を読むために開いたものを退避する
  await page.addInitScript(() => {
    const orig = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (init) {
      const root = orig.call(this, { ...init, mode: 'open' });
      (this as Element & { __openRoot?: ShadowRoot }).__openRoot = root;
      return root;
    };
  });
  await page.route(`${origin}/**`, (route) =>
    route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!DOCTYPE html><body><p id="t">x</p></body>' }),
  );
  await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' });
  const tab = { id: await lastTabId(), url: `${origin}/` };
  const overlayText = () =>
    page.evaluate(() => {
      const host = document.querySelector('domdom-inspector-overlay') as (Element & { __openRoot?: ShadowRoot }) | null;
      return host?.__openRoot?.textContent ?? '';
    });

  for (const [lang, label, pill, offToast] of [
    ['en', 'Inspect this page', 'Esc to exit', 'Inspect OFF'],
    ['ja', 'このページを検査', 'インスペクト中', 'インスペクト OFF'],
  ] as const) {
    const popup = await openPopupFor(tab);
    await popup.locator(`input[name="lang"][value="${lang}"]`).click();
    await expect(popup.locator('#inspect')).toContainText(label);
    await expect(popup.locator('html')).toHaveAttribute('lang', lang);
    await popup.locator('#inspect').click();
    await expect.poll(overlayText, { timeout: 3000 }).toContain(pill);
    await popup.close();
    // もう一度押して切る (次の言語で開始し直すため)
    const off = await openPopupFor(tab);
    await expect(off.locator(`input[name="lang"][value="${lang}"]`)).toBeChecked();
    await expect(off.locator('#inspect')).toContainText(label);
    await off.locator('#inspect').click();
    await expect.poll(overlayText, { timeout: 3000 }).toContain(offToast);
    await off.close();
  }

  // 検査中に言語を変えると、出ているピルもその場で描き直す
  const on = await openPopupFor(tab);
  await on.locator('input[name="lang"][value="en"]').click();
  await on.locator('#inspect').click();
  await expect.poll(overlayText, { timeout: 3000 }).toContain('Esc to exit');
  await on.close();
  const mid = await openPopupFor(tab);
  await mid.locator('input[name="lang"][value="ja"]').click();
  await expect.poll(overlayText, { timeout: 3000 }).toContain('インスペクト中');
  await mid.close();
  await page.close();
});

test('言語を選んだあとに読み込まれたiframeも、同じ言語で出る', async () => {
  // 選んだ言語はトップフレームのbridgeだけが覚えている。後から入る子フレームは
  // backgroundを通して問い合わせ、同じ言語にそろえる
  const origin = 'http://localhost:9914';
  const page = await context.newPage();
  await page.addInitScript(() => {
    const orig = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (init) {
      const root = orig.call(this, { ...init, mode: 'open' });
      (this as Element & { __openRoot?: ShadowRoot }).__openRoot = root;
      return root;
    };
  });
  await page.route(`${origin}/**`, (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: route.request().url().endsWith('/child')
        ? '<!DOCTYPE html><body style="margin:0"><div id="c" style="width:200px;height:60px;background:#2e7d32">child</div></body>'
        : '<!DOCTYPE html><body style="margin:0"><p>top</p></body>',
    }),
  );
  await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' });
  const tab = { id: await lastTabId(), url: `${origin}/` };

  // 実行するChromeの言語と違う方を選ぶ (macOSの日本語環境でも、英語のCIでも差が出る)
  const probe = await openPopupFor(tab);
  const chromeIsJa = /[ぁ-ん]/.test((await probe.locator('#inspect').textContent()) ?? '');
  await probe.close();
  const [lang, hint] = chromeIsJa ? ['en', 'Click to pin'] : ['ja', 'クリックで固定'];
  const popup = await openPopupFor(tab);
  await popup.locator(`input[name="lang"][value="${lang}"]`).click();
  await popup.close();

  // 言語を選んだあとにiframeを足す
  await page.evaluate(() => {
    const f = document.createElement('iframe');
    f.src = '/child';
    f.style.cssText = 'width:400px;height:200px;border:0';
    document.body.append(f);
  });
  const child = page.frameLocator('iframe');
  await child.locator('#c').waitFor();
  const frame = page.frames().find((f) => f.url().endsWith('/child'))!;
  await frame.waitForFunction(() => !!(window as unknown as { __DOMDOM_INSPECTOR_LOADED__?: unknown }).__DOMDOM_INSPECTOR_LOADED__);
  // popupを通さずに始める (popupから始めると全フレームへ言語を送り直すので、引き継ぎを確かめられない)。
  // トップで入れた状態はbackgroundが全フレームへ配る
  await page.evaluate(() => window.postMessage({ source: 'domdom-inspector-bridge-2', type: 'toggle' }, '*'));
  const badgeHint = () =>
    frame.evaluate(() => {
      const host = document.querySelector('domdom-inspector-overlay') as (Element & { __openRoot?: ShadowRoot }) | null;
      return host?.__openRoot?.querySelector('.badge .hint')?.textContent ?? '';
    });
  await expect
    .poll(async () => {
      await child.locator('#c').hover({ position: { x: 10, y: 10 } });
      await child.locator('#c').hover({ position: { x: 20, y: 20 } });
      return badgeHint();
    }, { timeout: 5000 })
    .toContain(hint);
  await page.close();
});

