import { extractReceiptAmountSuggestion } from "./receipt-extractor";

export { extractReceiptAmounts, extractReceiptAmountSuggestion, type ReceiptAmounts } from "./receipt-extractor";

/** Backwards-compatible single-amount helper; payable amount is preferred, then total, then paid. */
export function extractReceiptTotal(text: string): number | null {
  return extractReceiptAmountSuggestion(text);
}
