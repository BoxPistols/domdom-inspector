import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * 公開に使う文書が、出荷物に無い機能を載せていないこと。
 *
 * v0.5.0でエディタ連携・レンダー計測・AI監査の実装を、v0.6.0でカバレッジのパネルを削除した。掲載文やプライバシーの
 * 申告に削除済みの機能が残ると、審査に出す文書が出荷物と食い違う。ビルドもテストも
 * 通るので、文書だけを走査して機械で保つ。
 *
 * 対象は公開・審査に使う文書だけにする。CHANGELOGや日付つきの監査記録は当時の記録として
 * 正しいので、書き換えさせない。
 */
const RELEASE_DOCS = [
  'README.md',
  'README.en.md',
  'SECURITY.md',
  'PRIVACY.md',
  'STORE_LISTING.md',
  'PUBLISHING.md',
  'CLAUDE.md',
];

/** 削除した機能を、今ある機能として読める形で指す言い回し */
const REMOVED = [
  /src\/(openInEditor|editor|sourceMap|sourceAttr|sourceRoots|mappings|devServerSetup)\.ts/,
  /src\/render-bundle/,
  /src\/ai(Providers|Prompt|Cost)\.ts/,
  /open-editor-at-context/,
  /LAUNCH_EDITOR|REACT_EDITOR/,
  /⌘\/Ctrl\+(Click|クリック)/,
  /Cmd\/Ctrl\+(Click|クリック)/,
  // v0.6.0で削除したカバレッジのパネル。権限名とファイル名で指す
  /\bsidePanel\b/,
  /entrypoints\/sidepanel/,
  /src\/(coverage|coverageView|panelState|scanClient|designScan|designHighlight)\.ts/,
];

describe('公開に使う文書が削除済みの機能を載せていない', () => {
  it('対象の文書はすべて実在する (一覧が古くなっていないこと)', () => {
    expect(RELEASE_DOCS.filter((f) => !existsSync(f))).toEqual([]);
  });

  it('検査が実際に検出できる (正規表現の反証)', () => {
    const samples = [
      '送信 API は `src/openInEditor.ts` の 1 ファイルに集約',
      '実装は `src/render-bundle/` に温存',
      '- Open in editor: Cmd/Ctrl+Click an element',
      '| `sidePanel` | カバレッジのパネルを開く |',
    ];
    for (const line of samples) {
      expect({ line, caught: REMOVED.some((re) => re.test(line)) }).toEqual({ line, caught: true });
    }
  });

  it.each(RELEASE_DOCS)('%s', (file) => {
    const offenders = readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => REMOVED.some((re) => re.test(line)))
      .map((line) => line.trim().slice(0, 100));
    expect(offenders).toEqual([]);
  });
});
