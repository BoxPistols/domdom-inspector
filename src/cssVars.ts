import { PROPS } from './designStyle';

/**
 * CSS カスタムプロパティ (var(--x)) の「宣言起源」を回収する層。
 *
 * ミッション: 「その UI がデザイン定義(トークン)に基づくか」の検証。ゆえに computed の
 * 生値ではなく、実装で実際に宣言された変数名 (var(--text) 等) を主表示したい。
 *
 * 方針は Tier1(authored)のみ (敵対的検証の結論):
 * - 要素にマッチする CSS ルール群から cascade 勝者の宣言を求め、その宣言に含まれる
 *   var(--x) を読む。実際に書かれた変数名なので曖昧性が原理的に無い。
 * - computed 値からの逆引き(Tier2)は継承変数が候補に混入し「由来でない変数名を由来と
 *   誤提示」しうる = 検証の誠実性に反するため採用しない。取れなければ生値表示に誠実に縮退。
 * - cross-origin stylesheet / :root 継承経由の宣言は Tier1 で読めず生値へ縮退する(既知)。
 *
 * ブラウザ CSSOM 依存の走査は本ファイルに閉じ込め、純ロジック(parseVarNames/specificity)は
 * happy-dom で単体テスト、CSSOM 走査(collectAuthoredVars)は実 Chrome の e2e で検証する。
 */

/** 1 デザインプロパティに対する変数マッチ結果 */
export interface VarMatch {
  /** 代表変数名 (先頭) */
  name: string;
  /** 検出した全変数名 (shorthand で side ごとに別変数の場合など) */
  names: string[];
  /** 変数が複数あり単一に絞れない (padding: var(--a) var(--b) 等) */
  ambiguous: boolean;
}

const VAR_RE = /var\(\s*(--[A-Za-z0-9_-]+)/g;

/**
 * authored 宣言値から var(--x) 名を抽出する純関数。無ければ null。
 * 例: "var(--text)" → {name:'--text'}, "var(--a) var(--b)" → 2 件 ambiguous,
 *     "calc(var(--x) + 2px)" → {name:'--x'}, "#fff" → null。
 */
export function parseVarNames(authoredValue: string): VarMatch | null {
  if (!authoredValue) return null;
  const names: string[] = [];
  for (const m of authoredValue.matchAll(VAR_RE)) {
    if (!names.includes(m[1])) names.push(m[1]);
  }
  if (!names.length) return null;
  return { name: names[0], names, ambiguous: names.length > 1 };
}

/**
 * 簡易 specificity を単一比較値に畳む純関数 (a*10000 + b*100 + c)。
 *
 * **`:where()` は仕様上 specificity 0** で、引数の中身も数えない。以前は
 * `:where(#hero)` を「id 1 + 疑似クラス 1」= 10100 と数えていたため、実際には
 * 効いていない `:where()` の宣言が本物のクラス宣言に勝ち、**由来でない CSS 変数名を
 * 「由来」として表示**していた (Tier2 を却下した理由と同じ誤りが Tier1 の中で起きていた)。
 *
 * `:is()` / `:not()` は引数のうち**最大の specificity** を採る (仕様どおり)。
 * 疑似要素・入れ子の完全な実装ではないが、勝者推定に効く支配的な要因はこの 2 点。
 */
export function specificity(selector: string): number {
  return specificityOf(selector.trim());
}

/**
 * セレクターを1文字ずつ読み、括弧・引用符・エスケープの外にある文字だけを visit に渡す。
 * `:is(.a,.b)` や `[data-x="a,b"]` の中のカンマを区切りと取り違えないため
 */
function scanSelector(selector: string, visit: (ch: string, index: number, depth: number) => void): void {
  let depth = 0;
  let quote = '';
  for (let i = 0; i < selector.length; i += 1) {
    const ch = selector[i];
    if (ch === '\\') {
      i += 1;
    } else if (quote) {
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else {
      if (ch === ')' || ch === ']') depth -= 1;
      visit(ch, i, depth);
      if (ch === '(' || ch === '[') depth += 1;
    }
  }
}

/** セレクターの並びを、最上位のカンマだけで分ける */
export function splitSelectorList(list: string): string[] {
  // ホバーのたびに全規則を通るので、取り違えようのない形はそのまま分ける
  if (!/[([\\"']/.test(list)) return list.split(',').map((s) => s.trim()).filter(Boolean);
  const out: string[] = [];
  let start = 0;
  scanSelector(list, (ch, i, depth) => {
    if (ch !== ',' || depth !== 0) return;
    out.push(list.slice(start, i));
    start = i + 1;
  });
  out.push(list.slice(start));
  return out.map((s) => s.trim()).filter(Boolean);
}

/**
 * 入れ子を展開したセレクターの長さの上限。`.a, .b, .c` を重ねると段数に対して指数的に伸び、
 * ホバーのたびに画面が止まる。実際のページの数段の入れ子は、この長さに届かない
 */
const MAX_SCOPE_LENGTH = 10_000;

/**
 * 入れ子の規則のセレクターを、単独で照合できる形にする。`&` は親のセレクターを指すが、
 * `element.matches('&:hover')` では `&` が要素自身になり、親の規則が当たらない要素にも一致する。
 * `:is()` で包むと、詳細度も仕様どおり親の並びの最大になる。
 *
 * 上限を超えたら例外にする。その規則だけを飛ばすと、負けた宣言を宣言元として出しうるので、
 * 走査ごとやめて、変数名を出さない (origin: unknown)
 */
export function resolveNesting(selector: string, parent: string | null): string {
  if (parent === null) return selector;
  if (parent.length > MAX_SCOPE_LENGTH) throw new Error('入れ子のセレクターが長すぎる');
  const at: number[] = [];
  scanSelector(selector, (ch, i) => {
    if (ch === '&') at.push(i);
  });
  const scope = `:is(${parent})`;
  if (!at.length) return `${scope} ${selector}`;
  let out = '';
  let from = 0;
  for (const i of at) {
    // `&div` のように型が続く形は無い (型は必ず `&` より前に書く) ので、置き換えるだけでよい
    out += selector.slice(from, i) + scope;
    from = i + 1;
  }
  return out + selector.slice(from);
}

/**
 * 関数型疑似クラスを先に畳んでから数える。
 * - `:where(...)`  → 完全に除去 (0 を寄与)
 * - `:is(...)` / `:not(...)` / `:has(...)` → 引数の最大 specificity を加算し、本体からは除去
 */
function specificityOf(selector: string): number {
  // エスケープ (`.hover\:x`) と属性の値 (`[href="#a"]`) の中の記号を、IDや疑似クラスと数えない
  let s = selector
    .replace(/\\(?:[0-9a-f]{1,6}\s?|.)/gi, 'x')
    .replace(/\[(?:"[^"]*"|'[^']*'|[^\]"'])*\]/g, '[a]');
  let extra = 0;
  const FUNC = /:(where|is|not|has|matches|-webkit-any|-moz-any)\(/i;
  for (let guard = 0; guard < 32; guard += 1) {
    const m = FUNC.exec(s);
    if (!m) break;
    const open = m.index + m[0].length - 1;
    let depth = 0;
    let close = -1;
    for (let i = open; i < s.length; i += 1) {
      if (s[i] === '(') depth += 1;
      else if (s[i] === ')') {
        depth -= 1;
        if (depth === 0) {
          close = i;
          break;
        }
      }
    }
    if (close < 0) break; // 閉じ括弧が無い = 壊れたセレクタ。以降は数えない
    const name = m[1].toLowerCase();
    const inner = s.slice(open + 1, close);
    if (name !== 'where') {
      // :is / :not / :has は引数の最大を採る
      extra += Math.max(0, ...splitSelectorList(inner).map(specificityOf));
    }
    s = s.slice(0, m.index) + ' ' + s.slice(close + 1);
  }
  const ids = (s.match(/#[\w-]+/g) ?? []).length;
  const classesAttrsPseudo =
    (s.match(/\.[\w-]+/g) ?? []).length +
    (s.match(/\[[^\]]+\]/g) ?? []).length +
    (s.match(/(?<!:):(?!:)[\w-]+(?:\([^)]*\))?/g) ?? []).length;
  const stripped = s.replace(/#[\w-]+|\.[\w-]+|\[[^\]]+\]|::?[\w-]+(?:\([^)]*\))?|[*>+~]/g, ' ');
  const types = (stripped.match(/[a-zA-Z][\w-]*/g) ?? []).length;
  return ids * 10000 + classesAttrsPseudo * 100 + types + extra;
}

/** ラベル → authored で読むべき CSS プロパティ列 (shorthand 親も見る)。既定は [prop]。 */
const AUTHORED_PROPS: Record<string, string[]> = {
  // background: var(--surface) という shorthand 宣言も拾う (Chrome は var 入り shorthand を
  // longhand 展開しないため background-color だけ見ると取りこぼす)
  bg: ['background-color', 'background'],
};

interface Cand {
  value: string;
  important: boolean;
  spec: number;
  order: number;
  /**
   * `@layer` の中の宣言か。**カスケードでは通常宣言は「レイヤ無し > 後のレイヤ > 前のレイヤ」**、
   * `!important` では逆順で「前のレイヤ > 後のレイヤ > レイヤ無し」になる。
   * 以前はレイヤを素通りして specificity と source order だけで勝者を決めていたため、
   * レイヤ内の高 specificity 宣言がレイヤ外の宣言に誤って勝っていた。
   */
  layered: boolean;
}

const INLINE_SPEC = 1_000_000; // inline style は全ルールより強い

function isStyleRule(r: CSSRule): r is CSSStyleRule {
  return 'selectorText' in r && 'style' in r;
}

/** @layer ブロックか (CSSLayerBlockRule が無い環境では cssText で判定) */
function isLayerBlock(rule: CSSRule): boolean {
  const Ctor = (globalThis as { CSSLayerBlockRule?: unknown }).CSSLayerBlockRule;
  if (typeof Ctor === 'function') return rule instanceof (Ctor as abstract new () => CSSRule);
  try {
    return /^\s*@layer\b/.test(rule.cssText ?? '');
  } catch {
    return false;
  }
}

/** 入れ子の中に直接書かれた宣言 (`.a { @media … { color: … } }`)。セレクターを持たない */
function isNestedDeclarations(r: CSSRule): r is CSSRule & { style: CSSStyleDeclaration } {
  return r.constructor.name === 'CSSNestedDeclarations' && 'style' in r;
}

/** この規則が当たる要素のセレクターの並び。宣言を持つ規則でなければ null */
function selectorsOf(rule: CSSRule, parent: string | null): string[] | null {
  if (isStyleRule(rule)) return splitSelectorList(rule.selectorText).map((s) => resolveNesting(s, parent));
  if (parent !== null && isNestedDeclarations(rule)) return splitSelectorList(parent);
  return null;
}

/** 並びのうち element に当たるもので、詳細度が最大のもの。当たらなければ null */
function strongestMatch(element: Element, selectors: string[]): { selector: string; spec: number } | null {
  let best: { selector: string; spec: number } | null = null;
  for (const selector of selectors) {
    try {
      if (!element.matches(selector)) continue;
    } catch {
      continue; // 不正 or 未対応セレクタ (:has の一部等) は静かにスキップ
    }
    const spec = specificity(selector);
    if (!best || spec > best.spec) best = { selector, spec };
  }
  return best;
}

function pushDecl(
  cands: Cand[],
  style: CSSStyleDeclaration,
  cssProp: string,
  spec: number,
  order: number,
  layered: boolean,
): void {
  const value = style.getPropertyValue(cssProp);
  if (!value) return;
  cands.push({
    value,
    important: style.getPropertyPriority(cssProp) === 'important',
    spec,
    order,
    layered,
  });
}

/**
 * ルール列を再帰走査し、element にマッチする宣言を**全プロパティ分まとめて**候補に積む。
 *
 * **1 プロパティずつ走査してはいけない。** 以前はラベルごとに全 styleSheet を走査していたため
 * ホバー 1 回で CSSOM を 10 周し、`element.matches()` も 10 倍呼んでいた
 * (実測: mui.com 規模で 60→27fps、大規模サイトでは 1 ホバー 500ms 超)。
 * マッチ判定はルールごとに 1 回で済むので、そこを共有するだけで支配的なコストが消える。
 */
function collectFromRules(
  rules: CSSRuleList,
  element: Element,
  cssProps: string[],
  out: Map<string, Cand[]>,
  counter: { n: number },
  layered: boolean,
  parent: string | null = null,
): void {
  for (const rule of Array.from(rules)) {
    const selectors = selectorsOf(rule, parent);
    const best = selectors && strongestMatch(element, selectors);
    if (best) {
      const order = counter.n++;
      for (const cssProp of cssProps) {
        pushDecl(out.get(cssProp)!, (rule as CSSStyleRule).style, cssProp, best.spec, order, layered);
      }
    }
    // グルーピング (@media/@supports/@layer) と CSS ネストは cssRules を持つ。条件付きは評価。
    const nested = (rule as CSSGroupingRule).cssRules;
    if (nested) {
      let ok = true;
      const media = (rule as CSSMediaRule).media;
      const cond = (rule as CSSSupportsRule).conditionText;
      try {
        if (media?.mediaText) ok = matchMedia(media.mediaText).matches;
        else if (cond) ok = CSS.supports(cond);
      } catch {
        ok = true; // 評価不能なら通す (取りこぼしより過検出を許容)
      }
      if (ok) {
        const scope = isStyleRule(rule) ? (selectors ?? []).join(', ') : parent;
        collectFromRules(nested, element, cssProps, out, counter, layered || isLayerBlock(rule), scope);
      }
    }
  }
}

/**
 * 走査対象のスタイルシート。**document.styleSheets だけでは足りない**:
 * - `document.adoptedStyleSheets` (Constructable Stylesheets) は別配列。
 *   Lit / Stencil / 一部の設計トークン配布はここに入れるため、読まないと
 *   「宣言が無い」= 継承値と誤判定する
 *
 * element が shadow root の中にあるなら、その root のものだけを見る。外側の文書の規則は
 * 内側の要素に当たらない (継承した変数は computed の側で読める)。
 */
function sheetsFor(element: Element): CSSStyleSheet[] {
  const root = element.getRootNode?.();
  const scope = root && root !== document && 'host' in root ? (root as ShadowRoot) : document;
  return [...Array.from(scope.styleSheets), ...(scope.adoptedStyleSheets ?? [])].filter(isSheetActive);
}

/** 今の画面に効いているスタイルシートか (無効化と、`media="print"` のような条件を見る) */
function isSheetActive(sheet: CSSStyleSheet): boolean {
  if (sheet.disabled) return false;
  try {
    const media = sheet.media?.mediaText;
    return !media || matchMedia(media).matches;
  } catch {
    return true;
  }
}

/**
 * element の各 cssProp について cascade 勝者宣言を求める (勝者以外の var は絶対に拾わない)。
 * 全プロパティを 1 回の走査で解決する。
 */
function winningValues(element: Element, cssProps: string[]): Map<string, Cand> {
  const cands = new Map<string, Cand[]>();
  for (const p of cssProps) cands.set(p, []);
  const counter = { n: 0 };
  for (const sheet of sheetsFor(element)) {
    let rules: CSSRuleList | null = null;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // cross-origin: 読めないので Tier1 は諦め、生値表示に縮退
    }
    if (!rules) continue;
    collectFromRules(rules, element, cssProps, cands, counter, false);
  }
  // inline style は最強 (specificity 上 rule を必ず上回る)
  const inlineStyle = 'style' in element ? (element as HTMLElement).style : null;
  if (inlineStyle) {
    for (const cssProp of cssProps) {
      const v = inlineStyle.getPropertyValue(cssProp);
      if (v) {
        cands.get(cssProp)!.push({
          value: v,
          important: inlineStyle.getPropertyPriority(cssProp) === 'important',
          spec: INLINE_SPEC,
          order: Number.MAX_SAFE_INTEGER,
          layered: false,
        });
      }
    }
  }
  const out = new Map<string, Cand>();
  for (const [cssProp, list] of cands) {
    if (!list.length) continue;
    list.sort(compareCascade);
    out.set(cssProp, list[list.length - 1]);
  }
  return out;
}

/**
 * cascade の強さ比較 (昇順ソート後の末尾が勝者)。
 * 通常宣言は「レイヤ無しが強い」、`!important` は「レイヤ付きが強い」(仕様どおり逆転する)。
 *
 * **shorthand と longhand もこの比較器で競わせる** (例: `.a { background-color: #fff }` と
 * `#id { background: var(--surface) }`)。プロパティ名の順で決めてしまうと、
 * 高 specificity の shorthand 宣言が負けて由来を取り違える。
 */
function compareCascade(a: Cand, b: Cand): number {
  return (
    (a.important === b.important ? 0 : a.important ? 1 : -1) ||
    (a.layered === b.layered ? 0 : a.important ? (a.layered ? 1 : -1) : a.layered ? -1 : 1) ||
    a.spec - b.spec ||
    a.order - b.order
  );
}

/**
 * 値の来歴。「トークンと一致しているか」(今の正しさ) とは直交する軸で、
 * 「トークンを変えたとき追従するか」(これからも正しくあり続けるか) を表す。
 * - var       : cascade 勝者の宣言が定義済みの var(--x) を含む
 * - literal   : 勝者宣言はあるが var を含まない = **この要素で書かれたハードコード**
 * - inherited : この要素にマッチする宣言が無い (継承値 / UA 既定)。literal と混ぜてはいけない
 * - unknown   : CSSOM を読めなかった (クロスオリジン CSS・例外・時間予算切れ)
 */
export type ValueOrigin = 'var' | 'literal' | 'inherited' | 'unknown';

export interface AuthoredInfo {
  origin: ValueOrigin;
  /** origin === 'var' のときのみ非 null */
  varMatch: VarMatch | null;
}

/**
 * 要素の各デザインプロパティについて、宣言された変数名と**来歴**を回収する。
 * CSSOM 走査全体を try/catch で包み、失敗しても呼び元は computed のみで縮退する。
 *
 * 継承値 (inherited) を literal と分けるのが要点。文字色は body に 1 回宣言して数千要素が
 * 継承するのが普通なので、混ぜると「継承した文字色が全部ハードコード」という壊れた
 * 集計になる。
 */
export function collectAuthoredInfo(element: Element): Map<string, AuthoredInfo> {
  const out = new Map<string, AuthoredInfo>();
  let cs: CSSStyleDeclaration | null = null;
  try {
    cs = getComputedStyle(element);
  } catch {
    cs = null;
  }
  // 全ラベル分の CSS プロパティを一度に解決する (CSSOM 走査は 1 回だけ)
  const allProps = [...new Set(PROPS.flatMap(({ prop, label }) => AUTHORED_PROPS[label] ?? [prop]))];
  let resolved: Map<string, Cand> | null = null;
  try {
    resolved = winningValues(element, allProps);
  } catch {
    resolved = null;
  }
  for (const { prop, label } of PROPS) {
    const props = AUTHORED_PROPS[label] ?? [prop];
    if (!resolved) {
      out.set(label, { origin: 'unknown', varMatch: null });
      continue;
    }
    // shorthand 親を含む複数候補は **cascade で競わせる** (プロパティ名の順で決めない)
    let winner: Cand | null = null;
    for (const p of props) {
      const w = resolved.get(p);
      if (w && (!winner || compareCascade(winner, w) < 0)) winner = w;
    }
    if (!winner) {
      // この要素にマッチする宣言が無い = 継承値 or UA 既定
      out.set(label, { origin: 'inherited', varMatch: null });
      continue;
    }
    const parsed = parseVarNames(winner.value);
    if (!parsed) {
      out.set(label, { origin: 'literal', varMatch: null });
      continue;
    }
    // 実際に定義されている変数のみ採用 (var(--undefined, fallback) の未定義名を弾く)
    const defined = cs
      ? parsed.names.filter((n) => cs.getPropertyValue(n).trim() !== '')
      : parsed.names;
    if (!defined.length) {
      // var は書かれているが未定義 → 実際に効いているのはフォールバックのリテラル
      out.set(label, { origin: 'literal', varMatch: null });
      continue;
    }
    out.set(label, {
      origin: 'var',
      varMatch: { name: defined[0], names: defined, ambiguous: defined.length > 1 },
    });
  }
  return out;
}

/**
 * 要素の各デザインプロパティについて「宣言された CSS 変数名」を回収する。
 * collectAuthoredInfo の var 分だけを取り出す薄いラッパ (バッジ表示の既存経路)。
 */
export function collectAuthoredVars(element: Element): Map<string, VarMatch> {
  const out = new Map<string, VarMatch>();
  for (const [label, info] of collectAuthoredInfo(element)) {
    if (info.varMatch) out.set(label, info.varMatch);
  }
  return out;
}

/** この要素にスタイルを当てている最強のルールの所在 (CSS ファイルを開くフォールバック用) */
export interface WinningRuleRef {
  /** 外部 CSS の URL。同一ページ内 <style> / adoptedStyleSheets なら null */
  href: string | null;
  /** マッチしたセレクタ (手がかり表示用) */
  selector: string;
}

/**
 * element にマッチするルールのうち cascade 最強のものの「所在」を返す。
 *
 * React の jumpTarget もソース注釈属性も無いページで「せめて勝っている CSS ファイルを
 * 開く」ために使う。**行番号は返せない** — CSSOM はルールの行番号を公開しておらず、
 * ファイルを読んで探すには fetch が要る (送信経路ゼロの提出前提を壊すので選ばない)。
 *
 * 勝敗はプロパティ単位でなくルール単位 (specificity → 出現順)。プロパティごとの厳密な
 * 勝者は winningValues が持つが、「どのファイルを開くか」にはルールの所在で十分。
 */
export function winningRuleRef(element: Element): WinningRuleRef | null {
  let best: { spec: number; order: number; ref: WinningRuleRef } | null = null;
  const counter = { n: 0 };

  const walk = (rules: CSSRuleList, href: string | null, parent: string | null): void => {
    for (const rule of Array.from(rules)) {
      const selectors = selectorsOf(rule, parent);
      const match = selectors && strongestMatch(element, selectors);
      if (match && (rule as CSSStyleRule).style.length > 0) {
        const { spec, selector } = match;
        const order = counter.n++;
        if (!best || spec > best.spec || (spec === best.spec && order > best.order)) {
          best = { spec, order, ref: { href, selector } };
        }
      }
      const nested = (rule as CSSGroupingRule).cssRules;
      if (nested) {
        let ok = true;
        const media = (rule as CSSMediaRule).media;
        const cond = (rule as CSSSupportsRule).conditionText;
        try {
          if (media?.mediaText) ok = matchMedia(media.mediaText).matches;
          else if (cond) ok = CSS.supports(cond);
        } catch {
          ok = true;
        }
        if (ok) walk(nested, href, isStyleRule(rule) ? (selectors ?? []).join(', ') : parent);
      }
    }
  };

  for (const sheet of sheetsFor(element)) {
    let rules: CSSRuleList | null = null;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // cross-origin は読めない
    }
    if (!rules) continue;
    walk(rules, sheet.href ?? null, null);
  }
  return best ? (best as { ref: WinningRuleRef }).ref : null;
}
