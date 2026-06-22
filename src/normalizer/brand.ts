import type { Brand } from '../types/index.js';
import { normalizeText, toLatinForm } from './text.js';

const PACKAGE_WORDS = /\b(pet|can|glass|bottle|btl|pack|pkt|pcs|piece|pieces|unit|units)\b/gi;

export function normalizeBrandName(name: string): string {
  return normalizeText(name).replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
}

export function detectBrand(
  productName: string,
  brands: Brand[]
): { brandId: string | null; brandName: string | null; remainingName: string } {
  const latinName = toLatinForm(productName);
  const normalizedProduct = normalizeText(latinName);

  for (const brand of brands) {
    const candidates = [brand.normalized_name, ...brand.aliases.map((a) => toLatinForm(a))];
    for (const alias of candidates) {
      const normalizedAlias = normalizeText(alias);
      if (
        normalizedProduct.startsWith(normalizedAlias + ' ') ||
        normalizedProduct === normalizedAlias ||
        normalizedProduct.includes(' ' + normalizedAlias + ' ')
      ) {
        const remaining = normalizedProduct
          .replace(normalizedAlias, '')
          .replace(/\s+/g, ' ')
          .trim();
        return {
          brandId: brand.id,
          brandName: brand.canonical_name,
          remainingName: remaining,
        };
      }
    }
  }

  return { brandId: null, brandName: null, remainingName: normalizedProduct };
}

export function buildMatchKey(
  brandName: string | null,
  coreName: string,
  sizeValue: number | null,
  sizeUnit: string | null
): string {
  const cleanedCore = normalizeText(coreName)
    .replace(/-/g, ' ')
    .replace(PACKAGE_WORDS, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const parts = [
    brandName ? normalizeBrandName(brandName) : '',
    cleanedCore,
    sizeValue != null ? String(sizeValue) : '',
    sizeUnit ?? '',
  ].filter(Boolean);
  return parts.join('|');
}
