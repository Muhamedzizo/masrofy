export type ReceiptAmounts = {
  totalPiasters: number | null;
  amountDuePiasters: number | null;
  amountPaidPiasters: number | null;
};

type AmountKind = keyof ReceiptAmounts;

type Match = { value: number; index: number; score: number };

const digitMap: Record<string, string> = {
  "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4",
  "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9",
  "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4",
  "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9",
};

const amountPattern = /(?:\d{1,3}(?:[,.]\d{3})+|\d+)(?:[,.]\d{1,2})?/g;
const labels: Record<AmountKind, RegExp> = {
  amountDuePiasters: /\b(?:amount\s+due|total\s+due|balance\s+due|due\s+amount|amount\s+payable|total\s+payable|payable\s+amount|amount\s+to\s+pay|payment\s+due|due)\b|المبلغ\s+المستحق|المستحق(?:\s+للدفع)?|المطلوب(?:\s+دفعه|\s+سداده)?|المبلغ\s+المطلوب|الواجب\s+دفعه|المتبقي\s+للدفع|الباقي\s+للدفع|(?:الاجمالي|اجمالي|المجموع)\s+(?:المطلوب|المستحق)/i,
  amountPaidPiasters: /\b(?:amount\s+paid|total\s+paid|paid\s+amount|payment\s+received|amount\s+tendered|paid)\b|المبلغ\s+المدفوع|المدفوع|المسدد|تم\s+الدفع|مدفوع\s+نقدا/i,
  totalPiasters: /\b(?:grand\s+total|net\s+(?:total|amount|payable)|final\s+(?:total|amount|cost)|invoice\s+total|order\s+total|total\s+amount|total(?!\s+(?:due|paid|payable)))\b|الاجمالي(?!\s+(?:المطلوب|المستحق|المدفوع))|اجمالي(?!\s+(?:المطلوب|المستحق|المدفوع))|المبلغ\s+الاجمالي|(?:اجمالي|الاجمالي)\s+(?:الفاتورة|الطلب|عام)|المجموع(?!\s+(?:المطلوب|المستحق))(?:\s+(?:الكلي|النهائي|الفاتورة))?|الصافي|صافي(?:\s+(?:المبلغ|الفاتورة|المبيعات))?|صافى/i,
};

const excludedLine = /\b(?:sub\s*-?\s*total|subtotal|tax|vat|discount|change|cash\s+tendered|balance\s+forward|previous\s+balance|item\s+count|quantity)\b|الضريبة|ضريبة|الخصم|مصاريف الخدمة|عدد الأصناف|عدد الاصناف|الكميات/i;
const bidiAndMarks = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\u064B-\u065F\u0670\u0640]/g;

function normalize(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[٠-٩۰-۹]/g, (digit) => digitMap[digit] ?? digit)
    .replace(/[٫٬]/g, (separator) => separator === "٫" ? "." : ",")
    .replace(bidiAndMarks, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .toLowerCase();
}

function parsePiasters(raw: string): number | null {
  const compact = raw.replace(/\s/g, "");
  const lastDot = compact.lastIndexOf(".");
  const lastComma = compact.lastIndexOf(",");
  let normalized = compact;
  if (lastDot >= 0 && lastComma >= 0) {
    const decimalSeparator = lastDot > lastComma ? "." : ",";
    const groupingSeparator = decimalSeparator === "." ? "," : ".";
    normalized = compact.replace(new RegExp(`\\${groupingSeparator}`, "g"), "").replace(decimalSeparator, ".");
  } else if (lastDot >= 0 || lastComma >= 0) {
    const separator = lastDot >= 0 ? "." : ",";
    const digitsAfter = compact.length - (lastDot >= 0 ? lastDot : lastComma) - 1;
    normalized = digitsAfter === 1 || digitsAfter === 2
      ? compact.replace(separator, ".")
      : compact.replace(new RegExp(`\\${separator}`, "g"), "");
  }
  const value = Number(normalized);
  if (!Number.isFinite(value) || value <= 0 || value > 10_000_000) return null;
  return Math.round(value * 100);
}

function extractLineAmount(line: string, label: RegExp): number | null {
  const labelMatch = label.exec(line);
  amountPattern.lastIndex = 0;
  const all = [...line.matchAll(amountPattern)];
  if (!all.length) return null;

  if (labelMatch) {
    const after = all.find((match) => (match.index ?? 0) >= labelMatch.index + labelMatch[0].length);
    if (after) return parsePiasters(after[0]);
    const before = all.filter((match) => (match.index ?? 0) < labelMatch.index);
    if (before.length) return parsePiasters(before[before.length - 1][0]);
  }
  return parsePiasters(all[all.length - 1][0]);
}

function findMatches(lines: string[], kind: AmountKind): Match[] {
  const label = labels[kind];
  const matches: Match[] = [];
  lines.forEach((line, index) => {
    if (!label.test(line) || excludedLine.test(line)) return;
    let value = extractLineAmount(line, label);
    if (value === null) {
      for (const candidateIndex of [index + 1, index - 1, index + 2]) {
        const candidate = lines[candidateIndex];
        if (!candidate || excludedLine.test(candidate) || Object.values(labels).some((other) => other.test(candidate))) continue;
        const amounts = [...candidate.matchAll(amountPattern)];
        const remainder = candidate.replace(amountPattern, "").replace(/[\s.,:;|()[\]{}]/g, " ").trim();
        const currencyOnly = /^(?:(?:egp|le|l\.e\.|usd|sar|aed|jod|gbp|eur|ج\.?م|جم|جنيه(?:\s+مصري)?|ريال|دولار)\s*)*$/i.test(remainder);
        if (amounts.length && currencyOnly) {
          value = parsePiasters(amounts[amounts.length - 1][0]);
          if (value !== null) break;
        }
      }
    }
    if (value === null) return;
    const netLabel = /net\s+(?:total|amount|payable)|الصافي|صافي/i.test(line);
    const strong = netLabel ? 6 : /grand\s+total|final\s+(?:total|amount)|amount\s+due|total\s+due|amount\s+paid|اجمالي|المجموع|الاجمالي|المطلوب|المستحق|المدفوع|المسدد/i.test(line) ? 4 : 2;
    matches.push({ value, index, score: strong });
  });
  // Highest score wins. On a tie, prefer the larger amount: a per-item "total" column is always
  // smaller than the grand total, so it can no longer win just because it is printed later.
  // Net-amount lines have a higher score, so a legitimately smaller net amount still wins.
  return matches.sort((a, b) => b.score - a.score || b.value - a.value || b.index - a.index);
}

export function extractReceiptAmounts(text: string): ReceiptAmounts {
  const lines = normalize(text).split(/[\r\n]+/).map((line) => line.trim()).filter(Boolean);
  return {
    totalPiasters: findMatches(lines, "totalPiasters")[0]?.value ?? null,
    amountDuePiasters: findMatches(lines, "amountDuePiasters")[0]?.value ?? null,
    amountPaidPiasters: findMatches(lines, "amountPaidPiasters")[0]?.value ?? null,
  };
}

/** Main expense suggestion: payable amount first, then receipt total, then explicitly paid amount. */
export function extractReceiptAmountSuggestion(text: string): number | null {
  const amounts = extractReceiptAmounts(text);
  return amounts.amountDuePiasters ?? amounts.totalPiasters ?? amounts.amountPaidPiasters;
}
