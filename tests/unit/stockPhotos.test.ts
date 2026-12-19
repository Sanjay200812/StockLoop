import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import { stockPhoto } from '../../src/lib/stockPhotos';

describe('stockPhoto', () => {
  it('gives the matched photo for a listing that has one', () => {
    expect(stockPhoto('c867cff0-aac9-440b-9ff2-7f4dabdc5589')).toBe('/stock/tea.webp');
  });

  it('gives nothing for any other listing, so new listings keep their emoji', () => {
    expect(stockPhoto('00000000-0000-0000-0000-000000000000')).toBeNull();
    expect(stockPhoto('')).toBeNull();
  });

  it('every matched photo exists in public/stock', () => {
    const src = readFileSync('src/lib/stockPhotos.ts', 'utf8');
    const keys = new Set([...src.matchAll(/': '([a-z-]+)',/g)].map((m) => m[1]));
    expect(keys.size).toBeGreaterThan(20);
    for (const k of keys) expect(existsSync(`public/stock/${k}.webp`), k).toBe(true);
  });
});
