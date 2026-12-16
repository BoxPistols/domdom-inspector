import { describe, expect, it } from 'vitest';
import { boxValue, isColorValue, pickDesignStyle, toHex } from './designStyle';
import { lintSpacing } from './tokenLint';

const getter = (map: Record<string, string>) => (prop: string) => map[prop] ?? '';

describe('pickDesignStyle', () => {
  it('主要デザインプロパティを抽出し、既定値/ゼロ余白/none を除外する', () => {
    const props = pickDesignStyle(
      getter({
        color: 'rgb(51, 51, 51)',
        'background-color': 'rgb(255, 255, 255)',
        'font-size': '16px',
        'font-weight': '700',
        'line-height': 'normal', // 除外
        padding: '16px',
        margin: '0px', // 除外 (ゼロ余白)
        'border-radius': '8px',
        'box-shadow': 'none', // 除外
        gap: '0px 0px', // 除外
      }),
    );
    const labels = props.map((p) => p.label);
    expect(labels).toEqual(['color', 'bg', 'font', 'weight', 'padding', 'radius']);
    expect(props.find((p) => p.label === 'radius')?.value).toBe('8px');
  });

  it('transparent 背景と font-weight:400(既定) を除外する', () => {
    const props = pickDesignStyle(
      getter({
        color: 'rgb(0, 0, 0)',
        'background-color': 'rgba(0, 0, 0, 0)',
        'font-weight': '400',
      }),
    );
    expect(props.map((p) => p.label)).toEqual(['color']);
  });

  it('長い値は 48 文字 + … に省略し、rgb()/shadow の内部カンマは壊さない', () => {
    const long =
      'rgba(0, 0, 0, 0.2) 0px 2px 8px 0px, rgba(0, 0, 0, 0.1) 0px 1px 2px 0px';
    const props = pickDesignStyle(getter({ 'box-shadow': long }));
    const shadow = props.find((p) => p.label === 'shadow');
    expect(shadow?.value.endsWith('…')).toBe(true);
    expect(shadow?.value.length).toBe(49);
    expect(shadow?.value.startsWith('rgba(0, 0, 0, 0.2)')).toBe(true);
  });

  it('色は hex に整形する (rgb→#rrggbb)', () => {
    const props = pickDesignStyle(getter({ color: 'rgb(1, 2, 3)', 'background-color': 'rgb(255, 0, 16)' }));
    expect(props.find((p) => p.label === 'color')?.value).toBe('#010203');
    expect(props.find((p) => p.label === 'bg')?.value).toBe('#ff0010');
  });

  it('半透明 rgba は色を落とさずそのまま残す', () => {
    const props = pickDesignStyle(getter({ color: 'rgba(0, 0, 0, 0.5)' }));
    expect(props[0].value).toBe('rgba(0, 0, 0, 0.5)');
  });

  it('getVar 未指定なら varName は付かない (後方互換)', () => {
    const props = pickDesignStyle(getter({ color: 'rgb(1, 2, 3)' }));
    expect(props[0].varName).toBeUndefined();
    expect(props[0].ambiguous).toBeUndefined();
  });

  it('getVar を渡すと宣言変数名を DesignProp に添える', () => {
    const props = pickDesignStyle(
      getter({ color: 'rgb(1, 2, 3)', padding: '8px 12px' }),
      (label) =>
        label === 'color'
          ? { name: '--text', names: ['--text'], ambiguous: false }
          : label === 'padding'
            ? { name: '--sp-2', names: ['--sp-2', '--sp-3'], ambiguous: true }
            : null,
    );
    const color = props.find((p) => p.label === 'color');
    expect(color?.varName).toBe('--text');
    expect(color?.ambiguous).toBeUndefined();
    expect(color?.value).toBe('#010203'); // 生値も維持

    const padding = props.find((p) => p.label === 'padding');
    expect(padding?.varName).toBe('--sp-2');
    expect(padding?.ambiguous).toBe(true);
    expect(padding?.varNames).toEqual(['--sp-2', '--sp-3']);
  });
});

describe('isColorValue', () => {
  it('#hex / rgb() / rgba() をスウォッチ対象と判定する', () => {
    expect(isColorValue('#1976d2')).toBe(true);
    expect(isColorValue('#fff')).toBe(true);
    expect(isColorValue('rgb(25, 118, 210)')).toBe(true);
    expect(isColorValue('rgba(0, 0, 0, 0.5)')).toBe(true);
  });

  it('キーワード・数値・px・shadow 複合値は対象外と判定する', () => {
    expect(isColorValue('normal')).toBe(false);
    expect(isColorValue('400')).toBe(false);
    expect(isColorValue('14px')).toBe(false);
    expect(isColorValue('8px 16px')).toBe(false);
    // box-shadow の複合値 (色 + オフセット) はスウォッチにしない
    expect(isColorValue('rgba(0, 0, 0, 0.2) 0px 2px 8px 0px')).toBe(false);
  });
});

describe('boxValue: auto と書かれた辺を px に直さない', () => {
  const SIDES = ['margin-top', 'margin-right', 'margin-bottom', 'margin-left'];
  /** computed = getComputedStyle の 4 辺、specified = computedStyleMap の 4 辺 (null なら API が無い環境) */
  const read = (margin: string, computed: string[], specified: string[] | null) =>
    boxValue(
      (specified
        ? { computedStyleMap: () => new Map(SIDES.map((side, i) => [side, specified[i]])) }
        : {}) as unknown as Element,
      { getPropertyValue: (p: string) => (p === 'margin' ? margin : computed[SIDES.indexOf(p)]) } as CSSStyleDeclaration,
      'margin',
    );

  // 値は Chrome 149 の実測 (画面の幅 1003px、要素の幅 101px)
  it.each([
    ['margin: 0 auto', '0px 451px', ['0px', '451px', '0px', '451px'], ['0px', 'auto', '0px', 'auto'], '0px auto'],
    ['margin-left: auto', '0px 0px 0px 902px', ['0px', '0px', '0px', '902px'], ['0px', '0px', '0px', 'auto'], '0px 0px 0px auto'],
    ['flex の中の margin: auto', '10.5px 451px', ['10.5px', '451px', '10.5px', '451px'], ['auto', 'auto', 'auto', 'auto'], 'auto'],
    ['上下が違う', '8px 451px 16px', ['8px', '451px', '16px', '451px'], ['8px', 'auto', '16px', 'auto'], '8px auto 16px'],
  ])('%s', (_name, margin, computed, specified, want) => {
    const value = read(margin, computed, specified);
    expect(value).toBe(want);
    expect(lintSpacing([{ label: 'margin', value }])).toEqual([]);
  });

  it('auto と一緒に書かれた px は、今までどおり倍数の検査にかける', () => {
    const value = read('13px 451px', ['13px', '451px', '13px', '451px'], ['13px', 'auto', '13px', 'auto']);
    expect(lintSpacing([{ label: 'margin', value }])[0].offGrid).toEqual([13]);
  });

  it('auto が無いときと、書かれた値を読めないときは、計算後の値のまま', () => {
    const px = ['0px', '451px', '0px', '451px'];
    expect(read('0px 451px', px, px)).toBe('0px 451px');
    expect(read('0px 451px', px, null)).toBe('0px 451px');
  });

  it('余りが 0 の auto は 0px のまま返し、ゼロ余白として表示から外れる', () => {
    expect(read('0px', ['0px', '0px', '0px', '0px'], ['auto', 'auto', 'auto', 'auto'])).toBe('0px');
  });

  it.each([
    ['片側だけ', '0px 0px 0px 70.2031px', ['0px', '0px', '0px', '70.2031px'], ['0px', '0px', '0px', '7%'], '0px 0px 0px 7% (70.2px)'],
    ['auto と混在', '0px 451px 0px 70.2031px', ['0px', '451px', '0px', '70.2031px'], ['0px', 'auto', '0px', '7%'], '0px auto 0px 7% (70.2px)'],
    ['負の値', '0px 0px 0px -70.2031px', ['0px', '0px', '0px', '-70.2031px'], ['0px', '0px', '0px', '-7%'], '0px 0px 0px -7% (-70.2px)'],
    ['割り切れない %', '334.328px', Array(4).fill('334.328px'), Array(4).fill('33.3333%'), '33.33% (334.3px)'],
  ])('%% の辺は書かれた値と計算後の px を並べ、検査から外す: %s', (_name, margin, computed, specified, want) => {
    const value = read(margin, computed as string[], specified as string[]);
    expect(value).toBe(want);
    expect(lintSpacing([{ label: 'margin', value }])).toEqual([]);
  });

  it('calc() などは今までどおり計算後の px のまま', () => {
    expect(read('71px', Array(4).fill('71px'), Array(4).fill('calc(7% + 1px)'))).toBe('71px');
  });

  it('% が続いて長くなっても、後ろに書かれた px は検査から漏れない', () => {
    const value = '12.35% (123.5px) 11.35% (113.5px) 10.35% (103.5px) 13px';
    const [prop] = pickDesignStyle((p) => (p === 'padding' ? value : ''));
    expect(prop.value).toBe(value);
    expect(lintSpacing([prop])[0].offGrid).toEqual([13]);
  });
});

describe('toHex: Chrome が computed で返す色の形を、読める形にする', () => {
  // 入力は Chrome 149 が tailwindcss.com / ui.shadcn.com / github.com で返した値 (colorSpace.test.ts と同じ採取)
  it.each([
    ['lab(1.90334 0.278696 -5.48866)', '#030712'],
    ['lab(35.6337 -1.58697 -10.8425)', '#4a5565'],
    ['oklch(0.623 0.214 259.815)', '#2b7fff'],
    ['color(srgb 0.838902 0.90902 0.858824)', '#d6e8db'],
    ['rgb(25, 118, 210)', '#1976d2'],
  ])('不透明: %s → %s', (input, want) => {
    expect(toHex(input)).toBe(want);
  });

  it('半透明の lab / oklab は rgba() にする。元から rgba() の値はそのまま', () => {
    expect(toHex('oklab(0.129999 -0.00404751 -0.027702 / 0.075)')).toBe('rgba(3, 7, 18, 0.075)');
    expect(toHex('rgba(0, 0, 0, 0.87)')).toBe('rgba(0, 0, 0, 0.87)');
  });

  it('読めない形はそのまま', () => {
    expect(toHex('color(display-p3 1 0 0)')).toBe('color(display-p3 1 0 0)');
    expect(toHex('currentcolor')).toBe('currentcolor');
  });

  it('pickDesignStyle は直した値を出し、元の値を rawValue に残す。rgb() から直したときは残さない', () => {
    const props = pickDesignStyle(
      getter({ color: 'lab(1.90334 0.278696 -5.48866)', 'background-color': 'rgb(255, 255, 255)' }),
    );
    expect(props.find((p) => p.label === 'color')).toMatchObject({ value: '#030712', rawValue: 'lab(1.90334 0.278696 -5.48866)' });
    expect(props.find((p) => p.label === 'bg')?.rawValue).toBeUndefined();
  });
});
