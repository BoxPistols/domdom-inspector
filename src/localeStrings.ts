// popupの表示言語の切り替えで使う、言語を指定した文言の解決。
// browser.i18n はChromeの表示言語の文言しか返さないので、確かめるために別の言語を出すときは
// 同じ _locales の messages.json を直接引く。文言を作らないので、実物とずれない
import en from '../public/_locales/en/messages.json';
import ja from '../public/_locales/ja/messages.json';
import { DEFAULT_STRINGS, type UiStrings } from './types';

export type UiLang = 'ja' | 'en';

const MESSAGES: Record<UiLang, Record<string, { message: string }>> = { en, ja };

export function isUiLang(value: unknown): value is UiLang {
  return value === 'ja' || value === 'en';
}

/** 指定した言語の文言。無ければ空文字 (browser.i18n.getMessage と同じ扱い) */
export function messageIn(lang: UiLang, key: string): string {
  return MESSAGES[lang][key]?.message ?? '';
}

/** ページ内のオーバーレイへ渡す文言一式。bridge が browser.i18n で作るものと同じ形 */
export function uiStringsIn(lang: UiLang): UiStrings {
  const out = {} as UiStrings;
  for (const key of Object.keys(DEFAULT_STRINGS) as (keyof UiStrings)[]) {
    out[key] = messageIn(lang, key) || DEFAULT_STRINGS[key];
  }
  return out;
}
