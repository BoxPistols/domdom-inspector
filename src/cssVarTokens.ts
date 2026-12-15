import { parseColor, parseSizePx, type SizeCategory, type TokenColor, type TokenDict, type TokenSize } from './tokenDict';

/**
 * ページの `:root` (html) に効いている CSS 変数から照合の辞書を作る (issue #32)。
 *
 * - 列挙は `getComputedStyle(document.documentElement)`。`:root`・`html`・`@property` の変数が
 *   すべて含まれ、別のオリジンの stylesheet で宣言された変数も値が読める (2026-12-16 実測)。
 *   `:root` 以外で宣言された変数は入らないが、実サイト 6 つで色の照合への影響は 0〜1% だった。
 * - 色は値を parseColor で読む。computed の値は var() が展開済みなので、参照の連鎖も読める。
 * - 長さは名前から種類 (余白・角丸・文字サイズ) が分かるものだけ入れる。種類を区別しないと、
 *   文字サイズの変数が余白に一致してしまう (tokenDict の SizeCategory と同じ理由)。
 * - `--spacing` があれば、その倍数を余白に足す (Tailwind v4 は余白を
 *   `calc(var(--spacing) * n)` で書くので、倍数の値が変数として並ばない)。
 */

/** 名前と、computed の値 (前後の空白は除いたもの) */
export interface CssVarEntry {
  name: string;
  value: string;
}

/**
 * 長さの値を px にする関数。`calc()` や rem はページの文字サイズに依存するので、
 * 呼び出し側がブラウザに計算させる。長さでなければ null。
 */
export type LengthResolver = (name: string, value: string) => number | null;

/** Tailwind の内部用 (`--tw-ring-color` など)。トークンではない */
const INTERNAL = /^--tw-/;

/** 長さでも、余白・角丸・文字サイズのどれでもない名前 */
const NOT_A_SIZE = /line-height|leading|tracking|letter-spacing|weight|shadow|blur|duration|delay|ease|opacity|z-index|breakpoint|container|screen/i;

export function sizeCategoryOf(name: string): SizeCategory | null {
  if (NOT_A_SIZE.test(name)) return null;
  if (/radius|rounded/i.test(name)) return 'radius';
  if (/font-size|(^--|-)text(-|$)/i.test(name)) return 'font';
  if (/space|spacing|gap/i.test(name)) return 'space';
  return null;
}

/** 倍数の名前。変数を直接使った一致 (変数名だけ) と見分けられる形にする */
export const spacingMultipleName = (n: number) => `--spacing × ${n}`;

/** Tailwind v4 の既定の目盛り (0.5 刻みは 3.5 まで、以降は整数)。1 は `--spacing` 自身 */
export const SPACING_MULTIPLES: readonly number[] = [
  0.5, 1.5, 2.5, 3.5,
  ...Array.from({ length: 95 }, (_, i) => i + 2),
];

/** 相対単位とビューポート単位の長さは、測る場所で値が変わるので辞書に入れない */
const RELATIVE_LENGTH = /\d(%|vw|vh|vmin|vmax|dvh|svh|lvh|cqw|cqh|ch|ex)\b|\d(?<!r)em\b/i;

export function parseCssVarTokens(entries: readonly CssVarEntry[], resolveLength: LengthResolver): TokenDict {
  const colors: TokenColor[] = [];
  const sizes: TokenSize[] = [];
  let spacingBase: number | null = null;
  for (const { name, value } of entries) {
    if (!value || INTERNAL.test(name)) continue;
    const c = parseColor(value);
    if (c) {
      // 完全透明は照合の対象外 (matchColor も a=0 を見ない)
      if (c.a > 0) colors.push({ name, ...c });
      continue;
    }
    const category = sizeCategoryOf(name);
    if (!category || RELATIVE_LENGTH.test(value)) continue;
    // px はそのまま読む。rem と calc() はページの文字サイズに依存するのでブラウザに任せる。
    // 単位の無い数 (`--space-2: 2`) は長さではないので、resolveLength が null を返す
    const px = /^\d+(\.\d+)?px$/.test(value) ? parseSizePx(value) : resolveLength(name, value);
    if (px === null || !Number.isFinite(px) || px <= 0) continue;
    sizes.push({ name, px, category });
    if (name === '--spacing') spacingBase = px;
  }
  // 直接の変数を先に置く。照合は同じ距離なら先のものが勝つので、`--space-4` と
  // `--spacing × 4` が同じ値なら変数名の方を出す
  if (spacingBase !== null) {
    for (const n of SPACING_MULTIPLES) {
      sizes.push({ name: spacingMultipleName(n), px: spacingBase * n, category: 'space' });
    }
  }
  return { colors, sizes };
}

/** 長さが読めなかったときに残る幅。実際の値と重ならない半端な数にする */
const PROBE_SENTINEL_PX = 13.37;

/**
 * ページの `:root` の CSS 変数を読んで辞書にする。長さは見えない要素に `width: var(--x)` を
 * 当てて測る。値が長さでなければ幅の指定が無効になり、中に置いた子の幅 (PROBE_SENTINEL_PX)
 * が残るので、それで見分ける。
 */
export function readRootCssVarTokens(doc: Document = document): TokenDict {
  const root = doc.documentElement;
  const cs = getComputedStyle(root);
  const entries: CssVarEntry[] = [];
  for (let i = 0; i < cs.length; i++) {
    const name = cs[i];
    if (name.startsWith('--')) entries.push({ name, value: cs.getPropertyValue(name).trim() });
  }
  if (!entries.length) return { colors: [], sizes: [] };
  const probe = doc.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;left:-99999px;top:0;padding:0;border:0;box-sizing:content-box';
  const filler = doc.createElement('div');
  filler.style.cssText = `width:${PROBE_SENTINEL_PX}px;height:0`;
  probe.appendChild(filler);
  root.appendChild(probe);
  try {
    return parseCssVarTokens(entries, (name) => {
      probe.style.width = '';
      probe.style.width = `var(${name})`;
      const w = parseFloat(getComputedStyle(probe).width);
      if (!Number.isFinite(w) || Math.abs(w - PROBE_SENTINEL_PX) < 1e-6) return null;
      return w;
    });
  } finally {
    probe.remove();
  }
}
