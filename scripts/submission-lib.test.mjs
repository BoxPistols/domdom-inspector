import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { commitsAhead, diffZipAndDir } from './submission-lib.mjs';

/** 検査に要る項目だけを埋めた最小のZIP */
function makeZip(files) {
  const locals = [];
  const directory = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(text));
    const nameBytes = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc32(Buffer.from(text)), 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    directory.push(central, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...directory, end]);
}

const FILES = { 'manifest.json': '{"version":"1.0.0"}', 'content-scripts/a.js': 'console.warn(1)' };

function setup(zip) {
  const root = mkdtempSync(join(tmpdir(), 'submission-'));
  const dir = join(root, 'out');
  mkdirSync(join(dir, 'content-scripts'), { recursive: true });
  for (const [name, text] of Object.entries(FILES)) writeFileSync(join(dir, name), text);
  writeFileSync(join(root, 'x.zip'), zip);
  return diffZipAndDir(join(root, 'x.zip'), dir);
}

describe('diffZipAndDir', () => {
  it('同じ中身なら差が無い', () => {
    expect(setup(makeZip(FILES))).toEqual([]);
  });

  it('同じ名前の古いZIPを見つける', () => {
    expect(setup(makeZip({ ...FILES, 'content-scripts/a.js': 'console.warn(0)' }))).toEqual([
      '中身が違う: content-scripts/a.js',
    ]);
  });

  it('足りないファイルと余分なファイルを見つける', () => {
    expect(setup(makeZip({ 'manifest.json': FILES['manifest.json'], '.env': 'x' }))).toEqual([
      'ZIPに無い: content-scripts/a.js',
      'ZIPにだけある: .env',
    ]);
  });

  it('余分な __proto__ も見落とさない', () => {
    expect(setup(makeZip({ ...FILES, ['__proto__']: 'x' }))).toEqual(['ZIPにだけある: __proto__']);
  });

  /** 1バイトだけ壊す */
  const corrupt = (zip, at) => {
    zip[at] ^= 0xff;
    return zip;
  };
  const directoryAt = (zip) => zip.readUInt32LE(zip.length - 6);

  it.each([
    ['ローカルヘッダーの署名', corrupt(makeZip(FILES), 0)],
    ['CRC', corrupt(makeZip(FILES), directoryAt(makeZip(FILES)) + 16)],
    ['ZIPではない', Buffer.from('not a zip')],
    ['空', Buffer.alloc(0)],
    ['途中で切れている', makeZip(FILES).subarray(0, 60)],
  ])('壊れたZIPで失敗する: %s', (_name, zip) => {
    expect(setup(zip)[0]).toMatch(/^読めない/);
  });
});

describe('commitsAhead', () => {
  const git = (cwd, ...args) =>
    execFileSync('git', ['-c', 'user.name=example', '-c', 'user.email=e@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd });

  it('進んだ数を返し、参照が無ければ0ではなくnullを返す', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'submission-git-'));
    git(cwd, 'init', '-q');
    git(cwd, 'commit', '-q', '--allow-empty', '-m', 'one');
    git(cwd, 'tag', 'base');
    expect(commitsAhead(cwd, 'base')).toBe(0);
    git(cwd, 'commit', '-q', '--allow-empty', '-m', 'two');
    expect(commitsAhead(cwd, 'base')).toBe(1);
    expect(commitsAhead(cwd, 'origin/main')).toBeNull();
  });
});
