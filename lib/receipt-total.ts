const digitMap: Record<string, string> = {
  "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4",
  "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9",
  "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4",
  "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9",
};

const normalize = (text: string) => text
  .replace(/[٠-٩۰-۹]/g, (digit) => digitMap[digit] ?? digit)
  .replace(/[٫٬]/g, (separator) => separator === "٫" ? "." : ",")
  .toLowerCase();

const excludedLine = /\b(?:subtotal|sub-total|tax|vat|change|cash tendered|balance|available)\b|ضريبة|ضريبه|الرصيد|المتاح|الباقي|الخصم|مصاريف الخدمة/i;
const totalLabel = /\b(?:grand\s+total|total\s+due|amount\s+due|net\s+(?:total|amount|payable)|final\s+(?:cost|amount)|amount\s+(?:paid|payable)|total)\b|الإجمالي|الاجمالي|الاجمالى|اجمالي|اجمالى|المجموع(?:\s+النهائي)?|المبلغ\s+المستحق|صافي(?:\s+(?:المبلغ|الإجمالي))?|الصافي|صافى/i;
const amountPattern = /(?<![\d/])(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?(?!\d)/g;

/** Returns piasters only when an explicit total label is present; the user still reviews it. */
export function extractReceiptTotal(text: string): number | null {
  const lines = normalize(text).split(/[\r\n]+/).map((line) => line.trim()).filter(Boolean);
  const matches: Array<{ amount: number; index: number; score: number }> = [];

  lines.forEach((line, index) => {
    if (!totalLabel.test(line) || excludedLine.test(line)) return;
    const amountLine = line.match(amountPattern)?.length ? line : `${line} ${lines[index + 1] ?? ""}`;
    amountPattern.lastIndex = 0;
    const amounts = [...amountLine.matchAll(amountPattern)];
    if (!amounts.length) return;
    const raw = amounts[amounts.length - 1][0].replace(/,/g, "");
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0 || value > 10_000_000) return;
    const score = /grand\s+total|final\s+(?:cost|amount)|net\s+(?:total|amount|payable)|amount\s+(?:due|payable|paid)|الإجمالي|الاجمالي|الاجمالى|اجمالي|اجمالى|المجموع\s+النهائي|الصافي|صافى|صافي/i.test(line) ? 4 : 1;
    matches.push({ amount: Math.round(value * 100), index, score });
  });

  if (!matches.length) return null;
  matches.sort((a, b) => b.score - a.score || b.index - a.index);
  return matches[0].amount;
}
