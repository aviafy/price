import { describe, it, expect } from 'vitest';
import {
  normalizeScrapedItem,
  toLatinForm,
  extractSize,
  detectBrand,
  buildMatchKey,
  jaccardSimilarity,
  sizesCompatible,
} from './index.js';
import type { Brand } from '../types/index.js';

const mockBrands: Brand[] = [
  {
    id: 'brand-coca',
    canonical_name: 'Coca-Cola',
    normalized_name: 'coca cola',
    aliases: ['კოკა-კოლა', 'coca-cola', 'coke'],
  },
  {
    id: 'brand-pepsi',
    canonical_name: 'Pepsi',
    normalized_name: 'pepsi',
    aliases: ['პეპსი'],
  },
];

describe('transliteration', () => {
  it('transliterates Georgian Coca-Cola', () => {
    expect(toLatinForm('კოკა-კოლა 1ლ')).toContain('koka');
  });

  it('preserves Latin text', () => {
    expect(toLatinForm('Coca-Cola 1L Pet')).toBe('coca-cola 1l pet');
  });
});

describe('size extraction', () => {
  it('extracts liters as ml', () => {
    const size = extractSize('coca cola 1l pet');
    expect(size?.value).toBe(1000);
    expect(size?.unit).toBe('ml');
  });

  it('extracts Georgian liter abbreviation', () => {
    const size = extractSize('კოკა-კოლა 1ლ');
    expect(size?.value).toBe(1000);
    expect(size?.unit).toBe('ml');
  });

  it('extracts grams', () => {
    const size = extractSize('flour 500g');
    expect(size?.value).toBe(500);
    expect(size?.unit).toBe('g');
  });
});

describe('brand detection', () => {
  it('detects Coca-Cola from Georgian name', () => {
    const result = detectBrand('კოკა-კოლა 1ლ', mockBrands);
    expect(result.brandId).toBe('brand-coca');
    expect(result.brandName).toBe('Coca-Cola');
  });

  it('detects Coca-Cola from English name', () => {
    const result = detectBrand('Coca-Cola 1L Pet', mockBrands);
    expect(result.brandId).toBe('brand-coca');
  });
});

describe('match key', () => {
  it('builds consistent keys for same product in different languages', () => {
    const n1 = normalizeScrapedItem(
      { sku: '1', name: 'კოკა-კოლა 1ლ' },
      mockBrands
    );
    const n2 = normalizeScrapedItem(
      { sku: '2', name: 'Coca-Cola 1L Pet' },
      mockBrands
    );
    expect(n1.matchKey).toBe(n2.matchKey);
  });

  it('builds different keys for different sizes', () => {
    const n1 = normalizeScrapedItem({ sku: '1', name: 'Coca-Cola 1L' }, mockBrands);
    const n2 = normalizeScrapedItem({ sku: '2', name: 'Coca-Cola 0.5L' }, mockBrands);
    expect(n1.matchKey).not.toBe(n2.matchKey);
  });
});

describe('size compatibility guard', () => {
  it('blocks mismatched sizes', () => {
    expect(
      sizesCompatible({ value: 500, unit: 'ml' }, { value: 1000, unit: 'ml' })
    ).toBe(false);
  });

  it('allows matching sizes within tolerance', () => {
    expect(
      sizesCompatible({ value: 1000, unit: 'ml' }, { value: 1000, unit: 'ml' })
    ).toBe(true);
  });
});

describe('jaccard similarity', () => {
  it('scores identical token sets highly', () => {
    expect(jaccardSimilarity(['coca', 'cola'], ['coca', 'cola'])).toBe(1);
  });

  it('scores partial overlap', () => {
    const score = jaccardSimilarity(['coca', 'cola', '1l'], ['coca', 'cola']);
    expect(score).toBeCloseTo(0.667, 2);
  });
});

describe('buildMatchKey', () => {
  it('produces deterministic output', () => {
    const key = buildMatchKey('Coca-Cola', 'cola', 1000, 'ml');
    expect(key).toBe('coca cola|cola|1000|ml');
  });
});
