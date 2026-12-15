import type { Classification, Settings, UiStrings } from './types';

/** 分類 (mui/custom/third-party) → 表示色。Settings.colors から解決。overlay と各ビルダーで共用 */
export function colorFor(classification: Classification, colors: Settings['colors']): string {
  return classification === 'mui'
    ? colors.mui
    : classification === 'custom'
      ? colors.custom
      : colors.thirdParty;
}

/** 分類 (mui/custom/third-party) → 表示形状クラス。a11y: 色以外の手がかり */
export function shapeClassFor(classification: Classification): string {
  return classification === 'mui'
    ? 'circle'
    : classification === 'custom'
      ? 'square'
      : 'diamond';
}

// DesignProp.label は内部 id (tokenLint の判定キー) のまま変えず、表示層でデザイナー向け名に解決する
const DESIGN_LABEL_KEYS: Record<string, keyof UiStrings | undefined> = {
  color: 'dsColor',
  bg: 'dsBg',
  font: 'dsFont',
  weight: 'dsWeight',
  lh: 'dsLineHeight',
  padding: 'dsPadding',
  margin: 'dsMargin',
  radius: 'dsRadius',
  shadow: 'dsShadow',
  gap: 'dsGap',
};

/** DesignProp.label (内部 id) → デザイナー向け表示名。未知 id はそのまま */
export function designLabel(label: string, strings: UiStrings): string {
  const key = DESIGN_LABEL_KEYS[label];
  return key ? strings[key] : label;
}

/**
 * badge の props 表示件数を情報量設定で決める純ロジック。
 * compact=表示なし / normal=先頭 4 件 / detailed=全件。
 */
export function visibleProps<T>(entries: T[], detail: 'compact' | 'normal' | 'detailed'): T[] {
  return detail === 'compact' ? [] : detail === 'detailed' ? entries : entries.slice(0, 4);
}

/** バッジ配置の計算に使う矩形 (DOMRect の必要な部分だけ) */
export interface BadgeAnchor {
  left: number;
  top: number;
  bottom: number;
}

export interface BadgeSize {
  width: number;
  height: number;
}

export interface Viewport {
  width: number;
  height: number;
}

/** バッジが重なってはいけない矩形 (右下の常設ピル) */
export interface AvoidRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** バッジとビューポート端の最小間隔 */
const BADGE_MARGIN = 4;

/**
 * ホバー要素に対するバッジの配置を決める純関数。
 * 縦は「上に置けるなら上、置けなければ下」。横は要素の左端に揃える。
 * どちらも**ビューポート内に収まるようクランプする** — クランプが無いと、右端や下端に近い
 * 要素をホバーしたときにバッジが画面外へ出て内容が読めなくなる (position: fixed のため
 * スクロールでも追えない)。バッジがビューポートより大きい場合は左上を優先して表示する。
 */
export function clampBadgePosition(
  anchor: BadgeAnchor,
  badge: BadgeSize,
  viewport: Viewport,
  avoid?: AvoidRect,
): { left: number; top: number } {
  const maxLeft = viewport.width - badge.width - BADGE_MARGIN;
  const left = Math.max(BADGE_MARGIN, Math.min(anchor.left, maxLeft));

  // 上に十分な余白があれば要素の上、無ければ下に置く
  const preferAbove = anchor.top > badge.height + 8;
  const rawTop = preferAbove ? anchor.top - badge.height - 4 : anchor.bottom + 6;
  const maxTop = viewport.height - badge.height - BADGE_MARGIN;
  const top = Math.max(BADGE_MARGIN, Math.min(rawTop, maxTop));

  if (!avoid || !overlaps({ left, top, width: badge.width, height: badge.height }, avoid)) {
    return { left, top };
  }
  // 右下の常設ピルに重なると、バッジの下端かピルの終了ボタンが隠れる。
  // ピルの上か左のうち、動かす距離が短いほうへ逃がす。どちらも画面に入らなければそのまま
  const candidates: { left: number; top: number }[] = [];
  const aboveTop = avoid.top - badge.height - BADGE_MARGIN;
  if (aboveTop >= BADGE_MARGIN) candidates.push({ left, top: aboveTop });
  const leftOf = avoid.left - badge.width - BADGE_MARGIN;
  if (leftOf >= BADGE_MARGIN) candidates.push({ left: leftOf, top });
  if (candidates.length === 0) return { left, top };
  const dist = (p: { left: number; top: number }) => Math.abs(p.left - left) + Math.abs(p.top - top);
  return candidates.reduce((a, b) => (dist(b) < dist(a) ? b : a));
}

function overlaps(
  b: { left: number; top: number; width: number; height: number },
  r: AvoidRect,
): boolean {
  return b.left < r.right && b.left + b.width > r.left && b.top < r.bottom && b.top + b.height > r.top;
}
