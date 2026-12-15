import { describe, expect, it } from 'vitest';
import { parseCssColor4 } from './colorSpace';
import { parseColor } from './tokenDict';

/**
 * 入力は Chrome 149 が getComputedStyle で実際に返した文字列 (2026-12-16 採取)。
 * 前半は tailwindcss.com / ui.shadcn.com / github.com の要素の色、後半は手で指定した値
 * (none を含む値、アルファつき、色域の外) を要素に当てて computed で読み直したもの。
 * 正解の rgb は、同じ色をアルファを外して Chrome の canvas に塗り、getImageData で読んだ画素。
 * 採取のスクリプトはリポジトリに入れていない (実サイトを開くため)。
 */
const CHROME_TABLE: Array<[string, [number, number, number], number]> = [
  ['oklab(0 0 0 / 0.05)', [0, 0, 0], 0.05],
  ['oklab(0.129999 -0.00404751 -0.027702 / 0.05)', [3, 7, 18], 0.05],
  ['oklab(0.129999 -0.00404751 -0.027702 / 0.02)', [3, 7, 18], 0.02],
  ['oklab(0.745991 -0.0970495 -0.127188 / 0.1)', [0, 188, 255], 0.1],
  ['lab(1.90334 0.278696 -5.48866)', [3, 7, 18], 1],
  ['lab(47.7841 -0.393182 -10.0268)', [106, 114, 130], 1],
  ['lab(35.164 -9.57692 -34.4068)', [0, 89, 138], 1],
  ['lab(35.6337 -1.58697 -10.8425)', [74, 85, 101], 1],
  ['lab(90.952 0 -0.0000119209)', [229, 229, 229], 1],
  ['lab(100 0 0)', [255, 255, 255], 1],
  ['lab(0 0 0)', [0, 0, 0], 1],
  ['lab(96.52 -0.0000298023 0.0000119209)', [245, 245, 245], 1],
  ['oklab(0.921998 -0.00000908971 0.0000215769 / 0.5)', [229, 229, 229], 0.5],
  ['oklab(0.555999 -0.00000530481 0.000012964 / 0.15)', [115, 115, 115], 0.15],
  ['oklab(0.921998 -0.00000908971 0.0000215769 / 0.9)', [229, 229, 229], 0.9],
  ['oklab(0.145 -0.00000143796 0.00000340492 / 0.7)', [10, 10, 10], 0.7],
  ['color(srgb 0.838902 0.90902 0.858824)', [214, 232, 219], 1],
  ['oklch(0.623 0.214 259.815)', [43, 127, 255], 1],
  ['oklch(0.7 0.4 150)', [0, 214, 0], 1],
  ['oklch(0.5 none 30)', [99, 99, 99], 1],
  ['lab(50 none 20)', [128, 118, 85], 1],
  ['lch(60 40 none)', [208, 115, 146], 1],
  ['lch(54 106 40)', [254, 0, 6], 1],
  ['oklab(0.6 0.1 -0.1 / 0.5)', [159, 99, 186], 0.5],
  ['color(srgb 0.2 0.4 0.6)', [51, 102, 153], 1],
  ['color(srgb 0.2 0.4 0.6 / 0.25)', [51, 102, 153], 0.25],
  ['color(srgb 1.2 -0.1 0.5)', [255, 0, 128], 1],
  ['oklab(0.825804 -0.0187721 -0.0625556)', [169, 201, 240], 1],
  ['oklch(0.9 0.05 100 / 0.3)', [229, 223, 186], 0.3],
];

describe('parseCssColor4: Chrome が返した文字列 → canvas の画素', () => {
  for (const [input, rgb, a] of CHROME_TABLE) {
    it(input, () => {
      const c = parseCssColor4(input);
      expect(c).not.toBeNull();
      // 2026-12-16 の採取では全件で画素まで一致した (差 0)。一致の判定の幅 COLOR_HIT (3) を
      // 頼らずに済むので、差を許さない
      expect([c!.r, c!.g, c!.b]).toEqual(rgb);
      expect(c!.a).toBeCloseTo(a, 5);
    });
  }
});

describe('parseCssColor4: 読まない形', () => {
  it.each(['color(display-p3 1 0 0)', 'lab(var(--x) 0 0)', 'oklch(from red l c h)', 'lab(1 2)', 'foo(1 2 3)'])('%s は null', (v) => {
    expect(parseCssColor4(v)).toBeNull();
  });
});

describe('parseColor: 既存の形の結果は変わらない', () => {
  it.each([
    ['#1976d2', { r: 25, g: 118, b: 210, a: 1 }],
    ['#fff', { r: 255, g: 255, b: 255, a: 1 }],
    ['#0000ff80', { r: 0, g: 0, b: 255, a: 128 / 255 }],
    ['rgb(25, 118, 210)', { r: 25, g: 118, b: 210, a: 1 }],
    ['rgba(0, 0, 0, 0.87)', { r: 0, g: 0, b: 0, a: 0.87 }],
    ['rgba(0, 0, 0, 0)', { r: 0, g: 0, b: 0, a: 0 }],
  ])('%s', (v, want) => {
    expect(parseColor(v)).toEqual(want);
  });

  it('hsl と名前の白と黒も読む (CSS変数の値に出る)', () => {
    expect(parseColor('hsl(210 50% 40%)')).toEqual({ r: 51, g: 102, b: 153, a: 1 });
    expect(parseColor('hsla(0,0%,100%,1)')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseColor('white')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseColor('transparent')).toBeNull();
  });
});
