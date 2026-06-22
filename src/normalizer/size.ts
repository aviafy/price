import type { SizeUnit } from '../types/index.js';

interface SizeMatch {
  value: number;
  unit: SizeUnit;
  raw: string;
}

const SIZE_PATTERNS: Array<{ regex: RegExp; unit: SizeUnit; multiplier: number }> = [
  { regex: /(\d+(?:[.,]\d+)?)\s*(?:ml|მლ|მილ)/i, unit: 'ml', multiplier: 1 },
  { regex: /(\d+(?:[.,]\d+)?)\s*(?:l|ლ|litre|liter)/i, unit: 'ml', multiplier: 1000 },
  { regex: /(\d+(?:[.,]\d+)?)\s*(?:kg|კგ|kilogram)/i, unit: 'g', multiplier: 1000 },
  { regex: /(\d+(?:[.,]\d+)?)\s*(?:g|г|გრ|gram)/i, unit: 'g', multiplier: 1 },
  { regex: /(\d+(?:[.,]\d+)?)\s*(?:pcs|pc|шт|ც|piece|pieces|unit|units)/i, unit: 'pcs', multiplier: 1 },
  { regex: /x\s*(\d+)\s*(?:pcs|pc|ც)/i, unit: 'pcs', multiplier: 1 },
];

export function extractSize(text: string): SizeMatch | null {
  for (const { regex, unit, multiplier } of SIZE_PATTERNS) {
    const match = text.match(regex);
    if (match) {
      const rawValue = parseFloat(match[1].replace(',', '.'));
      const value = rawValue * multiplier;
      return { value, unit, raw: match[0] };
    }
  }
  return null;
}

export function normalizeSizeUnit(unit: SizeUnit): SizeUnit {
  if (unit === 'l') return 'ml';
  if (unit === 'kg') return 'g';
  return unit;
}

export function sizesCompatible(
  a: { value: number | null; unit: SizeUnit | null },
  b: { value: number | null; unit: SizeUnit | null },
  tolerancePct = 0.02
): boolean {
  if (a.unit === null || b.unit === null || a.value === null || b.value === null) {
    return true;
  }
  const normA = normalizeSizeUnit(a.unit);
  const normB = normalizeSizeUnit(b.unit);
  if (normA !== normB) return false;
  const diff = Math.abs(a.value - b.value) / Math.max(a.value, b.value);
  return diff <= tolerancePct;
}

export function stripSizeFromName(text: string): string {
  let result = text;
  for (const { regex } of SIZE_PATTERNS) {
    result = result.replace(regex, ' ');
  }
  return result.replace(/\s+/g, ' ').trim();
}
