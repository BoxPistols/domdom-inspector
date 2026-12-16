/**
 * キーの表記をOSに合わせる。MacのキーボードにはAltの刻印が無く、同じ位置のキーは
 * Optionと書かれている。イベントの判定(`altKey`)はどのOSでも同じなので、変えるのは表記だけ。
 */

/** Macかどうか。`userAgentData`が無いブラウザでは`platform`で判定する */
export function isMacPlatform(nav: {
  platform?: string;
  userAgentData?: { platform?: string };
}): boolean {
  return /mac/i.test(nav.userAgentData?.platform ?? nav.platform ?? '');
}

/** 文言の中の「Alt+」を、Macでは「Option+」にする */
export function localizeAltKey(text: string, isMac: boolean): string {
  return isMac ? text.replace(/\bAlt\+/g, 'Option+') : text;
}
