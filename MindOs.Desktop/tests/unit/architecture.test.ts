/**
 * The renderer's layer rules (architecture §6.4), enforced by reading every import.
 *
 * - The design system never imports features, pages or core.
 * - Atomic levels import only levels below them.
 * - Features never import the design system.
 * - Only pages and app entries may combine features and the design system.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const renderer = resolve(__dirname, '../../src/renderer');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? files(full) : full.endsWith('.ts') ? [full] : [];
  });
}

function imports(file: string): string[] {
  const source = readFileSync(file, 'utf8');
  const specifiers = [...source.matchAll(/^\s*import[^'"]*['"]([^'"]+)['"]/gm)].map((m) => m[1] ?? '');
  return specifiers
    .filter((spec) => spec.startsWith('.'))
    .map((spec) => relative(renderer, resolve(join(file, '..'), spec)).split(sep).join('/'));
}

function layerOf(path: string): string {
  const [top, second] = path.split('/');
  return top === 'design-system' ? `design-system/${second}` : (top ?? '');
}

const ATOMIC = ['tokens', 'foundations', 'atoms', 'molecules', 'organisms', 'templates'];

const violations: string[] = [];
for (const file of files(renderer)) {
  const from = layerOf(relative(renderer, file).split(sep).join('/'));
  for (const target of imports(file)) {
    const to = layerOf(target);
    if (to.startsWith('..')) continue; // shared/ contracts, used by every layer
    if (from.startsWith('design-system/')) {
      if (!to.startsWith('design-system/')) violations.push(`${from} → ${to}`);
      else if (ATOMIC.indexOf(to.split('/')[1] ?? '') > ATOMIC.indexOf(from.split('/')[1] ?? '')) {
        violations.push(`${from} → ${to} (upward)`);
      }
    }
    if (from === 'features' && to.startsWith('design-system')) violations.push(`${from} → ${to}`);
    if (from === 'core' && (to === 'features' || to === 'pages' || to.startsWith('design-system'))) {
      violations.push(`${from} → ${to}`);
    }
  }
}

describe('renderer layer rules', () => {
  it('has no imports that cross the layers the wrong way', () => {
    expect(violations).toEqual([]);
  });
});
