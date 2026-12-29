import { describe, expect, it } from 'vitest';
import { parseVarNames, resolveNesting, specificity, splitSelectorList } from './cssVars';

// CSSOM 走査 (collectAuthoredVars) は Chrome 依存挙動 (var 入り shorthand の非展開等) のため
// e2e (実 Chromium) で検証する。ここでは純ロジックのみ機械テストする。

describe('parseVarNames (authored 値からの CSS 変数名抽出)', () => {
  it('単一 var を抽出する', () => {
    expect(parseVarNames('var(--text)')).toEqual({
      name: '--text',
      names: ['--text'],
      ambiguous: false,
    });
  });

  it('フォールバック付き var も名前を取る', () => {
    expect(parseVarNames('var(--space, 16px)')).toEqual({
      name: '--space',
      names: ['--space'],
      ambiguous: false,
    });
  });

  it('calc/color-mix 内の var も拾う', () => {
    expect(parseVarNames('calc(var(--x) + 2px)')?.name).toBe('--x');
    expect(parseVarNames('color-mix(in srgb, var(--a), var(--b))')).toEqual({
      name: '--a',
      names: ['--a', '--b'],
      ambiguous: true,
    });
  });

  it('shorthand で side 別変数は複数 = ambiguous', () => {
    expect(parseVarNames('var(--sp-2) var(--sp-3)')).toEqual({
      name: '--sp-2',
      names: ['--sp-2', '--sp-3'],
      ambiguous: true,
    });
  });

  it('同一変数の重複は 1 件に畳む (ambiguous でない)', () => {
    expect(parseVarNames('var(--sp) var(--sp)')).toEqual({
      name: '--sp',
      names: ['--sp'],
      ambiguous: false,
    });
  });

  it('var を含まない生値は null', () => {
    expect(parseVarNames('#eaedf4')).toBeNull();
    expect(parseVarNames('13px 16px')).toBeNull();
    expect(parseVarNames('')).toBeNull();
  });
});

describe('specificity (簡易 cascade 勝者推定)', () => {
  it('id > class > type の順で重い', () => {
    expect(specificity('#a')).toBeGreaterThan(specificity('.a'));
    expect(specificity('.a')).toBeGreaterThan(specificity('div'));
  });

  it('class/属性/擬似クラスは同じ桁で加算される', () => {
    expect(specificity('.a.b')).toBeGreaterThan(specificity('.a'));
    expect(specificity('.a[data-x]')).toBeGreaterThan(specificity('.a'));
    expect(specificity('.a:hover')).toBeGreaterThan(specificity('.a'));
  });

  it('子孫結合子は type を合算 (結合子自体は数えない)', () => {
    // section span = type 2 個
    expect(specificity('section span')).toBe(specificity('div p'));
    expect(specificity('.card > .body')).toBe(specificity('.a.b'));
  });
});

describe('specificity — 関数型疑似クラス (誤答の直接原因だった)', () => {
  it(':where() は 0 を寄与し、引数の中身も数えない', () => {
    // 以前は :where(#hero) を「id + 疑似クラス」= 10100 と数えていたため、
    // **実際には効いていない :where() の宣言が本物のクラス宣言に勝ち**、
    // 由来でない CSS 変数名を「由来」として表示していた
    expect(specificity(':where(#hero) .card')).toBe(specificity('.card'));
    expect(specificity(':where(.a, #b, div) p')).toBe(specificity('p'));
    expect(specificity(':where(#hero)')).toBe(0);
  });

  it(':is() / :not() は引数の最大を採る (仕様どおり)', () => {
    expect(specificity(':is(.a, #b)')).toBe(specificity('#b'));
    expect(specificity(':not(.card)')).toBe(specificity('.card'));
    expect(specificity('div:is(.a, .b)')).toBe(specificity('div.a'));
  });

  it(':where() の中に :is() が入っていても 0 のまま', () => {
    expect(specificity(':where(:is(#a, #b))')).toBe(0);
  });

  it('壊れたセレクタ (閉じ括弧なし) で無限ループしない', () => {
    expect(() => specificity(':where(.a')).not.toThrow();
    expect(() => specificity(':is(:is(:is(')).not.toThrow();
  });

  it('実務で効く比較: :where で包んだリセットはコンポーネント宣言に負ける', () => {
    // Tailwind preflight や MUI の CssBaseline が :where() を使う典型
    const reset = specificity(':where(button, input)');
    const component = specificity('.MuiButton-root');
    expect(reset).toBeLessThan(component);
  });
});

describe('splitSelectorList: 最上位のカンマだけで分ける', () => {
  it.each([
    ['.a, .b', ['.a', '.b']],
    ['#one:is(.a,.b), .c', ['#one:is(.a,.b)', '.c']],
    [':not(:is(.a, .b), .c) p', [':not(:is(.a, .b), .c) p']],
    ['[data-x="a,b"], .c', ['[data-x="a,b"]', '.c']],
    ['[data-x=")"], .c', ['[data-x=")"]', '.c']],
    ['.w-\\[1\\,2\\], .c', ['.w-\\[1\\,2\\]', '.c']],
  ])('%s', (list, want) => {
    expect(splitSelectorList(list)).toEqual(want);
  });
});

describe('resolveNesting: & を親のセレクターに置き換える', () => {
  it.each([
    ['&:hover', '.a', ':is(.a):hover'],
    ['& .in', '.a, #b', ':is(.a, #b) .in'],
    ['.dark &', '.a', '.dark :is(.a)'],
    ['.in', '.a', ':is(.a) .in'],
    ['&[href="?a&b"]', '.a', ':is(.a)[href="?a&b"]'],
    ['.x', null, '.x'],
  ])('%s (親: %s)', (selector, parent, want) => {
    expect(resolveNesting(selector, parent)).toBe(want);
  });

  it('重なった並びで長くなりすぎたら、際限なく伸ばさずに例外にする', () => {
    let scope = '.a, .b, .c';
    expect(() => {
      for (let depth = 0; depth < 30; depth += 1) {
        scope = ['&.a', '&.b', '&.c'].map((s) => resolveNesting(s, scope)).join(', ');
      }
    }).toThrow();
    expect(scope.length).toBeLessThan(100_000);
  });

  it('詳細度は親の並びの最大になる', () => {
    expect(specificity(resolveNesting('&:hover', '.a, #b'))).toBe(specificity('#b:hover'));
  });
});

describe('specificity: 記号を含む値と名前', () => {
  it('属性の値の # . : を、IDやクラスと数えない', () => {
    expect(specificity('[href="#section"]')).toBe(specificity('.a'));
    expect(specificity(':is([href="#section"], .link)')).toBe(specificity('.a'));
    expect(specificity('[data-x=":is(#a)"]')).toBe(specificity('.a'));
  });

  it('エスケープされた記号を含むクラスは、1つのクラスと数える (Tailwindの形)', () => {
    expect(specificity('.hover\\:bg-x')).toBe(specificity('.a'));
    expect(specificity('.w-\\[1\\.5px\\]')).toBe(specificity('.a'));
    expect(specificity('.hover\\:bg-x:hover')).toBe(specificity('.a.b'));
  });
});
