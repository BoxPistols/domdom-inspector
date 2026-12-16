// popupは入口だけを持つ: 対象ページの状態 / 検査の開始 / 全サイトの許可。
// 設定項目は置かない (表示設定は issue #12、トークン貼り付けは issue #13)。

import { isUiLang, messageIn, uiStringsIn, type UiLang } from '../../src/localeStrings';
import { isMacPlatform } from '../../src/platformKeys';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
type MsgKey = Parameters<typeof browser.i18n.getMessage>[0];

/**
 * 表示言語。'auto' はChromeの言語に従う。確かめるために一時的に変えるもので保存しない。
 * popupを開き直したときは、対象タブのcontent scriptが覚えている言語を問い合わせて合わせる
 */
let uiLang: UiLang | 'auto' = 'auto';
const msg = (key: MsgKey) =>
  (uiLang === 'auto' ? browser.i18n.getMessage(key) : messageIn(uiLang, key)) || '';

const ALL_ORIGINS = { origins: ['*://*/*'] };
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

const hostEl = $('host');
const statusEl = $('status');
const inspectBtn = $<HTMLButtonElement>('inspect');
const allSitesEl = $<HTMLInputElement>('allSites');

/**
 * 主ボタンが押されたときに行うこと。**表示時に決めておく** — `permissions.request` は
 * ユーザー操作の直後 (awaitを挟まず) に呼ぶ必要があり、押されてから調べると失効する。
 *   toggle: content scriptが入っている前提で切り替える (localhost / 許可済み)
 *   inject: content scriptが居ないタブへ、その場で注入して始める (activeTab)
 *   none:   検査できない
 */
type Action = 'toggle' | 'inject' | 'none';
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
  for (const radio of document.querySelectorAll<HTMLInputElement>('input[name="lang"]')) {
    radio.checked = radio.value === uiLang;
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-help]')) {
    el.hidden = el.dataset.help !== (ja ? 'ja' : 'en');
  }
  document.documentElement.lang = ja ? 'ja' : 'en';
}

/** 状態の文言。記号は色に頼らず状態を区別するためのもの (●使える / ○確認が要る / –不可) */
let lastStatus: [mark: '●' | '○' | '–', key: MsgKey, reason: string] | null = null;
function setStatus(mark: '●' | '○' | '–', key: MsgKey, reason = '') {
  lastStatus = [mark, key, reason];
  statusEl.dataset.mark = mark;
  statusEl.textContent = msg(key).replace('{reason}', reason);
}

/**
 * 注入に失敗したときの文言。Chromeの理由をそのまま添える。理由を捨てると、
 * 再読み込みで直るのか直らないのかを利用者が判断できない。管理者のポリシー
 * (ExtensionSettingsのruntime_blocked_hosts) は拡張から変えられないので、それと分かる文言にする
 */
function showInjectError(e: unknown) {
  const reason = e instanceof Error ? e.message : String(e);
  if (/policy/i.test(reason)) setStatus('–', 'injectBlockedByPolicy');
  else setStatus('–', 'injectError', reason);
}

/** content scriptを現在のタブへその場で注入する (登録は以後のロードにしか効かないため) */
async function inject(tabId: number, allFrames: boolean) {
  try {
    await injectInto({ tabId, allFrames });
  } catch (e) {
    // activeTabで注入するとき、別オリジンのiframeには権限が無い。トップフレームだけで入れ直す
    if (!allFrames) throw e;
    await injectInto({ tabId, frameIds: [0] });
  }
}

async function injectInto(target: Parameters<typeof browser.scripting.executeScript>[0]['target']) {
  // filesは先頭スラッシュが必須
  await browser.scripting.executeScript({ target, files: ['/content-scripts/bridge.js'] });
  await browser.scripting.executeScript({
    target,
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
  } catch (e) {
    showInjectError(e);
    return;
  }
  sendLang(tabId);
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
    sendLang(tabId);
    await browser.tabs.sendMessage(tabId, { type: 'toggle-inspect' }, { frameId: 0 });
    window.close();
  } catch {
    await injectAndStart(tabId);
  }
}

inspectBtn.addEventListener('click', () => {
  if (siteTabId === null) return;
  if (action === 'toggle') void toggleInspect(siteTabId);
  else if (action === 'inject') void injectAndStart(siteTabId);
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
    // 未許可のサイトでも、popupを開いた時点でChromeがこのタブにだけ一時的な権限
    // (activeTab) を与えるので、許可を求めずにその場で注入できる。以前は許可ダイアログを
    // 出していたが、ダイアログが出るとpopupが閉じて以降の処理が止まり、許可だけ残って
    // 何も始まらなかった
    action = granted ? 'toggle' : 'inject';
    setStatus(granted ? '●' : '○', granted ? 'popupReady' : 'popupThisTabOnly');
  }

  inspectBtn.disabled = action === 'none';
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

/**
 * 選んだ表示言語をタブの全フレームのcontent scriptへ渡す。'auto' のときは何も送らない:
 * 送らなければbridgeはChromeの言語の文言を使う。'auto' へ戻したときだけ null を送って解除する
 */
let langChanged = false;
function sendLang(tabId: number) {
  if (uiLang === 'auto' && !langChanged) return;
  const message =
    uiLang === 'auto'
      ? { type: 'set-lang', lang: null }
      : { type: 'set-lang', lang: uiLang, strings: uiStringsIn(uiLang) };
  browser.tabs.sendMessage(tabId, message).catch(async () => {
    // content scriptが居ないタブ (未許可のサイト)。選んだ言語を覚えさせるため、bridgeだけを
    // 先に入れてから送り直す。入れないと、popupを閉じた時点で選択が消える。
    // bridgeはページに何も表示せず、検査を始めたときは二重注入のガードで入れ直されない
    if (action !== 'inject' || uiLang === 'auto') return;
    try {
      await injectBridge(tabId);
      await browser.tabs.sendMessage(tabId, message);
    } catch {
      // 注入できないページ。検査を始めるときに、注入してから送り直す
    }
  });
}

async function injectBridge(tabId: number) {
  const files = ['/content-scripts/bridge.js' as const];
  try {
    await browser.scripting.executeScript({ target: { tabId, allFrames: true }, files });
  } catch {
    // activeTabでは別オリジンのiframeに権限が無い。トップフレームだけで入れ直す
    await browser.scripting.executeScript({ target: { tabId, frameIds: [0] }, files });
  }
}

for (const radio of document.querySelectorAll<HTMLInputElement>('input[name="lang"]')) {
  radio.addEventListener('change', () => {
    const value = radio.value;
    uiLang = isUiLang(value) ? value : 'auto';
    langChanged = true;
    // 文言だけを描き直す。detect() をやり直すと、その間は主ボタンが押しても動かなくなる
    applyI18n();
    if (lastStatus) setStatus(...lastStatus);
    if (siteTabId !== null) sendLang(siteTabId);
  });
}

/** タブ側が覚えている表示言語に合わせる。content scriptが居なければChromeの言語のまま */
async function restoreLang() {
  if (siteTabId === null) return;
  const res = (await browser.tabs
    .sendMessage(siteTabId, { type: 'get-lang' }, { frameId: 0 })
    .catch(() => null)) as { lang?: unknown } | null;
  // 問い合わせの間に利用者が選んでいたら、そちらを優先してタブへ送る
  if (langChanged) {
    sendLang(siteTabId);
    return;
  }
  if (!isUiLang(res?.lang)) return;
  uiLang = res.lang;
  applyI18n();
  if (lastStatus) setStatus(...lastStatus);
}

// 詳しい説明はREADMEに置く。表示中の言語のREADMEを開く
$('readme').addEventListener('click', () => {
  const file = msg('helpLocale') === 'ja' ? 'README.md' : 'README.en.md';
  void browser.tabs.create({ url: `https://github.com/BoxPistols/domdom-inspector/blob/main/${file}` });
  window.close();
});

// ショートカットの変更はChromeのページに委ねる (拡張から書き換えるAPIが無い)
$('configureShortcuts').addEventListener('click', () => {
  void browser.tabs.create({ url: 'chrome://extensions/shortcuts' });
  window.close();
});

applyI18n();
// MacのキーボードにAltの刻印は無いので、使い方のキーの表記をOptionにする
if (isMacPlatform(navigator)) {
  for (const el of document.querySelectorAll<HTMLElement>('[data-alt-key]')) el.textContent = 'Option';
}
$('version').textContent = `v${browser.runtime.getManifest().version}`;
// 実際に割り当てられているキーを出す (MacとWindowsで表記が違い、未割り当てのこともある)
void browser.commands.getAll().then((cmds) => {
  $('shortcut').textContent = cmds.find((c) => c.name === 'toggle-inspect')?.shortcut ?? '';
});
void refreshAllSites().then(detect).then(restoreLang);
