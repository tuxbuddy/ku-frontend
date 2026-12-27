#!/usr/bin/env node
// Validate all package versions, Git tag and reviewed release notes.
import { execSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * 调 git。参数逐个加引号 —— 不加会被 shell 展开：
 * `git tag --list 'v*'` 在仓库根会被展开成 `vitest.config.ts`（实测）。
 */
const git = (...args) =>
  execSync(
    `git ${args.map((a) => `'${String(a).replaceAll("'", String.raw`'\''`)}'`).join(' ')}`,
    { cwd: ROOT, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] },
  ).trim();

const fail = (msg) => {
  console.error(`❌ ${msg}`);
  process.exitCode = 1;
};

// --- 1. 收集所有工作区 package.json ---------------------------------------
const SKIP_DIRS = new Set([
  '.git',
  '.output',
  '.turbo',
  '.vite',
  // 本仓约定的 git worktree 目录：里面是**别的分支**的检出，
  // 其 package.json 版本跟随各自分支、本就可能与当前 HEAD 不同
  // ⇒ 扫进来会把门禁变成误报（CI 是干净 clone 没有该目录，故只在本地暴露）。
  '.worktrees',
  'coverage',
  'dist',
  'dist-ssr',
  'node_modules',
  'public',
]);

/** 递归收集仓库内的 package.json（跳过构建产物与依赖目录）。 */
function collectManifests(dir, acc = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return acc;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      collectManifests(full, acc);
    } else if (entry.isFile() && entry.name === 'package.json') {
      acc.push(relative(ROOT, full));
    }
  }
  return acc;
}

const rootPkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const rootVersion = rootPkg.version;

const manifests = collectManifests(ROOT)
  .filter((p) => p !== 'package.json')
  .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));

const mismatched = [];
for (const path of manifests) {
  const m = JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
  if (m.version !== rootVersion) {
    mismatched.push([path, m.version]);
  }
}

if (mismatched.length > 0) {
  fail(`工作区版本号不一致（根 = ${rootVersion}）：`);
  for (const [path, v] of mismatched) {
    console.error(`   ${path} → ${v}`);
  }
} else {
  console.log(
    `✅ ${manifests.length + 1} 个 package.json 版本号一致（${rootVersion}）`,
  );
}

// --- 2/3. tag 与 version 对账 ----------------------------------------------
const argTag = (() => {
  const i = process.argv.indexOf('--tag');
  return i === -1 ? undefined : process.argv[i + 1];
})();

let tag = argTag;
if (!tag) {
  try {
    tag = git('describe', '--tags', '--exact-match', 'HEAD');
  } catch {
    tag = '';
  }
}

if (tag) {
  const tagVersion = tag.replace(/^v/, '');
  if (tagVersion === rootVersion) {
    console.log(`✅ tag ${tag} 与版本号一致`);
  } else {
    fail(`tag ${tag} 与 package.json version ${rootVersion} 不一致`);
  }
} else {
  console.log('· HEAD 未落在 tag 上（开发态），跳过 tag 对账');
}

const versionTag = `v${rootVersion}`;
const changelog = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8');
if (!changelog.startsWith(`# Changelog\n\n## ${versionTag} - `)) {
  fail(`CHANGELOG.md 首项应为 ${versionTag}`);
}
if (
  argTag &&
  git('rev-list', '-n1', `refs/tags/${versionTag}`) !== git('rev-parse', 'HEAD')
) {
  fail(`${versionTag} 必须指向本次发布的提交`);
}

if (process.exitCode) {
  console.error('');
  console.error('版本号门禁未通过 —— 请先对齐版本号并重新生成 CHANGELOG。');
} else {
  console.log('');
  console.log(`版本号门禁通过：${rootVersion}`);
}
