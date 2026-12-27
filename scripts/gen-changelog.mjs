#!/usr/bin/env node
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const directory = join(root, 'docs/releases');
const entries = readdirSync(directory)
  .filter((file) => file.endsWith('.md'))
  .toSorted((a, b) => b.localeCompare(a, 'en', { numeric: true }))
  .map((file) => {
    const version = file.slice(0, -3);
    const body = readFileSync(join(directory, file), 'utf8').trim();
    if (
      !/^v\d+\.\d+\.\d+$/.test(version) ||
      !body.startsWith(`## ${version} - `) ||
      body.includes('\n## ') ||
      !body.includes('\n\n')
    ) {
      throw new Error(`Invalid release notes in ${file}`);
    }
    return body;
  });
if (entries.length === 0) throw new Error('No release notes');
const content = `# Changelog\n\n${entries.join('\n\n')}\n`;
const out = join(root, 'CHANGELOG.md');
if (process.argv.includes('--check')) {
  if (readFileSync(out, 'utf8') !== content) {
    throw new Error('Run pnpm run gen:changelog to update CHANGELOG.md');
  }
} else {
  writeFileSync(out, content);
}
