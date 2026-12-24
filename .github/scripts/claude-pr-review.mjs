// PRの差分をMessages APIに送り、返ってきた指摘を行コメントとしてPRに投稿する。
// claude-code-actionを使わないのは、Action経由のリクエストがClaude Codeの利用として数えられ、
// 組織に付与されたAPIのプロモーションクレジットの対象にならないため。Messages APIを直接呼ぶ使い方は対象になる。
//
// 実行: .github/workflows/claude-pr-review.ymlのENGINE=apiから呼ぶ。手元で動かす前提ではない。
import fs from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { betaJSONSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/beta/json-schema';

const env = (name, fallback = '') => process.env[name] || fallback;

const REPO = env('REPO');
const PR = env('PR');
const GITHUB_TOKEN = env('GITHUB_TOKEN');
const MODEL = env('MODEL', 'claude-opus-5-5');
const EFFORT = env('EFFORT', 'medium');
const SEVERITY = env('SEVERITY', 'high');
const MAX_COMMENTS = Number(env('MAX_COMMENTS', '10'));
const FOCUS = env('FOCUS');
const LANG_NAME = env('LANG_NAME', '日本語');
const EXTRA = env('EXTRA');
const DEBUG = env('DEBUG') === 'true';

const SEVERITY_RANK = { high: 3, medium: 2, low: 1 };
const LEVEL_TEXT = {
  high: 'high（動かない・壊れる・セキュリティの穴・データを失う）だけ',
  medium: 'medium以上（highに加え、特定の入力で誤る、テストの抜け、CLAUDE.mdの規則違反）',
  low: 'low以上（mediumに加え、読みやすさ・命名・小さな改善）',
};

if (!REPO || !PR || !GITHUB_TOKEN) {
  console.error('::error::REPO・PR・GITHUB_TOKENのいずれかが空です');
  process.exit(1);
}
// ワークフローはWIFの設定だけでも動き出すが、apiエンジンはAPIキーでしか認証しない
if (!env('ANTHROPIC_API_KEY')) {
  console.error('::error::ANTHROPIC_API_KEYが空です。apiエンジンにはAPIキーが必要です');
  process.exit(1);
}
if (!LEVEL_TEXT[SEVERITY]) {
  console.error(`::error::CLAUDE_REVIEW_SEVERITYが不正: ${SEVERITY}`);
  process.exit(1);
}

async function github(path, init = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${GITHUB_TOKEN}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  if (!res.ok) {
    const text = await res.text();
    const error = new Error(`GitHub API ${init.method || 'GET'} ${path}: ${res.status} ${text}`);
    error.status = res.status;
    throw error;
  }
  return res.status === 204 ? null : res.json();
}

async function listFiles() {
  const files = [];
  for (let page = 1; ; page++) {
    const batch = await github(`/repos/${REPO}/pulls/${PR}/files?per_page=100&page=${page}`);
    files.push(...batch);
    if (batch.length < 100) return files;
  }
}

// 行コメントは変更後の側（RIGHT）の、差分に現れる行にしか付けられない。
// パッチを読み、付けられる行番号の集合と、行番号を添えた差分の本文を作る。
function annotatePatch(patch) {
  const lines = new Set();
  const out = [];
  let newLine = 0;
  for (const raw of patch.split('\n')) {
    const hunk = raw.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) {
      newLine = Number(hunk[1]);
      out.push(raw);
    } else if (raw.startsWith('-')) {
      out.push(`     ${raw}`);
    } else if (raw.startsWith('\\')) {
      out.push(`     ${raw}`);
    } else {
      lines.add(newLine);
      out.push(`${String(newLine).padStart(4)} ${raw}`);
      newLine++;
    }
  }
  return { lines, text: out.join('\n') };
}

const REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: 'レビュー全体の所見を1〜2文で。指摘が無ければ空文字' },
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '差分に出てくるファイルのパス' },
          line: { type: 'integer', description: '差分の左端に書かれた変更後の行番号' },
          severity: { type: 'string', enum: ['high', 'medium', 'low'] },
          body: { type: 'string', description: '課題と直し方を短く' },
          suggestion: {
            type: 'string',
            description: 'その1行を置き換える正しいコード。数行で完結しないときは空文字',
          },
        },
        required: ['path', 'line', 'severity', 'body', 'suggestion'],
        additionalProperties: false,
      },
    },
  },
  required: ['summary', 'findings'],
  additionalProperties: false,
};

function buildSystemPrompt() {
  return [
    'あなたはGitHubのPRをレビューする。差分と、リポジトリのCLAUDE.md（あれば）を読み、問題を指摘する。',
    `- 指摘する重要度は ${LEVEL_TEXT[SEVERITY]}`,
    '- 確信の持てないもの、差分の外にある既存の問題、linterやformatterが拾うものは指摘しない',
    `- 指摘は最大${MAX_COMMENTS}件。重要度の高い順に選ぶ`,
    FOCUS ? `- 特に次の観点を見る: ${FOCUS}` : '',
    '- lineには、差分の左端に書かれた変更後の行番号を入れる。番号の無い行（削除された行）には付けない',
    '- bodyには課題と直し方だけを短く書く。重要度は別の欄に入れるので書かない',
    '- suggestionは、その1行を置き換えれば直るときだけ、置き換え後の1行を入れる。それ以外は空文字',
    '- 指摘が無ければfindingsを空にする',
    `- ${LANG_NAME}で書く。絵文字と署名は付けない`,
    EXTRA,
  ]
    .filter(Boolean)
    .join('\n');
}

function formatComment(finding) {
  const parts = [`${finding.severity}: ${finding.body.trim()}`];
  if (finding.suggestion.trim()) {
    parts.push(`\n\`\`\`suggestion\n${finding.suggestion.replace(/\n+$/, '')}\n\`\`\``);
  }
  return parts.join('\n');
}

async function main() {
  const pr = await github(`/repos/${REPO}/pulls/${PR}`);
  const files = await listFiles();

  const commentable = new Map();
  const sections = [];
  for (const file of files) {
    if (!file.patch) {
      sections.push(`### ${file.filename}（${file.status}、差分の本文なし）`);
      continue;
    }
    const { lines, text } = annotatePatch(file.patch);
    commentable.set(file.filename, lines);
    sections.push(`### ${file.filename}（${file.status}）\n\`\`\`diff\n${text}\n\`\`\``);
  }

  const claudeMdPath = env('CLAUDE_MD_PATH', 'CLAUDE.md');
  const claudeMd = fs.existsSync(claudeMdPath) ? fs.readFileSync(claudeMdPath, 'utf8') : '';
  const userContent = [
    claudeMd ? `<claude_md>\n${claudeMd}\n</claude_md>` : '',
    `<pull_request>\n題: ${pr.title}\n\n${pr.body || '（本文なし）'}\n</pull_request>`,
    `<diff>\n${sections.join('\n\n')}\n</diff>`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const client = new Anthropic();
  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    // Opus 5.5などで安全側の判定に断られたとき、同じリクエストを別のモデルで続けさせる
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: EFFORT, format: betaJSONSchemaOutputFormat(REVIEW_SCHEMA) },
    system: buildSystemPrompt(),
    messages: [{ role: 'user', content: userContent }],
  });

  const { usage } = response;
  console.log(
    `model=${response.model} stop_reason=${response.stop_reason} input_tokens=${usage.input_tokens} output_tokens=${usage.output_tokens}`
  );
  if (DEBUG) console.log(JSON.stringify(response.content, null, 2));

  if (response.stop_reason === 'refusal') {
    console.log(
      `::warning::モデルがレビューを断りました（${response.stop_details?.category ?? '理由不明'}）`
    );
    return;
  }
  if (response.stop_reason === 'max_tokens' || !response.parsed_output) {
    console.error(`::error::応答を読み取れませんでした（stop_reason=${response.stop_reason}）`);
    process.exit(1);
  }

  const { summary, findings } = response.parsed_output;
  const selected = findings
    .filter(f => SEVERITY_RANK[f.severity] >= SEVERITY_RANK[SEVERITY])
    .sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity])
    .slice(0, MAX_COMMENTS);

  // 差分に無い行を指した指摘は行コメントにできないので、レビュー本文に回す
  const inline = selected.filter(f => commentable.get(f.path)?.has(f.line));
  const outside = selected.filter(f => !inline.includes(f));

  const bodyLines = [];
  if (selected.length === 0) bodyLines.push('指摘はありません。');
  if (summary.trim() && selected.length > 0) bodyLines.push(summary.trim());
  for (const f of outside) bodyLines.push(`- ${f.path}:${f.line} ${f.severity}: ${f.body.trim()}`);

  const review = {
    commit_id: pr.head.sha,
    event: 'COMMENT',
    body: bodyLines.join('\n\n'),
    comments: inline.map(f => ({
      path: f.path,
      line: f.line,
      side: 'RIGHT',
      body: formatComment(f),
    })),
  };

  try {
    await github(`/repos/${REPO}/pulls/${PR}/reviews`, {
      method: 'POST',
      body: JSON.stringify(review),
    });
  } catch (error) {
    // 行の指定をGitHubが受け付けなかったときは、すべてを本文に書いて投稿し直す
    if (error.status !== 422) throw error;
    console.log(
      `::warning::行コメントの投稿に失敗したため、本文にまとめて投稿します: ${error.message}`
    );
    const allInBody = [
      ...bodyLines.filter(line => !line.startsWith('- ')),
      ...selected.map(f => `- ${f.path}:${f.line} ${f.severity}: ${f.body.trim()}`),
    ];
    await github(`/repos/${REPO}/pulls/${PR}/reviews`, {
      method: 'POST',
      body: JSON.stringify({
        commit_id: pr.head.sha,
        event: 'COMMENT',
        body: allInBody.join('\n\n'),
      }),
    });
  }
  console.log(
    `指摘 ${selected.length}件（行コメント ${inline.length}件、本文 ${outside.length}件）を投稿しました`
  );
}

main().catch(error => {
  if (error instanceof Anthropic.APIError) {
    console.error(`::error::Anthropic API ${error.status}: ${error.message}`);
  } else {
    console.error(`::error::${error.message}`);
  }
  process.exit(1);
});
