#!/usr/bin/env node
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// The external addon CRD group and catalog URL are not KuBuddy API endpoints.
// Permit only their literal declarations. Still validate every /api/ call below.
const addonModel = 'views/cluster/kubuddy-addon/model.ts';
const addonDeclarations = new Set([
  "export const addonGroup = 'kuboard.cn';",
  "export const official = 'https://addons.kuboard.cn/v4/repository.json';",
]);
let apiReferences = 0;
for (const path of ['apps/web-ele/src', 'packages/constants/src']) {
  const base = join(root, path);
  for (const file of readdirSync(base, { recursive: true })) {
    if (!/\.(ts|vue|js|json)$/.test(file) || file.includes('__tests__')) {
      continue;
    }
    const source = readFileSync(join(base, file), 'utf8');
    const integrations =
      path === 'apps/web-ele/src' && file === addonModel
        ? source
            .split(/\r?\n/)
            .filter((line) => !addonDeclarations.has(line))
            .join('\n')
        : source;
    if (
      /kuboard\.cn|yi-nology\/kubuddy|yi-nology\.github\.io|uc-v3\./i.test(
        integrations,
      )
    ) {
      throw new Error(`Retired integration reference in ${file}`);
    }
    for (const match of source.matchAll(/\/api\/([\w.-]+\.cn)\/v(\d+)\//g)) {
      if (!match[1].endsWith('.kubuddy.cn') || match[2] !== '4') {
        throw new Error(`Unexpected API group in ${file}: ${match[0]}`);
      }
      apiReferences += 1;
    }
  }
}
if (apiReferences === 0) throw new Error('No API calls found');
console.log(`Verified ${apiReferences} KuBuddy API references`);
