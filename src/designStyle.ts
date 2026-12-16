import { collectAuthoredInfo, type VarMatch } from './cssVars';
import { parseColor } from './tokenDict';
import type { DesignProp } from './types';

// production ビルドでは Fiber の dev フィールドが剥がれるが、computed style は常に取れる。
// デザイナー向けに「見た目」を構成する主要プロパティを curate して抽出する (FR-23 の一部)。
// cssVars.ts が label↔prop 対応を参照するため export する。
export const PROPS: { prop: string; label: string; skip?: (v: string) => boolean }[] = [
  { prop: 'color', label: 'color' },
  {
    prop: 'background-color',
    label: 'bg',
    skip: (v) => v === 'rgba(0, 0, 0, 0)' || v === 'transparent',
  },
  { prop: 'font-size', label: 'font' },
  { prop: 'font-weight', label: 'weight', skip: (v) => v === '400' || v === 'normal' },
  { prop: 'line-height', label: 'lh', skip: (v) => v === 'normal' },
  { prop: 'padding', label: 'padding', skip: isZero },
  { prop: 'margin', label: 'margin', skip: isZero },
  { prop: 'border-radius', label: 'radius', skip: isZero },
  { prop: 'box-shadow', label: 'shadow', skip: (v) => v === 'none' },
  { prop: 'gap', label: 'gap', skip: (v) => v === 'normal' || isZero(v) },
];

function isZero(v: string): boolean {
  // "0px" / "0px 0px" / "0px 0px 0px 0px" をゼロ余白として除外
  return /^(0px\s*)+$/.test(v.trim());
}

function shorten(v: string): string {
  // 長すぎる値のみ省略 (rgb()/box-shadow の内部カンマを壊さないため分割はしない)
  return v.length > 48 ? `${v.slice(0, 48)}…` : v;
}

/**
 * スウォッチ描画できる色値か。色パースの真実は tokenDict.parseColor に一本化しつつ、
 * rgb() 系は中身の数値まで見ずに許容する (スウォッチは style.background に生値を渡すだけ
 * なので、パーセント表記等の合成値でもブラウザ側で描画できるため)。
 * ただし括弧を含む入れ子 (`rgb(var(--x))`) と box-shadow の複合値は全文アンカーで弾く。
 */
export function isColorValue(v: string): boolean {
  const t = v.trim();
  // 全文アンカー必須: shadow 複合値 (`rgba(...) 0px 2px …`) をスウォッチにしない
  return parseColor(t) !== null || /^rgba?\([^)]*\)$/i.test(t);
}

/**
 * 色の値を、デザイナーが読める形にする。不透明なら #rrggbb、半透明なら rgba(r, g, b, a)。
 * rgb() に加えて、lab() / lch() / oklab() / oklch() / color(srgb) も直す。Chrome はこれらの形で
 * 書いた色を computed でもそのまま返すので、Tailwind v4 のページでは
 * `lab(1.90334 0.278696 -5.48866)` のような値がバッジに出ていた。
 * sRGB の外の色は各チャンネルを切り詰めた値になる (元の値は DesignProp.rawValue に残す)。
 * 半透明の rgba() と、読めない値はそのまま返す
 */
export function toHex(v: string): string {
  const t = v.trim();
  const modern = /^(lab|lch|oklab|oklch|color)\([^()]*\)$/i.test(t);
  if (!modern && !/^rgba?\([^)]*\)$/i.test(t)) return v;
  const c = parseColor(t);
  if (!c) return v;
  if (c.a < 1) return modern ? `rgba(${c.r}, ${c.g}, ${c.b}, ${+c.a.toFixed(3)})` : v; // rgba() は情報を落とさずそのまま
  const hex = [c.r, c.g, c.b].map((n) => n.toString(16).padStart(2, '0')).join('');
  return `#${hex}`;
}

/**
 * getter (prop → 値) から主要デザインプロパティを抽出する純関数。
 * 既定値・ゼロ余白・none は除外してノイズを減らす。テスト容易性のため getter を受ける。
 * getVar (label → 宣言 CSS 変数) を渡すと、宣言された変数名を DesignProp に添える (省略時は従来動作)。
 */
export function pickDesignStyle(
  get: (prop: string) => string,
  getVar?: (label: string) => VarMatch | null,
  getOrigin?: (label: string) => DesignProp['origin'],
): DesignProp[] {
  const out: DesignProp[] = [];
  for (const { prop, label, skip } of PROPS) {
    const value = (get(prop) || '').trim();
    if (!value) continue;
    if (skip && skip(value)) continue;
    // 色系は hex に整形してデザイナーに読みやすく
    const formatted = label === 'color' || label === 'bg' ? toHex(value) : value;
    // 余白は省略しない。% の辺は `7% (70.2px)` と長くなり、途中で切ると後ろの辺の px が検査から漏れる
    const isBox = label === 'margin' || label === 'padding';
    const dp: DesignProp = { label, value: isBox ? formatted : shorten(formatted) };
    // rgb() 以外の形から直したときは、元の値を固定中のバッジに出せるよう残す
    if (formatted !== value && !/^rgba?\(/i.test(value)) dp.rawValue = value;
    const v = getVar?.(label);
    if (v) {
      dp.varName = v.name;
      if (v.ambiguous) {
        dp.ambiguous = true;
        dp.varNames = v.names;
      }
    }
    const o = getOrigin?.(label);
    if (o) dp.origin = o;
    out.push(dp);
  }
  return out;
}

const BOX_SIDES = ['top', 'right', 'bottom', 'left'] as const;

/** 4 辺 (上・右・下・左) の値を CSS の省略記法にまとめる */
function boxShorthand([top, right, bottom, left]: string[]): string {
  if (right !== left) return `${top} ${right} ${bottom} ${left}`;
  if (top !== bottom) return `${top} ${right} ${bottom}`;
  return top !== right ? `${top} ${right}` : top;
}

/** 1 辺の値。auto は auto、% は `7% (70.2px)`、それ以外は計算後の値 */
function boxSideValue(specified: string | undefined, computed: string): string {
  if (specified === 'auto') return 'auto';
  const percent = /^(-?\d+(?:\.\d+)?)%$/.exec(specified ?? '');
  if (!percent || Number(percent[1]) === 0) return computed;
  const px = parseFloat(computed);
  if (!Number.isFinite(px)) return computed;
  return `${+Number(percent[1]).toFixed(2)}% (${+px.toFixed(1)}px)`;
}

/**
 * margin / padding の値。auto と % で書かれた辺は、書かれた形が分かるように返す。
 * getComputedStyle はどちらも px に直して返す (`margin: 0 auto` が `0px 451px`、`7%` が `70.2031px`)。
 * これは画面や親の幅で決まり、作り手が選んだ px ではないので、倍数やトークンと比べてはいけない。
 * % は計算後の px にも意味があるので括弧で添える (tokenLint.extractPxValues は括弧の中を読まない)。
 *
 * computedStyleMap はレイアウト前の値を返すので、別オリジンの CSS で書かれた値も分かる。
 * 使えない環境では、今までどおり px を返す
 */
export function boxValue(element: Element, cs: CSSStyleDeclaration, prop: 'margin' | 'padding'): string {
  const computed = cs.getPropertyValue(prop).trim();
  if (!computed || isZero(computed)) return computed;
  try {
    const map = element.computedStyleMap();
    const before = BOX_SIDES.map((side) => cs.getPropertyValue(`${prop}-${side}`).trim());
    const after = BOX_SIDES.map((side, i) => boxSideValue(map.get(`${prop}-${side}`)?.toString(), before[i]));
    return after.some((v, i) => v !== before[i]) ? boxShorthand(after) : computed;
  } catch {
    return computed;
  }
}

/**
 * 実 DOM 要素の computed style から主要デザインプロパティを抽出。
 * 併せて「宣言された CSS 変数名」(Tier1 authored) を回収し添える。CSSOM 走査が
 * 失敗しても computed のみで縮退する (production/クロスオリジンで壊さない)。
 *
 * withVars / withOrigin を**別々に**受ける理由: 両者の供給元は同じ CSSOM 全走査
 * (cssVars.collectAuthoredInfo) で、これが計測の最大コスト。以前は withOrigin=false でも
 * 常に走査しており、来歴予算 (ORIGIN_BUDGET_MS) を超えた後もコストを払って結果だけ
 * 捨てていた = 「遅い上に来歴が消える」二重損。どちらも不要なら走査自体を行わない。
 */
export function extractDesignStyle(
  element: Element,
  opts: { withOrigin?: boolean; withVars?: boolean } = {},
): DesignProp[] {
  const cs = getComputedStyle(element);
  // 既定は従来動作 (バッジ表示は変数名を必要とし、来歴は使わない)
  const withVars = opts.withVars ?? true;
  const withOrigin = opts.withOrigin ?? false;
  let info: Map<string, { origin: DesignProp['origin']; varMatch: VarMatch | null }> | null = null;
  if (withVars || withOrigin) {
    try {
      info = collectAuthoredInfo(element);
    } catch {
      info = null;
    }
  }
  return pickDesignStyle(
    (prop) => (prop === 'margin' || prop === 'padding' ? boxValue(element, cs, prop) : cs.getPropertyValue(prop)),
    withVars && info ? (label) => info.get(label)?.varMatch ?? null : undefined,
    // 来歴はページ全体スキャンでのみ使う。バッジ表示では不要なので既定では付けない
    withOrigin ? (label) => info?.get(label)?.origin ?? 'unknown' : undefined,
  );
}
