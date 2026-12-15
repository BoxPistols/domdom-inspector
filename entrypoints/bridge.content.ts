import { watchDocumentReplaced } from '../src/documentReplaced';
import { DEV_MATCHES } from '../src/matches';
import {
  BRIDGE_SOURCE,
  DEFAULT_STRINGS,
  PAGE_SOURCE,
  type UiStrings,
} from '../src/types';

/**
 * ISOLATED world ブリッジ: background からのトグル指示を postMessage で MAIN world に
 * 中継する。MAIN world は browser.i18n を使えないため、
 * ロケール解決済みの UI 文字列もここで作って渡す。
 */
export default defineContentScript({
  matches: DEV_MATCHES,
  runAt: 'document_start',
  // FR-13 PoC: 子フレーム (srcdoc/blob/data) にも bridge を注入 (inspector と対で必要)
  allFrames: true,
  matchOriginAsFallback: true,
  main() {
    // 静的登録 + 動的登録 + executeScript の二重実行を防ぐガード。
    // **「生きている」ことまで見る。** 拡張を再読み込み/更新すると、既に開いていた
    // タブにこの content script が孤児として残る。旗だけ見て早期 return すると、
    // 新しく注入された側が黙って降りて**そのタブは再読み込みするまで直らない**
    const w = window as unknown as { __MUI_BRIDGE_LOADED__?: () => boolean };
    if (w.__MUI_BRIDGE_LOADED__?.()) return;

    /**
     * 拡張コンテキストが生きているか。無効化された content script では
     * `browser.runtime.id` が undefined になり、以後の `browser.*` は
     * **同期的に「Extension context invalidated」を throw する**
     * (Promise を返さないので `.catch()` では拾えない)。
     */
    const alive = (): boolean => {
      try {
        return !!browser.runtime?.id;
      } catch {
        return false;
      }
    };
    w.__MUI_BRIDGE_LOADED__ = alive;

    /**
     * 拡張 API 呼び出しの共通ラッパ。無効化されたら**自分を畳む**:
     * 旗を落として次の注入に道を譲り、window のリスナも外す。
     * 黙って例外を出し続けると、利用者のページのコンソールを汚し続ける。
     */
    let retired = false;
    const retire = () => {
      if (retired) return;
      retired = true;
      if (w.__MUI_BRIDGE_LOADED__ === alive) delete w.__MUI_BRIDGE_LOADED__;
      window.removeEventListener('message', onPageMessage);
    };
    const safe = <T>(fn: () => T): T | undefined => {
      if (retired) return undefined;
      if (!alive()) {
        retire();
        return undefined;
      }
      try {
        return fn();
      } catch {
        // 呼び出し中に無効化された (alive() の直後に更新が入るレース)
        if (!alive()) retire();
        return undefined;
      }
    };

    // **辞書の中継は行わない** (issue #13 / #16)。貼り付け UI が無いので書き込む側が存在せず、
    // かつ MAIN world はページと同一信頼境界なので、受信経路を開けておくと**ページ自身が
    // 辞書を注入して「一致」表示を偽装できる**。MAIN world 側の 'tokens' 受信も閉じた
    // (e2e はテスト用の経路ではなく、実供給元と同じ MUI テーマ自動検出で照合を検証する)。

    // popupで表示言語を一時的に変えたときの文言。保存せず、このタブを読み込み直すと消える。
    // MAIN worldが後から 'ready' を送ってきたとき (注入の直後) にも同じ文言を渡すため覚えておく
    let override: { lang: string; strings: UiStrings } | null = null;

    // UiStrings の各キーを _locales から解決 (欠落時は英語既定にフォールバック)
    const pushStrings = () => {
      const resolved = override?.strings ?? safe(() => {
        const out = {} as UiStrings;
        for (const key of Object.keys(DEFAULT_STRINGS) as (keyof UiStrings)[]) {
          out[key] = browser.i18n.getMessage(key) || DEFAULT_STRINGS[key];
        }
        return out;
      });
      if (!resolved) return;
      window.postMessage(
        { source: BRIDGE_SOURCE, type: 'i18n', payload: resolved },
        '*',
      );
    };

    // MAIN world 側がリスナ登録を終えた合図。executeScript による即時注入では
    // bridge → inspector の順で別々に注入されるため、下の初回 push は
    // **inspector のリスナ登録より前に飛ぶ**。同期の pushStrings は確実に失われ、
    // そのタブの overlay 文言が既定の英語で固定されていた (決定論的な取りこぼし)。
    function onPageMessage(event: MessageEvent) {
      if (event.source !== window) return;
      const d = event.data;
      if (!d || d.source !== PAGE_SOURCE) return;
      if (d.type === 'ready') {
        pushStrings();
        return;
      }
      // MAIN world でモードの ON/OFF が変わった → **同じタブの全フレームへ配る**よう
      // background に依頼する (issue #14)。ページが偽装しても起きるのは
      // 「そのタブのインスペクトモードが入る/切れる」だけで、ページ外への作用はない。
      if (d.type === 'inspect-state' && typeof d.on === 'boolean') {
        // sendMessage は無効化コンテキストでは**同期 throw** するので、
        // `.catch()` だけでは素通りする (実機でこれが uncaught になっていた)
        safe(() =>
          browser.runtime
            .sendMessage({ type: 'inspect-state', on: d.on })
            .catch(() => {
              // SW が落ちている / 応答が無い場合は諦める (次の操作で再送される)
            }),
        );
      }
    }
    window.addEventListener('message', onPageMessage);
    // `document.open()` で中身を書き直されると、window のリスナーが消える (issue #51)。
    // 消えると MAIN world の 'ready' や ON/OFF の知らせを受けられず、全フレームへ配れない
    watchDocumentReplaced(document, () => {
      if (retired) return;
      window.removeEventListener('message', onPageMessage);
      window.addEventListener('message', onPageMessage);
    });

    // 子フレームは後から読み込まれることがある。popupで選んだ表示言語はトップフレームの
    // bridgeが覚えているので、backgroundに頼んで問い合わせ、同じ言語にそろえる
    if (window !== window.top) {
      safe(() =>
        browser.runtime
          .sendMessage({ type: 'frame-lang' })
          .then((res: unknown) => {
            const next = res && typeof res === 'object' ? parseOverride(res) : null;
            if (!next || retired) return;
            override = next;
            pushStrings();
          })
          .catch(() => {
            // backgroundが応答しない。Chromeの言語のまま
          }),
      );
    }

    pushStrings();
    safe(() =>
      browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
        // 表示言語の切り替えはpopupからだけ受ける (送り元が拡張のページであること)
        if (message?.type === 'set-lang' && sender.id === browser.runtime.id && !sender.tab) {
          override = parseOverride(message);
          pushStrings();
        }
        if (message?.type === 'get-lang' && sender.id === browser.runtime.id && !sender.tab) {
          // 文言も返す: 後から読み込まれた子フレームのbridgeが、backgroundを通して同じ言語にそろえる
          sendResponse(override ?? { lang: null });
        }
        if (message?.type === 'toggle-inspect') {
          window.postMessage({ source: BRIDGE_SOURCE, type: 'toggle' }, '*');
        }
        // 冪等 ON / OFF (popup のサイト有効化直後 + フレーム間の状態同期)。
        // 既に同じ状態なら何もしない = 何度配っても位相が反転しない (issue #14)
        if (message?.type === 'inspect-on' || message?.type === 'inspect-off') {
          window.postMessage(
            { source: BRIDGE_SOURCE, type: message.type },
            '*',
          );
        }
        // 右クリックメニュー (background) → MAIN world。対象要素は MAIN world 側が
        // contextmenu イベントで控えているので、ここでは種別だけ渡す
        if (message?.type === 'inspect-at-context') {
          window.postMessage(
            { source: BRIDGE_SOURCE, type: message.type },
            '*',
          );
        }
        return false;
      }),
    );
  },
});

/**
 * popupから届いた表示言語の指定を確かめる。null は「Chromeの言語に戻す」。
 * 文言はDEFAULT_STRINGSの全キーが文字列でそろっているときだけ受け取る
 */
function parseOverride(message: { lang?: unknown; strings?: unknown }): {
  lang: string;
  strings: UiStrings;
} | null {
  const { lang, strings } = message;
  if (typeof lang !== 'string' || !strings || typeof strings !== 'object') return null;
  const src = strings as Record<string, unknown>;
  const out = {} as UiStrings;
  for (const key of Object.keys(DEFAULT_STRINGS) as (keyof UiStrings)[]) {
    if (typeof src[key] !== 'string') return null;
    out[key] = src[key];
  }
  return { lang, strings: out };
}
