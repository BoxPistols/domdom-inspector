import { describe, expect, it } from 'vitest';
import { isMacPlatform, localizeAltKey } from './platformKeys';

describe('isMacPlatform', () => {
  it('userAgentDataのplatformを優先する', () => {
    expect(isMacPlatform({ userAgentData: { platform: 'macOS' }, platform: 'Win32' })).toBe(true);
    expect(isMacPlatform({ userAgentData: { platform: 'Windows' }, platform: 'MacIntel' })).toBe(false);
  });

  it('userAgentDataが無ければplatformで判定する', () => {
    expect(isMacPlatform({ platform: 'MacIntel' })).toBe(true);
    expect(isMacPlatform({ platform: 'Win32' })).toBe(false);
    expect(isMacPlatform({})).toBe(false);
  });
});

describe('localizeAltKey', () => {
  it('MacではAlt+をOption+にする', () => {
    expect(localizeAltKey('Esc to exit. Alt+Click: what rendered this', true)).toBe(
      'Esc to exit. Option+Click: what rendered this',
    );
    expect(localizeAltKey('Escで終了。Alt+クリック: 描画元を見る', true)).toBe(
      'Escで終了。Option+クリック: 描画元を見る',
    );
  });

  it('Mac以外では変えない', () => {
    const text = 'Alt+Click: what rendered this';
    expect(localizeAltKey(text, false)).toBe(text);
  });
});
