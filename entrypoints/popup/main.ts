// popupは入口だけを持つ: 対象ページの状態 / 検査の開始 / カバレッジのパネル / 全サイトの許可。
// 設定項目は置かない (表示設定は issue #12、トークン貼り付けは issue #13)。

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
type MsgKey = Parameters<typeof browser.i18n.getMessage>[0];
const msg = (key: MsgKey) => browser.i18n.getMessage(key) || '';

const ALL_ORIGINS = { origins: ['*://*/*'] };
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

const hostEl = $('host');
const statusEl = $('status');
const inspectBtn = $<HTMLButtonElement>('inspect');
const panelBtn = $<HTMLButtonElement>('openPanel');
const allSitesEl = $<HTMLInputElement>('allSites');

/**
 * 主ボタンが押されたときに行うこと。**表示時に決めておく** — `permissions.request` は
 * ユーザー操作の直後 (awaitを挟まず) に呼ぶ必要があり、押されてから調べると失効する。
 *   toggle: content scriptが入っている前提で切り替える (localhost / 許可済み)
 *   grant:  このサイトの許可を求めてから注入して始める
 *   inject: 登録できないタブ (blob: / URLを返さないタブ) へその場で注入する
 *   none:   検査できない
 */
type Action = 'toggle' | 'grant' | 'inject' | 'none';
let action: Action = 'none';
let siteOrigin: string | null = null;
let siteTabId: number | null = null;
let allSitesGranted = false;

function applyI18n() {
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    const text = msg(el.dataset.i18n as MsgKey);
    if (text) el.textContent = text;
  }
  // 使い方の言語は、Chromeが実際に選んだ文言の言語に合わせる。getUILanguage() は
  // ブラウザの表示言語で、文言の選択と食い違うことがある (文言は日本語・使い方は英語になった)
  const ja = msg('helpLocale') === 'ja';
  for (const el of document.querySelectorAll<HTMLElement>('[data-help]')) {
    el.hidden = el.dataset.help !== (ja ? 'ja' : 'en');
  }
  document.documentElement.lang = ja ? 'ja' : 'en';
}

/** 状態の文言。記号は色に頼らず状態を区別するためのもの (●使える / ○確認が要る / –不可) */
function setStatus(mark: '●' | '○' | '–', key: MsgKey) {
  statusEl.dataset.mark = mark;
  statusEl.textContent = msg(key);
}

/** content scriptを現在のタブへその場で注入する (登録は以後のロードにしか効かないため) */
async function inject(tabId: number, allFrames: boolean) {
  // filesは先頭スラッシュが必須
  await browser.scripting.executeScript({
    target: { tabId, allFrames },
    files: ['/content-scripts/bridge.js'],
  });
  await browser.scripting.executeScript({
    target: { tabId, allFrames },
    files: ['/content-scripts/inspector.js'],
    world: 'MAIN',
  });
}

function registration(id: string, pattern: string) {
  const common = {
    matches: [pattern],
    runAt: 'document_start' as const,
    allFrames: true,
    matchOriginAsFallback: true,
  };
  return [
    { ...common, id: `${id}_bridge`, js: ['content-scripts/bridge.js'] },
    { ...common, id: `${id}_inspector`, js: ['content-scripts/inspector.js'], world: 'MAIN' as const },
  ];
}

/** 次回以降のロード用に登録する。登録済みのidは失敗するが、目的は達しているので無視する */
async function register(id: string, pattern: string) {
  await browser.scripting.registerContentScripts(registration(id, pattern)).catch(() => {});
}

/** 注入してから検査を冪等にONにする。失敗したら理由を出してpopupを閉じない */
async function injectAndStart(tabId: number, allFrames = true) {
  try {
    await inject(tabId, allFrames);
  } catch {
    setStatus('–', 'injectError');
    return;
  }
  // inspect-on は既にONなら何もしない。ページ側のトーストが開始の合図になる
  browser.tabs.sendMessage(tabId, { type: 'inspect-on' }).catch(() => {});
  window.close();
}

/**
 * 許可済みのページで切り替える。**トグルはトップフレームだけに送る** (issue #14):
 * 全フレームに送ると各フレームが独立に反転する。結果の状態はbackgroundが全フレームへ配る。
 *
 * 送信に失敗するのは、許可や拡張の更新より前から開いていたタブ (content scriptが居ない)。
 * 以前はここで黙って閉じていたため、押しても何も起きなかった。注入して始める。
 */
async function toggleInspect(tabId: number) {
  try {
    await browser.tabs.sendMessage(tabId, { type: 'toggle-inspect' }, { frameId: 0 });
    window.close();
  } catch {
    await injectAndStart(tabId);
  }
}

async function grantAndStart(tabId: number, origin: string) {
  const pattern = `${origin}/*`;
  let granted = false;
  try {
    // awaitを挟まずに呼ぶ (ユーザー操作のコンテキストを保つ)
    granted = await browser.permissions.request({ origins: [pattern] });
  } catch {
    setStatus('–', 'permError');
    return;
  }
  if (!granted) {
    setStatus('○', 'permDenied');
    return;
  }
  // idの規則は background.ts の restoreRegistrations と揃える
  await register(`dyn_${origin.replace(/[^a-z0-9]/gi, '_')}`, pattern);
  await injectAndStart(tabId);
}

inspectBtn.addEventListener('click', () => {
  if (siteTabId === null) return;
  if (action === 'toggle') void toggleInspect(siteTabId);
  else if (action === 'grant' && siteOrigin) void grantAndStart(siteTabId, siteOrigin);
  else if (action === 'inject') void injectAndStart(siteTabId);
});

/**
 * カバレッジのパネルを開く (issue #10)。**awaitを挟まずに `sidePanel.open()` を呼ぶ** —
 * `permissions.request` と同じで、awaitを跨ぐとユーザー操作が失効して無言で拒否される。
 */
panelBtn.addEventListener('click', () => {
  const fail = () => setStatus('–', 'panelOpenFailed');
  if (siteTabId === null) {
    fail();
    return;
  }
  void browser.sidePanel.open({ tabId: siteTabId }).catch(fail);
});

/** 対象タブを調べ、主ボタンの動作と状態の文言を決める */
async function detect() {
  action = 'none';
  siteOrigin = null;
  let unknownUrl = false;
  let blob = false;
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    siteTabId = tab?.id ?? null;
    // Chromeはblob:のトップレベルタブなどでurlを返さないことがある。
    // 「URL不明」であって「http/httpsでない」とは限らない
    const raw = tab?.url || tab?.pendingUrl || '';
    unknownUrl = !raw && siteTabId !== null;
    let url = raw ? new URL(raw) : null;
    if (url?.protocol === 'blob:') {
      // blob:https://origin/uuid → pathnameが生成元のURL
      blob = true;
      url = new URL(url.pathname);
    }
    if (url && /^https?:$/.test(url.protocol)) siteOrigin = url.origin;
  } catch {
    siteOrigin = null;
  }

  hostEl.textContent = siteOrigin ? new URL(siteOrigin).host : '—';

  if (siteTabId === null || (!siteOrigin && !unknownUrl)) {
    setStatus('–', 'modeNotInspectable');
  } else if (blob || unknownUrl) {
    // content scriptを登録できないタブ。全サイトの許可があるときだけ注入を試せる
    if (allSitesGranted) {
      action = 'inject';
      setStatus('○', 'siteUnknownUrl');
    } else {
      setStatus('–', 'siteBlobNeedsAllSites');
    }
  } else if (siteOrigin) {
    let granted = allSitesGranted || LOCAL_ORIGIN.test(siteOrigin);
    if (!granted) {
      granted = await browser.permissions
        .contains({ origins: [`${siteOrigin}/*`] })
        .catch(() => false);
    }
    action = granted ? 'toggle' : 'grant';
    setStatus(granted ? '●' : '○', granted ? 'popupReady' : 'popupNeedsGrant');
  }

  inspectBtn.disabled = action === 'none';
  // 計測できないページでパネルだけ開いても、開いた先で「読めません」と言うことになる。
  // 注入で検査するタブ (全サイト許可済みの blob: など) は、注入後にパネルから計測できる
  panelBtn.disabled = action !== 'toggle' && action !== 'inject';
}

async function refreshAllSites() {
  allSitesGranted = await browser.permissions.contains(ALL_ORIGINS).catch(() => false);
  allSitesEl.checked = allSitesGranted;
}

// 全サイトの許可。スイッチの状態は実際の許可から引き直す (拒否されたら元に戻る)
allSitesEl.addEventListener('change', () => {
  void (async () => {
    if (!allSitesEl.checked) {
      await browser.scripting
        .unregisterContentScripts({ ids: ['all_bridge', 'all_inspector'] })
        .catch(() => {});
      await browser.permissions.remove(ALL_ORIGINS).catch(() => {});
    } else {
      let ok = false;
      try {
        // awaitを挟まずに呼ぶ (ユーザー操作のコンテキストを保つ)
        ok = await browser.permissions.request(ALL_ORIGINS);
      } catch {
        setStatus('–', 'permError');
      }
      if (ok) await register('all', '*://*/*');
    }
    await refreshAllSites();
    await detect();
  })();
});

// ショートカットの変更はChromeのページに委ねる (拡張から書き換えるAPIが無い)
$('configureShortcuts').addEventListener('click', () => {
  void browser.tabs.create({ url: 'chrome://extensions/shortcuts' });
  window.close();
});

applyI18n();
$('version').textContent = `v${browser.runtime.getManifest().version}`;
// 実際に割り当てられているキーを出す (MacとWindowsで表記が違い、未割り当てのこともある)
void browser.commands.getAll().then((cmds) => {
  $('shortcut').textContent = cmds.find((c) => c.name === 'toggle-inspect')?.shortcut ?? '';
});
void refreshAllSites().then(detect);
