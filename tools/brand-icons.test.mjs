import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const read = (file) =>
  readFileSync(new URL('../apps/web-ele/' + file, import.meta.url), 'utf8');

describe('KuBuddy default icons', () => {
  it.each([
    'public/logo.svg',
    'public/favicon.svg',
    'public/icon-flat.svg',
    'src/assets/kubuddy-logo.svg',
  ])('keeps the open K strokes unfilled in %s', (file) => {
    const icon = new DOMParser().parseFromString(read(file), 'image/svg+xml');
    const strokes = icon.querySelectorAll('path[stroke]');
    expect(strokes.length).toBeGreaterThan(0);
    for (const stroke of strokes) {
      expect(stroke.getAttribute('fill')).toBe('none');
    }
  });

  it('ships the same logo in the app and public directory', () => {
    expect(read('src/assets/kubuddy-logo.svg')).toBe(read('public/logo.svg'));
  });
});
