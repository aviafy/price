/**
 * Georgian to Latin transliteration map (common grocery product names).
 * Covers Mkhedruli script characters used in product listings.
 */
const GEORGIAN_TO_LATIN: Record<string, string> = {
  ა: 'a', ბ: 'b', გ: 'g', დ: 'd', ე: 'e', ვ: 'v', ზ: 'z', თ: 't',
  ი: 'i', კ: 'k', ლ: 'l', მ: 'm', ნ: 'n', ო: 'o', პ: 'p', ჟ: 'zh',
  რ: 'r', ს: 's', ტ: 't', უ: 'u', ფ: 'p', ქ: 'k', ღ: 'gh', ყ: 'q',
  შ: 'sh', ჩ: 'ch', ც: 'ts', ძ: 'dz', წ: 'ts', ჭ: 'ch', ხ: 'kh', ჯ: 'j',
  ჰ: 'h',
};

export function isGeorgian(text: string): boolean {
  return /[\u10A0-\u10FF]/.test(text);
}

export function transliterateGeorgian(text: string): string {
  let result = '';
  for (const char of text) {
    result += GEORGIAN_TO_LATIN[char] ?? char;
  }
  return result;
}

export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[''`"]/g, '')
    .replace(/[^\p{L}\p{N}\s.-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function toLatinForm(text: string): string {
  const normalized = normalizeText(text);
  if (isGeorgian(normalized)) {
    return normalizeText(transliterateGeorgian(normalized));
  }
  return normalized;
}

export function tokenize(text: string): string[] {
  return text.split(/\s+/).filter((t) => t.length > 0);
}

export function jaccardSimilarity(a: string[], b: string[]): number {
  const setA = new Set(a);
  const setB = new Set(b);
  const intersection = [...setA].filter((x) => setB.has(x)).length;
  const union = new Set([...setA, ...setB]).size;
  return union === 0 ? 0 : intersection / union;
}
