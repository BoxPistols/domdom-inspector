import { isMuiPath, isNodeModulesPath } from './source';
import type { Classification } from './types';

/**
 * コンポーネントを MUI / 自作 / サードパーティに分類する (FR-02)。
 * 優先順位: ソースパス (最も確実) > DOM の Mui* クラス > displayName ヒューリスティック。
 * classNames は Element 非依存のテスト容易性のため文字列配列で受ける。
 */
export function classify(
  name: string | null,
  sourcePath: string | null,
  classNames: readonly string[] = [],
): Classification {
  const muiByDom = classNames.some((c) => /^Mui[A-Z]/.test(c));
  const muiByName = !!name && /^Mui/.test(name);
  if (sourcePath) {
    if (isMuiPath(sourcePath)) return 'mui';
    // バンドラが依存をまとめたファイル (Viteのchunk-*.js等) はパスからMUIと分からない。
    // node_modules配下でMUIの手がかりがあればMUIとする。Styled(...) は他のライブラリも
    // 名乗れるので、ここでは根拠にしない
    if (isNodeModulesPath(sourcePath)) return muiByDom || muiByName ? 'mui' : 'third-party';
    return 'custom';
  }
  if (muiByDom || muiByName) return 'mui';
  // emotion/MUI の内部名 (Styled(...) 等) は MUI 寄りに判定
  if (name && /^Styled\(/.test(name)) return 'mui';
  if (name) return 'custom';
  return 'third-party';
}
