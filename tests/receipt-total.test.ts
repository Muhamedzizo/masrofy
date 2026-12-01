import { describe, expect, it } from "vitest";
import { extractReceiptTotal } from "../lib/receipt-total";
import { extractReceiptAmounts, extractReceiptAmountSuggestion } from "../lib/receipt-extractor";

describe("extractReceiptTotal", () => {
  it("prefers a labeled grand total over subtotal and tax", () => {
    expect(extractReceiptTotal("Subtotal 90.00\nVAT 10.00\nGrand Total EGP 100.00")).toBe(10000);
  });
  it("reads Arabic-Indic numerals and Arabic total labels", () => {
    expect(extractReceiptTotal("الإجمالي ١٢٣٫٥٠ ج.م")).toBe(12350);
  });
  it("reads totals printed on the line immediately after the label", () => {
    expect(extractReceiptTotal("Grand Total\nEGP 75.25")).toBe(7525);
  });
  it("reads pharmacy-style Final Cost totals", () => {
    expect(extractReceiptTotal("Item\nPrice 75.00\nCost 225.00\nFinal Cost 225.00")).toBe(22500);
  });
  it("prefers the Arabic net amount over a smaller total-column value", () => {
    expect(extractReceiptTotal("الإجمالي 5.39\nالصافي\n208.50\nالمسدّد نقدًا 208.50")).toBe(20850);
  });
  it("recognizes common OCR spellings of the Arabic total and net labels", () => {
    expect(extractReceiptTotal("الاجمالى\n120.00\nصافى 115.00")).toBe(11500);
  });
  it("ignores balances and service fees", () => {
    expect(extractReceiptTotal("الإجمالي 422.00\nالرصيد الحالي 80.00\nمصاريف الخدمة 5.00")).toBe(42200);
  });
  it("prefers explicit grand total when subtotal is present", () => {
    expect(extractReceiptTotal("Total 190.00\nGrand Total 210.00")).toBe(21000);
  });
  it("returns null if there is no clear total label", () => {
    expect(extractReceiptTotal("Coffee 80.00\nWater 20.00")).toBeNull();
  });
  it("returns null instead of guessing when the only amount is a balance", () => {
    expect(extractReceiptTotal("الرصيد المتبقي 500 جنيه")).toBeNull();
  });
});

describe("item totals vs grand total", () => {
  it("does not pick a later per-item total over the invoice grand total", () => {
    expect(extractReceiptTotal("إجمالي الفاتورة 245.00\nصنف 1 الإجمالي 45.00\nصنف 2 الإجمالي 20.00")).toBe(24500);
  });
  it("picks the larger total on a tie between item and grand total", () => {
    expect(extractReceiptTotal("Total 245.00\nItem A Total 45.00")).toBe(24500);
  });
});

describe("extractReceiptAmounts", () => {
  it("extracts Arabic total, due, and paid amounts, including Arabic-Indic digits", () => {
    expect(extractReceiptAmounts("الإجمالي ٢٤٥٫٠٠ ج.م\nالمطلوب\n٢٤٥٫٠٠\nالمدفوع ٢٤٥٫٠٠")).toEqual({
      totalPiasters: 24500,
      amountDuePiasters: 24500,
      amountPaidPiasters: 24500,
    });
  });

  it("distinguishes total due and amount paid from subtotal, tax, and change", () => {
    const text = "Subtotal: 300.00\nTotal Due: 245.00\nAmount Paid: 250.00\nChange: 5.00";
    expect(extractReceiptAmounts(text)).toEqual({
      totalPiasters: null,
      amountDuePiasters: 24500,
      amountPaidPiasters: 25000,
    });
    expect(extractReceiptAmountSuggestion(text)).toBe(24500);
  });

  it("recognizes a grand total and uses it when no due or paid amount is present", () => {
    const text = "Grand Total: EGP 1,245.50";
    expect(extractReceiptAmounts(text)).toEqual({
      totalPiasters: 124550,
      amountDuePiasters: null,
      amountPaidPiasters: null,
    });
    expect(extractReceiptAmountSuggestion(text)).toBe(124550);
  });

  it("parses comma-decimal and dot-grouped money formats", () => {
    expect(extractReceiptAmounts("Total 1.245,50\nPaid 1,200.50")).toEqual({
      totalPiasters: 124550,
      amountDuePiasters: null,
      amountPaidPiasters: 120050,
    });
  });

  it("does not confuse total item quantity with the receipt total", () => {
    expect(extractReceiptAmountSuggestion("إجمالي الكميات 7\nالإجمالي 245\nالمطلوب 245\nالمدفوع 245")).toBe(24500);
  });

  it("does not guess a receipt amount from unlabeled item amounts", () => {
    expect(extractReceiptAmounts("Coffee 80.00\nWater 20.00")).toEqual({
      totalPiasters: null,
      amountDuePiasters: null,
      amountPaidPiasters: null,
    });
  });
});
