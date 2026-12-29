import { describe, expect, it } from 'vitest';
import { lengthsToMeasure, parseCssVarTokens, sizeCategoryOf, spacingMultipleName, SPACING_MULTIPLES } from './cssVarTokens';
import { matchColor, matchSize, mergeTokenDicts, type TokenDict } from './tokenDict';

/** rem を 16px、calc(a * b) を掛け算で読むだけの、ブラウザの代わり */
const fakeLength = (_name: string, value: string): number | null => {
  const rem = value.match(/^(\d+(?:\.\d+)?)rem$/);
  if (rem) return parseFloat(rem[1]) * 16;
  const calc = value.match(/^calc\((\d+(?:\.\d+)?)rem \* (\d+(?:\.\d+)?)\)$/);
  if (calc) return parseFloat(calc[1]) * 16 * parseFloat(calc[2]);
  return null;
};

const parse = (vars: Record<string, string>) =>
  parseCssVarTokens(
    Object.entries(vars).map(([name, value]) => ({ name, value })),
    fakeLength,
  );

describe('sizeCategoryOf: 名前から長さの種類を決める', () => {
  it.each([
    ['--spacing', 'space'],
    ['--space-4', 'space'],
    ['--stack-gap-normal', 'space'],
    ['--radius-md', 'radius'],
    ['--rounded-lg', 'radius'],
    ['--text-base', 'font'],
    ['--font-size-sm', 'font'],
    ['--text-base--line-height', null],
    ['--font-weight-bold', null],
    ['--tracking-wide', null],
    ['--container-md', null],
    ['--base-size-16', null],
    ['--header-height', null],
  ])('%s → %s', (name, want) => {
    expect(sizeCategoryOf(name)).toBe(want);
  });
});

describe('parseCssVarTokens', () => {
  it('Tailwind v4 の形: 色は oklch、余白は --spacing の倍数を足す', () => {
    const dict = parse({
      '--color-blue-500': 'oklch(62.3% 0.214 259.815)',
      '--spacing': '0.25rem',
      '--radius-md': '0.375rem',
      '--text-sm': '0.875rem',
      '--text-sm--line-height': 'calc(1.25 / 0.875)',
      '--font-weight-bold': '700',
      '--tw-ring-color': '#000',
      '--container-md': '28rem',
    });
    expect(dict.colors.map((c) => c.name)).toEqual(['--color-blue-500']);
    expect(dict.colors[0]).toMatchObject({ r: 43, g: 127, b: 255, a: 1 });
    const direct = dict.sizes.filter((s) => !s.name.startsWith('--spacing ×'));
    expect(direct).toEqual([
      { name: '--spacing', px: 4, category: 'space' },
      { name: '--radius-md', px: 6, category: 'radius' },
      { name: '--text-sm', px: 14, category: 'font' },
    ]);
    const multiples = dict.sizes.filter((s) => s.name.startsWith('--spacing ×'));
    expect(multiples).toHaveLength(SPACING_MULTIPLES.length);
    expect(multiples.find((s) => s.px === 16)?.name).toBe(spacingMultipleName(4));
    expect(multiples.find((s) => s.px === 2)?.name).toBe(spacingMultipleName(0.5));
    expect(Math.max(...multiples.map((s) => s.px))).toBe(384);
  });

  it('padding 16px は「--spacing × 4」に一致し、変数名の一致と区別できる', () => {
    const dict = parse({ '--spacing': '0.25rem' });
    expect(matchSize(dict, 16, 'space')).toEqual({ hit: '--spacing × 4', nearest: null });
    expect(matchSize(dict, 4, 'space')).toEqual({ hit: '--spacing', nearest: null });
    // 0.5 刻みは 3.5 まで。4.5 (18px) は一致しない
    expect(matchSize(dict, 18, 'space')?.hit).toBeNull();
  });

  it('同じ値なら、倍数より変数を直接使った名前を出す', () => {
    const dict = parse({ '--spacing': '4px', '--space-4': '16px' });
    expect(matchSize(dict, 16, 'space')?.hit).toBe('--space-4');
  });

  it('--spacing が無いページには倍数を足さない', () => {
    const dict = parse({ '--space-2': '8px' });
    expect(dict.sizes).toEqual([{ name: '--space-2', px: 8, category: 'space' }]);
  });

  it('名前から種類が分からない長さ、相対単位、0 と負、単位の無い数は入れない', () => {
    const dict = parse({
      '--header-height': '64px',
      '--space-fluid': '2vw',
      '--space-half': '50%',
      '--space-em': '1.5em',
      '--space-0': '0px',
      '--space-unitless': '2',
    });
    expect(dict.sizes).toEqual([]);
  });

  it('透明と読めない値の色は入れない', () => {
    const dict = parse({ '--c-clear': 'rgba(0, 0, 0, 0)', '--c-p3': 'color(display-p3 1 0 0)', '--c-ok': '#1976d2' });
    expect(dict.colors.map((c) => c.name)).toEqual(['--c-ok']);
  });

  it('要素の色が lab() で返っても、hex の変数に一致する', () => {
    const dict = parse({ '--background': '#ffffff' });
    expect(matchColor(dict, 'lab(100 0 0)')).toEqual({ hit: '--background', nearest: null });
  });

  it('MUI のテーマを先に置くと、同じ値のときは MUI の名前が勝つ', () => {
    const mui: TokenDict = {
      colors: [{ name: 'palette.primary.main', r: 25, g: 118, b: 210, a: 1 }],
      sizes: [{ name: 'spacing(2)', px: 16, category: 'space' }],
    };
    const merged = mergeTokenDicts(mui, parse({ '--mui-primary': '#1976d2', '--spacing': '4px' }));
    expect(matchColor(merged, 'rgb(25, 118, 210)')?.hit).toBe('palette.primary.main');
    expect(matchSize(merged, 16, 'space')?.hit).toBe('spacing(2)');
  });
});

describe('同じ値の CSS 変数が並んだときの名前の選び方 (GitHub の Primer で実測した並び)', () => {
  const dict = parse({
    '--codeMirror-matchingBracket-fgColor': '#1f2328',
    '--fgColor-default': '#1f2328',
    '--bgColor-white': '#ffffff',
    '--fgColor-onEmphasis': '#ffffff',
  });

  it('文字の色には fg の名前、背景には bg の名前を出す', () => {
    expect(matchColor(dict, 'rgb(255, 255, 255)', 'color')?.hit).toBe('--fgColor-onEmphasis');
    expect(matchColor(dict, 'rgb(255, 255, 255)', 'bg')?.hit).toBe('--bgColor-white');
  });

  it('役割が同じなら短い名前を出す', () => {
    expect(matchColor(dict, 'rgb(31, 35, 40)', 'color')?.hit).toBe('--fgColor-default');
  });

  it('MUI の名前が一致すれば、役割の合う CSS 変数があっても MUI の名前を出す', () => {
    const mui: TokenDict = { colors: [{ name: 'palette.primary.main', r: 255, g: 255, b: 255, a: 1 }], sizes: [] };
    expect(matchColor(mergeTokenDicts(mui, dict), 'rgb(255, 255, 255)', 'color')?.hit).toBe('palette.primary.main');
  });
});

describe('lengthsToMeasure: ブラウザに測らせる変数だけを選ぶ', () => {
  it('px・色・種類の分からない名前・相対単位・Tailwind の内部用は測らない', () => {
    const entries = Object.entries({
      '--spacing': '0.25rem',
      '--radius-md': 'calc(0.25rem * 1.5)',
      '--space-2': '8px',
      '--color-red': '#f00',
      '--header-height': '4rem',
      '--space-fluid': '2vw',
      '--space-pct': 'calc(50% + 28px)',
      '--tw-space-x-reverse': '0',
    }).map(([name, value]) => ({ name, value }));
    expect(lengthsToMeasure(entries).map((e) => e.name)).toEqual(['--spacing', '--radius-md']);
  });
});
