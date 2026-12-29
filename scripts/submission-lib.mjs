import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { inflateRawSync } from 'node:zlib';

/** ZIPの中身を { 名前: Buffer } で返す。読めなければ例外 (外部のコマンドには頼らない) */
export function readZip(buffer) {
  // 末尾の目録 (End of central directory)。コメントが付くことがあるので後ろから探す
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error('ZIPの目録が無い');
  const files = {};
  let at = buffer.readUInt32LE(end + 16);
  for (let i = buffer.readUInt16LE(end + 10); i > 0; i -= 1) {
    if (buffer.readUInt32LE(at) !== 0x02014b50) throw new Error('ZIPの目録が壊れている');
    const method = buffer.readUInt16LE(at + 10);
    const size = buffer.readUInt32LE(at + 20);
    const nameLength = buffer.readUInt16LE(at + 28);
    const local = buffer.readUInt32LE(at + 42);
    const name = buffer.toString('utf8', at + 46, at + 46 + nameLength);
    at += 46 + nameLength + buffer.readUInt16LE(at + 30) + buffer.readUInt16LE(at + 32);
    if (name.endsWith('/')) continue;
    if (method !== 0 && method !== 8) throw new Error(`未対応の圧縮方式: ${name}`);
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const data = buffer.subarray(start, start + size);
    files[name] = method === 0 ? data : inflateRawSync(data);
  }
  return files;
}

/** ZIPとビルド結果のフォルダの違いを並べる。空なら同じ中身 */
export function diffZipAndDir(zipPath, dir) {
  let zipped;
  try {
    zipped = readZip(readFileSync(zipPath));
  } catch (error) {
    return [`読めない: ${error.message}`];
  }
  const built = {};
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    built[relative(dir, path).split(sep).join('/')] = readFileSync(path);
  }
  const problems = [];
  for (const name of Object.keys(built)) {
    if (!zipped[name]) problems.push(`ZIPに無い: ${name}`);
    else if (!built[name].equals(zipped[name])) problems.push(`中身が違う: ${name}`);
  }
  for (const name of Object.keys(zipped)) if (!built[name]) problems.push(`ZIPにだけある: ${name}`);
  return problems;
}

/**
 * HEADにあって ref に無いコミットの数。ref を解決できなければ null (判定不能)。
 * `git log … | wc -l` は git が失敗しても 0 を返し、成功に見えるので使わない
 */
export function commitsAhead(cwd, ref) {
  try {
    const out = execFileSync('git', ['rev-list', '--count', `${ref}..HEAD`], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return Number(out.trim());
  } catch {
    return null;
  }
}
