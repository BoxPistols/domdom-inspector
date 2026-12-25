import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, test, type BrowserContext, type Page, type Worker } from '@playwright/test';

/**
 * ページを再読み込みしなくても検査が始まること。
 *
 * 許可ダイアログはPlaywrightから押せないので、ビルドを写してhost_permissionsを足し、
 * 「すべてのサイトで使う」をオンにした状態を作る。オンにする前から開いていたタブは、
 * 登録を外してからページを開いて再現する。
 *
 * 事前条件: `pnpm build` 済みで .output/chrome-mv3 が存在すること。
 */

const EXT_PATH = join(import.meta.dirname, '..', '.output', 'chrome-mv3');

type Ev = { dispatch(...args: unknown[]): void };
type Api = {
  chrome: {
    tabs: { query(q: object): Promise<{ id: number }[]>; sendMessage(id: number, m: object): Promise<unknown> };
    scripting: {
      executeScript(o: object): Promise<unknown>;
      getRegisteredContentScripts(): Promise<{ id: string }[]>;
      unregisterContentScripts(): Promise<void>;
    };
    commands: { onCommand: Ev };
    contextMenus: { onClicked: Ev };
    permissions: { onAdded: Ev };
  };
};

let context: BrowserContext;
let sw: Worker;

test.beforeAll(async () => {
  const ext = mkdtempSync(join(tmpdir(), 'ext-noreload-'));
  cpSync(EXT_PATH, ext, { recursive: true });
  const file = join(ext, 'manifest.json');
  const manifest = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify({ ...manifest, host_permissions: ['*://*/*'] }));
  context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'ext-noreload-prof-')), {
    channel: 'chromium',
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  sw = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  await expect.poll(registered).toBe(2);
});

test.afterAll(async () => {
  await context.close();
});

const registered = () =>
  sw.evaluate(
    async () => (await (globalThis as unknown as Api).chrome.scripting.getRegisteredContentScripts()).length,
  );

/** content scriptが入っていないタブを開く */
async function openStale(host: string): Promise<{ page: Page; tabId: number }> {
  await sw.evaluate(() => (globalThis as unknown as Api).chrome.scripting.unregisterContentScripts());
  const page = await context.newPage();
  await page.route(`https://${host}/**`, (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: '<!DOCTYPE html><body><p id="t" style="padding:13px">x</p></body>',
    }),
  );
  await page.goto(`https://${host}/`);
  expect(await page.evaluate(() => '__DOMDOM_INSPECTOR_LOADED__' in window)).toBe(false);
  const tabId = await sw.evaluate(
    async () => (await (globalThis as unknown as Api).chrome.tabs.query({})).at(-1)!.id,
  );
  return { page, tabId };
}

const press = (tabId: number) =>
  sw.evaluate(
    (id) => (globalThis as unknown as Api).chrome.commands.onCommand.dispatch('toggle-inspect', { id }),
    tabId,
  );

const inject = (tabId: number, files: string[], world = 'ISOLATED') =>
  sw.evaluate(
    (a) =>
      (globalThis as unknown as Api).chrome.scripting.executeScript({
        target: { tabId: a.tabId },
        files: a.files,
        world: a.world,
      }),
    { tabId, files, world },
  );

test('許可が増えたら、開いていたタブにもその場で入る', async () => {
  const { page } = await openStale('granted.example.test');
  await sw.evaluate(() => (globalThis as unknown as Api).chrome.permissions.onAdded.dispatch({}));
  await page.waitForFunction(() => '__DOMDOM_INSPECTOR_LOADED__' in window, undefined, { timeout: 5000 });
  // 入れるだけで、検査は始めない
  await expect(page.locator('domdom-inspector-overlay')).toHaveCount(0);
  await page.close();
});

test('入っていないタブでも、最初の右クリックで検査が始まる', async () => {
  const { page, tabId } = await openStale('menu.example.test');
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        const frame = document.createElement('iframe');
        frame.onload = resolve;
        frame.src = '/child';
        document.body.append(frame);
      }),
  );
  await page.click('#t', { button: 'right' });
  await sw.evaluate(
    (id) =>
      (globalThis as unknown as Api).chrome.contextMenus.onClicked.dispatch(
        { menuItemId: 'inspect-at-context', frameId: 0 },
        { id },
      ),
    tabId,
  );
  await expect(page.locator('domdom-inspector-overlay')).toBeAttached({ timeout: 5000 });
  // 右クリックしたのがトップでも、iframeの中まで検査が始まる
  const child = page.frameLocator('iframe');
  await child.locator('#t').hover();
  await expect(child.locator('domdom-inspector-overlay')).toBeAttached({ timeout: 5000 });
  await page.close();
});

test('未許可のサイトで言語を選んだ後でも、ショートカットで検査が始まる', async () => {
  const { page, tabId } = await openStale('lang.example.test');
  const popup = await context.newPage();
  await popup.addInitScript(
    (tab) => {
      const { chrome } = globalThis as unknown as Api;
      chrome.tabs.query = async () => [tab];
      // 注入は通したまま、popupからは未許可のサイトに見せる
      (chrome.permissions as unknown as { contains: unknown }).contains = async () => false;
    },
    { id: tabId, url: 'https://lang.example.test/' },
  );
  await popup.goto(`chrome-extension://${new URL(sw.url()).host}/popup.html`);
  await expect(popup.locator('#inspect')).toBeEnabled();
  await popup.locator('input[name="lang"][value="en"]').check({ force: true });
  await page.waitForFunction(() => '__DOMDOM_INSPECTOR_LOADED__' in window, undefined, { timeout: 5000 });
  await expect(page.locator('domdom-inspector-overlay')).toHaveCount(0);
  await press(tabId);
  await expect(page.locator('domdom-inspector-overlay')).toHaveCount(1);
  await popup.close();
  await page.close();
});

test('SWが起き直しても、登録が消える瞬間が無い', async () => {
  await sw.evaluate(() => (globalThis as unknown as Api).chrome.permissions.onAdded.dispatch({}));
  await expect.poll(registered).toBe(2);
  const lowest = await sw.evaluate(async () => {
    const { chrome } = globalThis as unknown as Api;
    let min = Infinity;
    chrome.permissions.onAdded.dispatch({});
    const end = performance.now() + 500;
    while (performance.now() < end) {
      min = Math.min(min, (await chrome.scripting.getRegisteredContentScripts()).length);
    }
    return min;
  });
  expect(lowest).toBe(2);
});

test('0.7.11以前が残ったタブで、新しいほうだけが動く', async () => {
  for (const wasOn of [false, true]) {
    const { page, tabId } = await openStale(`legacy-${wasOn}.example.test`);
    // 0.7.11のうち、引き継ぎに関わる部分だけの代役 (旗と、当時の合図を受けるリスナー)
    await page.evaluate((on) => {
      (window as unknown as Record<string, unknown>).__DOMDOM_INSPECTOR_LOADED__ = true;
      const host = document.createElement('domdom-inspector-overlay');
      const w = window as unknown as { legacyOn: boolean };
      const set = (v: boolean) => {
        w.legacyOn = v;
        if (v) document.documentElement.append(host);
      };
      window.addEventListener('message', (e) => {
        if (e.data?.source !== 'domdom-inspector-bridge') return;
        if (e.data.type === 'toggle') set(!w.legacyOn);
        if (e.data.type === 'inspect-on') set(true);
        if (e.data.type === 'inspect-off') set(false);
      });
      set(on);
    }, wasOn);
    await press(tabId);
    await page.waitForFunction(
      () => typeof (window as unknown as Record<string, unknown>).__DOMDOM_INSPECTOR_LOADED__ === 'object',
    );
    await expect(page.locator('domdom-inspector-overlay')).toHaveCount(1);
    await page.waitForTimeout(300);
    await expect(page.locator('domdom-inspector-overlay')).toHaveCount(1);
    expect(await page.evaluate(() => (window as unknown as { legacyOn: boolean }).legacyOn)).toBe(false);
    await page.close();
  }
});

test('引き継いだ後のバージョンどうしでも、前のほうが終わって1つだけ動く', async () => {
  const { page, tabId } = await openStale('handover.example.test');
  await press(tabId);
  await expect(page.locator('domdom-inspector-overlay')).toHaveCount(1);
  await page.evaluate(() => {
    (window as unknown as { __DOMDOM_INSPECTOR_LOADED__: { version: string } }).__DOMDOM_INSPECTOR_LOADED__.version =
      '0.0.0';
  });
  await inject(tabId, ['/content-scripts/inspector.js'], 'MAIN');
  // 前のほうが検査ごと終わる。残っていれば、次の操作でoverlayが2つになる
  await expect(page.locator('domdom-inspector-overlay')).toHaveCount(0);
  await press(tabId);
  await expect(page.locator('domdom-inspector-overlay')).toHaveCount(1);
  await page.waitForTimeout(300);
  await expect(page.locator('domdom-inspector-overlay')).toHaveCount(1);
  await page.close();
});
