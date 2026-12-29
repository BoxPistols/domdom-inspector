import { version as VERSION } from '../package.json';
import { watchDocumentReplaced } from '../src/documentReplaced';
import { installHook } from '../src/hook';
import { Inspector } from '../src/inspector';
import { findMuiTheme, findMuiThemeFromDom } from '../src/muiTheme';
import { Overlay } from '../src/overlay';
import { DEV_MATCHES } from '../src/matches';
import { readRootCssVarTokens } from '../src/cssVarTokens';
import { EMPTY_TOKEN_DICT, mergeTokenDicts, parseMuiTheme, remToPx, type TokenDict } from '../src/tokenDict';
import { BRIDGE_SOURCE, DEFAULT_SETTINGS, DEFAULT_STRINGS, LEGACY_BRIDGE_SOURCE, PAGE_SOURCE } from '../src/types';

/**
 * MAIN world / document_start: React 読み込み前に DevTools フックを確立し、
 * ブリッジ (ISOLATED) からの設定・トグル指示を受けてインスペクタを駆動する。
 */
export default defineContentScript({
  matches: DEV_MATCHES,
  runAt: 'document_start',
  world: 'MAIN',
  // FR-13 PoC: プレビュー等の子フレーム (srcdoc/blob/data 含む) にも注入する。
  // matchOriginAsFallback は生成元 origin でマッチ判定するため、非 opaque な
  // blob/srcdoc iframe を拾える (sandbox の opaque origin は対象外)。
  allFrames: true,
  matchOriginAsFallback: true,
  main() {
    // executeScriptによる即時注入と、登録済みスクリプトの二重実行を防ぐガード。
    // 拡張を更新しても、開いていたタブには前のバージョンが残る。旗だけ見て降りると、
    // タブを再読み込みするまで前のバージョンが動き続けるので、バージョンが違えば引き継ぐ
    type Loaded = { version: string; dispose: () => void };
    const w = window as unknown as { __DOMDOM_INSPECTOR_LOADED__?: true | Loaded };
    const previous = w.__DOMDOM_INSPECTOR_LOADED__;
    if (typeof previous === 'object' && previous.version === VERSION) return;
    if (previous) {
      if (typeof previous === 'object') previous.dispose();
      else {
        // 0.7.11以前は旗がtrueだけで、終了を頼む口が無い。当時の合図で検査を切る。
        // 以後の合図は識別子が違うので、前のバージョンには届かない
        window.dispatchEvent(
          new MessageEvent('message', {
            data: { source: LEGACY_BRIDGE_SOURCE, type: 'inspect-off' },
            source: window,
          }),
        );
      }
      document.querySelectorAll('domdom-inspector-overlay').forEach((host) => host.remove());
    }

    const hookState = installHook();
    // strings は 1 つの共有オブジェクト。bridge からの 'i18n' で in-place 更新すると
    // 参照を持つ全コンポーネントに反映される (英語を既定値として先に動作する)。
    const strings = { ...DEFAULT_STRINGS };
    const overlay = new Overlay(DEFAULT_SETTINGS, strings);

    /**
     * トップフレームか。iframe を持つページでは content script が全フレームに入るため、
     * **告知 (モードピル / ON・OFF トースト) はトップだけが出す** (issue #14)。
     * 参照比較なので cross-origin でも例外にならないが、念のため保険を置く。
     */
    let isTopFrame = true;
    try {
      isTopFrame = window.top === window;
    } catch {
      isTopFrame = false;
    }
    /**
     * ON/OFF が変わったら **同じタブの全フレームへ同じ状態を配る**よう background に依頼する。
     * これが無いと Esc / ピルの ✕ がそのフレームにしか効かず、iframe が ON のまま残って
     * **iframe 内のクリックが死んだまま**になる (さらにショートカットを押すと親子で位相が
     * 反転し、何度押しても両方 OFF にできない)。MAIN world は browser.* を使えないので
     * bridge に投げる。受け側の enableOnly/disableOnly は冪等なので配り直しても反転しない。
     */
    /** 配られた状態を適用している間は投げ返さない (フレーム数ぶんの無駄な往復を作らない) */
    let applyingRemoteState = false;
    const broadcastState = (enabled: boolean) => {
      if (applyingRemoteState) return;
      window.postMessage({ source: PAGE_SOURCE, type: 'inspect-state', on: enabled }, '*');
    };
    /** bridgeに今の状態を覚えさせる (ほかのフレームへは配らない) */
    const tellState = (on: boolean) => {
      window.postMessage({ source: PAGE_SOURCE, type: 'state', on }, '*');
    };
    /** 配られた状態の適用 (冪等)。適用中の onStateChange は上のフラグで抑止される */
    const applyRemoteState = (apply: () => void) => {
      applyingRemoteState = true;
      try {
        apply();
      } finally {
        applyingRemoteState = false;
      }
    };
    const inspector = new Inspector(hookState, overlay, strings, {
      announce: isTopFrame,
      onLiveChange: () => {
        refreshCssVars();
        remergeTokens();
        attemptThemeExtract();
      },
      onStateChange: (enabled) => {
        // OFF 中に発見して保留していたテーマ通知をここで出す (告知フレームのみ =
        // iframe の数だけ重複させない)。ON トーストより後に出すことで上書きされない
        if (enabled && isTopFrame && pendingThemeToast) {
          overlay.toast(pendingThemeToast);
          pendingThemeToast = null;
        }
        broadcastState(enabled);
      },
    });
    // v1 はデザイン計測 (inspect) のみ。コンポーネントツリー / レンダー可視化 / vitals は
    // 実装を温存したまま配線から外している (本番ビルドでは React が名前を minify するため
    // 原理的に判読不能で、dev でも React DevTools が優れるため)。復活は地雷3 の 4 点配線。

    // MUI テーマ自動取得 (FR-14 / issue #8) が v1 の辞書の供給元の 1 つ
    // (もう 1 つは :root の CSS 変数。下の attemptThemeExtract で合わせる)。
    // テーマは commit 後に throttle 付きで探し、内容が変わったとき (テーマ切替等) だけ
    // 再変換してトーストで知らせる。
    //
    // **ページからの辞書注入は受け付けない** (issue #16)。以前は bridge を騙った
    // `{type:'tokens'}` を受理していたため、ページ側 JS が自前の辞書を注入して
    // バッジに「一致: 好きなトークン名」を出させられた。この製品の出力は
    // 「実装がデザイン定義に従っているか」の**検証結果**なので、ページから検証結果を
    // 偽装できてはいけない。v1 は送り手 (貼り付け UI) が存在しないので経路ごと閉じる。
    // 再導入する時も、受け入れ経路を作るなら出所を UI に出すこと (issue #13)。
    let themeTokens: TokenDict = EMPTY_TOKEN_DICT;
    const autoTheme = DEFAULT_SETTINGS.autoTheme;
    /** モード OFF 中に発見したテーマの通知を保留する (次の ON で 1 度だけ出す) */
    let pendingThemeToast: string | null = null;
    /** 直近に採用したテーマの内容署名。参照比較だと render 内 createTheme で毎回変わる */
    let themeSignature = '';
    let themeAttemptAt = 0;
    let themeRetryTimer: ReturnType<typeof setTimeout> | undefined;
    const THEME_THROTTLE_MS = 2000;
    const currentTokens = () => (autoTheme ? themeTokens : EMPTY_TOKEN_DICT);
    const pushMergedTokens = () => {
      overlay.updateTokens(currentTokens());
      // 出ているバッジも新しい辞書で描き直す。固定中はマウスを動かしても描き直さない
      inspector.refreshSelection();
    };
    /**
     * トーストの重複を抑える目印 (件数 + 先頭数件の名前)。辞書を作り直すかの判定には使わない:
     * 4件目以降だけが変わると同じ目印になり、古い辞書のまま照合する
     */
    const signatureOf = (dict: TokenDict) =>
      [
        dict.colors.length,
        dict.sizes.length,
        dict.colors.slice(0, 3).map((c) => `${c.name}:${c.r},${c.g},${c.b},${c.a}`).join('|'),
        dict.sizes.slice(0, 3).map((s) => `${s.name}:${s.px}`).join('|'),
      ].join('#');
    /**
     * CSS変数の辞書 (issue #32) と、それを読んだときの入力の目印。
     * **読むのは検査がオンのときだけ**で、目印が前と同じなら読み直さない。読み取りは :root の
     * computed style を全部なめ、長さを測る要素を 1 つ足して外すので、commit のたびに走らせると、
     * 検査していないページでも重くなり、ページの MutationObserver も反応する。
     * 目印は、配色の切り替えに使われるもの: `<html>` と `<body>` の属性 (class・data 属性)、
     * OS の配色の設定 (prefers-color-scheme)、stylesheet の数。目印を作るのは 0.02ms 以下
     */
    let cssVarDict: TokenDict = EMPTY_TOKEN_DICT;
    let cssVarInputs = '';
    const attrsOf = (el: Element | null) => (el ? Array.from(el.attributes, (a) => `${a.name}=${a.value}`).join(' ') : '');
    const cssVarInputsNow = () =>
      [
        document.styleSheets.length,
        matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
        attrsOf(document.documentElement),
        attrsOf(document.body),
      ].join('|');
    /** 合わせた辞書を作り直す必要があるかの目印 (MUI 側の署名 + CSS変数を読み直した回数) */
    let cssVarReads = 0;
    let mergedKey = '';
    /** MUIの辞書の全項目。マウスの動きのたびに全項目を並べないよう、取得したときに作る */
    let muiKey = '';
    /** 直近に見つけた MUI のテーマの辞書。CSS変数だけを読み直したときに合わせ直すため */
    let muiDict: TokenDict = EMPTY_TOKEN_DICT;
    const refreshCssVars = () => {
      if (!inspector.isEnabled()) return;
      const inputs = cssVarInputsNow();
      if (inputs === cssVarInputs) return;
      cssVarInputs = inputs;
      try {
        cssVarDict = readRootCssVarTokens(document);
      } catch {
        cssVarDict = EMPTY_TOKEN_DICT;
      }
      cssVarReads += 1;
    };
    const remergeTokens = () => {
      const key = `${muiKey}#${cssVarReads}`;
      if (key === mergedKey) return;
      mergedKey = key;
      themeTokens = mergeTokenDicts(muiDict, cssVarDict);
      pushMergedTokens();
    };
    const attemptThemeExtract = () => {
      if (!autoTheme) return;
      const now = Date.now();
      // throttle 中の呼び出しは捨てず窓明けに 1 度だけ再試行する (trailing)。
      // 捨てるだけだと「document_start の失敗が窓を消費 → 初回 commit が窓内 →
      // 以後 commit の来ない静的ページでは永久に取得できない」が起きる。
      if (now - themeAttemptAt < THEME_THROTTLE_MS) {
        if (themeRetryTimer === undefined) {
          themeRetryTimer = setTimeout(() => {
            themeRetryTimer = undefined;
            attemptThemeExtract();
          }, THEME_THROTTLE_MS - (now - themeAttemptAt));
        }
        return;
      }
      themeAttemptAt = now;
      let dict: TokenDict = EMPTY_TOKEN_DICT;
      try {
        const theme = findMuiTheme(hookState.roots) ?? findMuiThemeFromDom();
        if (theme) {
          const rootStyle = getComputedStyle(document.documentElement);
          dict = parseMuiTheme(theme, (name) => remToPx(rootStyle.getPropertyValue(name), rootStyle.fontSize));
        }
      } catch {
        // 壊れた Fiber / getter が throw するテーマでも、CSS変数の辞書は作る
        dict = EMPTY_TOKEN_DICT;
      }
      // 2 つめの供給元: ページの :root の CSS 変数 (issue #32)。MUI のテーマを先に置くので、
      // MUI のページの照合の結果は変わらない (同じ距離なら先のものが勝つ)
      muiDict = dict;
      muiKey = JSON.stringify(dict);
      refreshCssVars();
      remergeTokens();
      // トーストは今までどおり MUI のテーマを見つけたときだけ出す (CSS変数はバッジにだけ出す)
      if (!dict.colors.length && !dict.sizes.length) return;
      const signature = signatureOf(dict);
      if (signature === themeSignature) return;
      themeSignature = signature;
      const message = strings.themeTokensLoaded
        .replace('{colors}', String(dict.colors.length))
        .replace('{sizes}', String(dict.sizes.length));
      // **モードを一度も ON にしていないページでトーストを出さない** (= overlay の DOM 注入も
      // しない)。拡張を使う意思を示していない閲覧中に UI が湧くのは越権で、ページの DOM を
      // 不要に変える。OFF 中に見つけた場合は保留し、次の ON で知らせる
      if (inspector.isEnabled()) {
        overlay.toast(message);
      } else {
        pendingThemeToast = message;
      }
    };
    /**
     * 操作 (トグル・全フレームへの ON・右クリック) の直後の取得は、次のタスクに回す。
     * 同じタスクで取得すると、ON を全フレームへ配る依頼 (bridge への postMessage) が
     * 取得が終わるまで出ていかず、子フレームが ON になるのが遅れる。CSS変数を読むように
     * した後、e2e の「トップだけに送っても iframe へ伝わる」が全件の実行で 12 回に 2 回
     * 落ちた (main では 0 回)。次のタスクに回してからは 12 回とも通った (2026-12-16)
     */
    const extractSoon = () => {
      setTimeout(attemptThemeExtract, 0);
    };
    /**
     * 検査中のマウスの動きで、CSS変数の目印を見直す (300ms に 1 回まで)。React の無いページでは
     * commit が来ないので、これが無いと、検査中に配色を切り替えても次に検査をオンにするまで
     * 古い辞書のまま照合していた (2026-12-16、prefers-color-scheme・`<html>`の class・
     * `<body>`の class の 3 通りで確かめた)
     */
    let cssVarCheckedAt = 0;
    const onPointerMoveForVars = () => {
      if (!inspector.isEnabled()) return;
      const now = Date.now();
      if (now - cssVarCheckedAt < 300) return;
      cssVarCheckedAt = now;
      refreshCssVars();
      remergeTokens();
    };
    window.addEventListener('pointermove', onPointerMoveForVars, { capture: true, passive: true });
    /**
     * `@property` で登録した変数は、配色の切り替えで値が動きながら変わる。途中で読むと中間の値が
     * 辞書に残り、属性は変わらないので読み直されない。終わったら読み直させる
     */
    const onRootTransitionEnd = (event: TransitionEvent) => {
      if (event.target === document.documentElement && event.propertyName.startsWith('--')) cssVarInputs = '';
    };
    window.addEventListener('transitionend', onRootTransitionEnd, true);
    // OSの配色の切り替えは、DOMの属性が何も変わらないので監視に掛からない
    const colorScheme = matchMedia('(prefers-color-scheme: dark)');
    const onColorScheme = () => inspector.scheduleResync();
    colorScheme.addEventListener('change', onColorScheme);
    const stopCommit = hookState.onCommit(() => attemptThemeExtract());
    // mid-page 注入 (production の「現在のサイトで有効化」) では commit が来ないことが
    // あるため、注入直後にも一度 DOM 経由で試す
    const firstExtract = setTimeout(attemptThemeExtract, 1000);

    // Esc は中央で所有する (単一モードでも将来のモード追加時に競合しない構え)。
    //
    // **Esc は押されたフレームの window にしか届かない** (各フレームが独立に所有する)。
    // モードが切れたら onStateChange → broadcastState が全フレームへ OFF を配るので、
    // 親で押しても iframe が ON のまま残ることはない (issue #14)。
    const onEscapeKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (inspector.onEscape()) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    window.addEventListener('keydown', onEscapeKey, true);

    // 右クリックされた要素を控える。contextMenus API は座標も要素も渡さないため、
    // これが無いとメニュー項目が「どの要素に対する操作か」を知りようがない。
    // インスペクトモードの ON/OFF と無関係に常時観測する必要があるが、
    // preventDefault は一切しない (ページのカスタムメニューを壊さない)。
    let contextTarget: Element | null = null;
    let contextAt = 0;
    /**
     * 控えた対象を使ってよい時間。**MAIN world は同一信頼境界で、ページ側の JS は
     * bridge からの postMessage を偽装できる** (source 文字列を真似るだけ)。
     * 実際の右クリック (信頼済みイベント) の直後だけ有効にすることで、
     * 「ユーザーが右クリックした要素に対してしか作用しない」に絞る。
     */
    const CONTEXT_TARGET_TTL_MS = 15000;
    const onContextMenu = (event: MouseEvent) => {
      // **信頼済みイベントに限る。** ページは dispatchEvent で contextmenu を合成できるが
      // isTrusted は付けられないので、合成イベントで対象を仕込むことはできない
      if (!event.isTrusted) return;
      // composedPath()[0] は open shadow root の内側の実要素を返す。event.target は
      // shadow 境界で再ターゲットされてホストになるため、これが無いと Web Components の
      // 内部を右クリックしてもホストの値が出る (closed root では仕様上ホストのまま)
      const inner = event.composedPath?.()[0];
      const t = inner instanceof Element ? inner : event.target;
      contextTarget = t instanceof Element ? t : null;
      contextAt = Date.now();
    };
    window.addEventListener('contextmenu', onContextMenu, { capture: true, passive: true });
    /** 控えた対象がまだ有効か (信頼済みの右クリック直後のみ) */
    const freshContextTarget = (): Element | null => {
      if (!contextTarget || Date.now() - contextAt > CONTEXT_TARGET_TTL_MS) return null;
      return contextTarget;
    };

    const onBridgeMessage = (event: MessageEvent) => {
      if (event.source !== window) return;
      const data = event.data;
      if (!data || data.source !== BRIDGE_SOURCE) return;
      if (data.type === 'i18n' && data.payload) {
        Object.assign(strings, data.payload);
        inspector.refreshStrings();
      }
      // **'tokens' (辞書注入) は受けない** — 上の宣言部のコメントと issue #16 を参照。
      if (data.type === 'toggle') {
        inspector.toggle();
        extractSoon();
      }
      // 冪等 ON / OFF。**タブ内の全フレームへ配られる**ので、ここが冪等でないと
      // フレーム間で位相が反転する (issue #14)
      if (data.type === 'inspect-on') {
        applyRemoteState(() => inspector.enableOnly());
        extractSoon();
      }
      if (data.type === 'inspect-off') {
        applyRemoteState(() => inspector.disableOnly());
      }
      // オフは答えない。子フレームのbridgeが、トップから届く「検査中」より新しい知らせと取り違える
      if (data.type === 'query-state' && inspector.isEnabled()) tellState(true);
      // 右クリックメニューからの操作。**信頼済みの右クリック直後の対象しか使わない**
      // (別フレームの右クリックが届いた場合に他要素を掴まないため + ページによる
      // postMessage 偽装で任意要素に作用させられないため)
      if (data.type === 'inspect-at-context') {
        const target = freshContextTarget();
        if (target) {
          inspector.inspectAt(target);
          extractSoon();
        }
      }
    };
    window.addEventListener('message', onBridgeMessage);

    // `document.open()` で中身を書き直されると、上の window の登録と検査中のリスナーが消える
    // (issue #51)。消えたら登録し直す。同じ関数を外してから足すので、二重には付かない
    const stopWatching = watchDocumentReplaced(document, () => {
      window.removeEventListener('keydown', onEscapeKey, true);
      window.addEventListener('keydown', onEscapeKey, true);
      window.removeEventListener('contextmenu', onContextMenu, { capture: true });
      window.addEventListener('contextmenu', onContextMenu, { capture: true, passive: true });
      window.removeEventListener('message', onBridgeMessage);
      window.addEventListener('message', onBridgeMessage);
      window.removeEventListener('pointermove', onPointerMoveForVars, { capture: true });
      window.addEventListener('pointermove', onPointerMoveForVars, { capture: true, passive: true });
      window.removeEventListener('transitionend', onRootTransitionEnd, true);
      window.addEventListener('transitionend', onRootTransitionEnd, true);
      inspector.rebindListeners();
    });

    w.__DOMDOM_INSPECTOR_LOADED__ = {
      version: VERSION,
      dispose: () => {
        applyRemoteState(() => inspector.disableOnly());
        // bridgeが検査中と覚えたままだと、引き継いだほうで検査が勝手に始まる
        tellState(false);
        stopWatching();
        stopCommit();
        clearTimeout(firstExtract);
        clearTimeout(themeRetryTimer);
        colorScheme.removeEventListener('change', onColorScheme);
        window.removeEventListener('transitionend', onRootTransitionEnd, true);
        window.removeEventListener('pointermove', onPointerMoveForVars, { capture: true });
        window.removeEventListener('keydown', onEscapeKey, true);
        window.removeEventListener('contextmenu', onContextMenu, { capture: true });
        window.removeEventListener('message', onBridgeMessage);
      },
    };

    // **リスナ登録が済んだことを bridge に知らせる。**
    // popup の「このサイトで有効化」は executeScript を bridge → inspector の順に
    // 2 回に分けて呼ぶため、bridge の初回 push は inspector がまだ存在しない時点で飛ぶ。
    // 同期の i18n push は確実に失われ、そのタブの overlay 文言が英語で固定されていた。
    // 押し込みではなく「受け手が用意できたら引き取る」形にして取りこぼしを消す。
    window.postMessage({ source: PAGE_SOURCE, type: 'ready' }, '*');

  },
});
