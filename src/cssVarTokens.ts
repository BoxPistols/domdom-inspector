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
const RELATIVE_LENGTH = /\d(%|(?:vw|vh|vmin|vmax|dvh|svh|lvh|cqw|cqh|ch|ex)\b)|\d(?<!r)em\b/i;

/** 色として読めず、名前から長さの種類が分かり、相対単位でない値か (ブラウザに測らせる候補) */
function isLengthCandidate({ name, value }: CssVarEntry): boolean {
  if (!value || INTERNAL.test(name) || parseColor(value)) return false;
  return sizeCategoryOf(name) !== null && !RELATIVE_LENGTH.test(value);
}

/** ブラウザに測らせる必要のある変数 (px で書かれていない長さの候補)。測る要素をまとめて作るために使う */
export function lengthsToMeasure(entries: readonly CssVarEntry[]): CssVarEntry[] {
  return entries.filter((e) => isLengthCandidate(e) && !/^\d+(\.\d+)?px$/.test(e.value));
}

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

/**
 * 測る要素の中に置く子の幅。無効な値や幅のキーワードでは、要素の幅が子の幅に追従するので、
 * 2通りの子で測って幅が変われば長さではない。1通りの幅と見比べる方法は使えない:
 * ブラウザは幅を1/64pxに丸めるので指定した数と一致せず、許容誤差を広げると、
 * たまたま同じ幅の正当な長さまで消える
 */
const PROBE_CHILD_PX = [16, 48] as const;

/**
 * ページの `:root` の CSS 変数を読んで辞書にする。長さは見えない要素に `width: var(--x)` を
 * 当てて測る。長さでない値は、中に置いた子の幅への追従で見分ける (PROBE_CHILD_PX)。
 *
 * 測る要素は、ページの外で変数の数だけ組み立ててから `<html>` に 1 度だけ足し、測ったら外す。
 * ページの MutationObserver が受け取るのは、足すときと外すときの 2 件だけになる
 * (変数ごとに style を書き換えると、属性の変更として変数の数だけ記録が出る。github.com で
 * 1 回あたり約 400 件だった)。px で書かれていない長さの変数が無ければ何も足さない。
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
  const measured = new Map<string, number>();
  const targets = lengthsToMeasure(entries);
  if (targets.length) {
    const probe = doc.createElement('div');
    probe.style.cssText =
      'position:absolute;visibility:hidden;pointer-events:none;left:-99999px;top:0;width:0;height:0;overflow:hidden;contain:strict';
    const cells = targets.map(({ name }) => {
      const pair = PROBE_CHILD_PX.map((childPx) => {
        const cell = doc.createElement('div');
        cell.style.cssText = 'position:absolute;padding:0;border:0;box-sizing:content-box;height:0';
        cell.style.setProperty('width', `var(${name})`);
        const filler = doc.createElement('div');
        filler.style.cssText = `width:${childPx}px;height:0`;
        cell.appendChild(filler);
        probe.appendChild(cell);
        return cell;
      });
      return [name, pair] as const;
    });
    root.appendChild(probe);
    try {
      for (const [name, pair] of cells) {
        const [a, b] = pair.map((cell) => parseFloat(getComputedStyle(cell).width));
        if (Number.isFinite(a) && a === b) measured.set(name, a);
      }
    } finally {
      probe.remove();
    }
  }
  return parseCssVarTokens(entries, (name) => measured.get(name) ?? null);
}
