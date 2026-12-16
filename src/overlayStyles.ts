/**
 * overlay の closed Shadow DOM に注入する CSS。
 * ダーク基調。サーフェスは box / badge / toast / panel / inspect-pill。
 */
export const OVERLAY_CSS = `
      :host { all: initial; }
      .box, .badge, .toast, .panel {
        position: fixed;
        z-index: 2147483647;
        box-sizing: border-box;
        font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
      }
      /* 文は言語に合う書体で、値と名前だけを等幅にする。全体を等幅にすると、英語ではラベルや
         ボタンまで等幅になり、日本語は等幅に無い文字が代わりの書体で出て、言語で見た目がずれた */
      .badge .name, .badge .meta, .badge .file,
      .badge .chip .val, .badge .chip .var, .badge .chip .raw, .badge .chip .orig, .badge .chip .tk,
      .panel .row, .panel .file {
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      }
      /* 値の代わりに理由の文が入るときは、文の書体に戻す */
      .badge .file.note, .panel .row.note {
        font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
      }
      .box {
        pointer-events: none;
        border: 2px solid transparent;
        background: transparent;
        display: none;
      }
      .badge {
        pointer-events: none;
        display: none;
        max-width: 560px;
        padding: 6px 10px;
        border-radius: 6px;
        background: rgba(20, 20, 24, 0.92);
        color: #fff;
        font-size: 12px;
        line-height: 1.5;
        box-shadow: 0 2px 8px rgba(0,0,0,0.35);
        /* 複数行を許可し肝心な file:line を省略しない */
        white-space: normal;
        overflow-wrap: anywhere;
      }
      /* ダークページで背景と同化しないための輪郭線 */
      .badge, .toast, .panel { border: 1px solid rgba(255,255,255,0.18); }
      .badge .name { font-weight: 700; display: block; }
      .badge .name .cdot {
        display: inline-block; width: 9px; height: 9px;
        margin-right: 6px; border: 1px solid rgba(255,255,255,0.7);
      }
      .badge .name .cdot.circle { border-radius: 50%; }
      .badge .name .cdot.square { border-radius: 0; }
      .badge .name .cdot.diamond { border-radius: 2px; transform: rotate(45deg); }
      .badge .meta { opacity: 0.8; display: block; }
      .badge .file { opacity: 0.95; display: block; margin-top: 2px; }
      /* デザイン情報は 1 プロパティ = 1 チップで折返し表示 (1 行連結より読める) */
      .badge .design { display: flex; flex-wrap: wrap; gap: 3px 6px; margin-top: 4px; color: #a5d8ff; }
      .badge .chip {
        display: inline-flex; align-items: center; gap: 4px;
        padding: 1px 6px; border-radius: 4px; background: rgba(255,255,255,0.08);
      }
      /* 値が長くて折り返すときも、ラベルは途中で折らない */
      .badge .chip .lb { opacity: 0.8; flex: none; white-space: nowrap; }
      .badge .chip .sw {
        width: 10px; height: 10px; border-radius: 3px; flex: none;
        border: 1px solid rgba(255,255,255,0.6);
        background-size: auto, 6px 6px;
      }
      /* 宣言された CSS 変数名 (実装トークン): 主表示は紫系 (Figma tk=緑/黄・design 値=青と分離) */
      .badge .chip .var { color: #c0a5ff; font-weight: 600; }
      /* 変数名優先時の生値: 従属表示 (淡色・小) */
      .badge .chip .raw { opacity: 0.75; font-size: 12px; }
      .badge .chip .orig { display: none; opacity: 0.75; font-size: 12px; }
      .badge.pinned .chip .orig { display: inline; }
      /* 元の値が並ぶと狭い画面で収まらない。語の途中でなく項目の単位で折り返す */
      .badge.pinned .chip.has-orig { flex-wrap: wrap; }
      /* デザイントークン照合の注釈: 一致=緑でトークン名 / 野良値=黄で最近傍 */
      .badge .chip .tk { font-size: 12px; padding-left: 2px; }
      .badge .chip .tk.ok { color: #7ddb99; }
      .badge .chip .tk.ng { color: #ffd43b; }
      .badge .chip.stray { outline: 1px solid rgba(255,212,59,0.55); }
      .badge .warn { display: block; margin-top: 3px; color: #ffd43b; }
      .toast {
        display: none;
        left: 50%;
        transform: translateX(-50%);
        /* 右下の常設ピル (bottom 12px + 高さ約32px) より上に置く。狭い画面で重なっていた */
        bottom: 56px;
        padding: 8px 14px;
        border-radius: 8px;
        background: rgba(20, 20, 24, 0.92);
        color: #fff;
        font-size: 12px;
        box-shadow: 0 2px 8px rgba(0,0,0,0.35);
      }
      .panel {
        display: none;
        pointer-events: auto;
        min-width: 320px;
        max-width: 560px;
        max-height: 60vh;
        overflow: auto;
        padding: 8px 0;
        border-radius: 8px;
        background: rgba(20, 20, 24, 0.96);
        color: #fff;
        font-size: 12px;
        box-shadow: 0 4px 16px rgba(0,0,0,0.4);
      }
      .panel .title { padding: 4px 12px 8px; font-weight: 700; opacity: 0.85; }
      .panel .row {
        display: flex;
        gap: 8px;
        align-items: baseline;
        padding: 5px 12px;
        cursor: default;
      }
      .panel .dot { width: 8px; height: 8px; flex: none; align-self: center; }
      .panel .dot.circle { border-radius: 50%; }
      .panel .dot.square { border-radius: 0; }
      .panel .dot.diamond { border-radius: 2px; transform: rotate(45deg); }
      .panel .file { opacity: 0.65; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .inspect-pill {
        position: fixed; z-index: 2147483647; display: none;
        pointer-events: auto; right: 12px; bottom: 12px;
        align-items: center; gap: 8px; padding: 7px 12px;
        border-radius: 999px; background: rgba(20,20,24,0.94); color: #fff;
        font-family: system-ui, -apple-system, "Segoe UI", sans-serif; font-size: 12px;
        box-shadow: 0 2px 10px rgba(0,0,0,0.4); border: 1px solid rgba(255,255,255,0.18);
      }
      .inspect-pill.on { display: inline-flex; }
      .inspect-pill .lbl { opacity: 0.85; }
      .inspect-pill button {
        all: unset; cursor: pointer; font-size: 14px; opacity: 0.6; padding: 0 2px;
        line-height: 1;
      }
      .inspect-pill button:hover { opacity: 1; }
      /* 範囲の操作。固定中もクリックを受けるのはボタンだけにする。バッジ全体が受けると、
         その下にあるページの要素をクリック (固定の移動) や右クリックできなくなる */
      .badge.pinned { border-color: #60a5fa; }
      .badge.pinned .nav button { pointer-events: auto; }
      .badge .nav {
        display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
        margin-top: 6px; padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.14);
      }
      .badge .nav .hint { opacity: 0.8; font-size: 12px; }
      .badge .nav button {
        all: unset; box-sizing: border-box; cursor: pointer;
        min-height: 44px; min-width: 44px; padding: 0 12px;
        display: inline-flex; align-items: center; justify-content: center;
        border: 1px solid rgba(255,255,255,0.28); border-radius: 6px;
        background: rgba(255,255,255,0.08); color: #fff; font-size: 13px; font-weight: 600;
      }
      .badge .nav button .nav-icon {
        width: 18px; height: 18px; margin-right: 6px; flex: none;
        fill: none; stroke: currentColor; stroke-width: 2.5; stroke-linecap: round; stroke-linejoin: round;
      }
      .badge .nav button:hover { background: rgba(255,255,255,0.18); }
      .badge .nav button:disabled { cursor: default; opacity: 0.4; background: transparent; }
      /* a11y: キーボード操作時のフォーカスリング (全ボタン共通) */
      button:focus-visible {
        outline: 2px solid #60a5fa;
        outline-offset: 2px;
        opacity: 1;
      }
    `;

let sheet: CSSStyleSheet | null = null;

/**
 * shadow rootにoverlayのCSSを当てる。`<style>`要素はページのCSPの`style-src`
 * (nonceやハッシュの指定)に止められ、検査は始まっているのに何も見えなくなる。
 * Constructable StylesheetsはCSPの対象外なので先に使い、無い環境だけ`<style>`に戻す。
 */
export function applyOverlayCss(root: ShadowRoot): void {
  try {
    if (!sheet) {
      const s = new CSSStyleSheet();
      s.replaceSync(OVERLAY_CSS);
      sheet = s;
    }
    root.adoptedStyleSheets = [sheet];
    return;
  } catch {
    // Constructable Stylesheetsが使えない環境
  }
  const style = document.createElement('style');
  style.textContent = OVERLAY_CSS;
  root.appendChild(style);
}
