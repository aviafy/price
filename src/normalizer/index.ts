import type { Brand, NormalizedProduct, ScrapedItemPayload } from '../types/index.js';
import { detectBrand, buildMatchKey } from './brand.js';
import { extractSize, stripSizeFromName } from './size.js';
import { normalizeText, toLatinForm } from './text.js';

export function normalizeScrapedItem(
  item: ScrapedItemPayload,
  brands: Brand[]
): NormalizedProduct {
  const rawName = item.name.trim();
  const latinForm = toLatinForm(rawName);
  const size = extractSize(latinForm);

  const { brandId, brandName, remainingName } = detectBrand(rawName, brands);
  const coreName = stripSizeFromName(remainingName || latinForm);
  const normalizedName = normalizeText(latinForm);

  const matchKey = buildMatchKey(
    brandName,
    coreName,
    size?.value ?? null,
    size?.unit ?? null
  );

  return {
    rawName,
    normalizedName,
    transliteratedName: latinForm,
    brandId,
    brandName,
    sizeValue: size?.value ?? null,
    sizeUnit: size?.unit ?? null,
    matchKey,
    barcode: item.barcode?.trim() || null,
  };
}

export { normalizeText, toLatinForm, tokenize, jaccardSimilarity } from './text.js';
export { extractSize, sizesCompatible, stripSizeFromName } from './size.js';
export { detectBrand, buildMatchKey, normalizeBrandName } from './brand.js';
