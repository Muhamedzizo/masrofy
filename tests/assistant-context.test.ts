import { describe, expect, it } from "vitest";
import { buildAssistantSummary } from "../lib/assistant-context";
import type { Expense } from "../lib/expense-db";
import { DEFAULT_CATEGORIES } from "../lib/categories";

const paymentMethods = [{ id: "cash", label: "كاش" }];

const base: Expense = {
  id: "sample-1",
  amountPiasters: 12500,
  occurredAt: new Date(2026, 10, 26, 9, 30).getTime(),
  source: "cash",
  direction: "outgoing",
  description: "local-only secret description",
  categoryId: "food",
  status: "confirmed",
  origin: "manual",
};

describe("buildAssistantSummary", () => {
  it("aggregates confirmed outgoing expenses locally by day, category, and source", () => {
    const summary = buildAssistantSummary(
      [base], DEFAULT_CATEGORIES, paymentMethods, new Date(2026, 10, 26, 12),
    );
    const today = summary.days.at(-1)!;
    expect(today.totalPiasters).toBe(12500);
    expect(today.categories).toEqual([{ id: "food", label: "طعام", amountPiasters: 12500, count: 1 }]);
    expect(today.paymentSources).toEqual([{ id: "cash", label: "كاش", amountPiasters: 12500, count: 1 }]);
    expect(JSON.stringify(summary)).not.toContain("local-only secret description");
  });

  it("excludes pending and incoming items from spending reports", () => {
    const incoming = { ...base, id: "sample-2", amountPiasters: 20000, direction: "incoming" as const };
    const pending = { ...base, id: "sample-3", amountPiasters: 30000, status: "pending" as const };
    const summary = buildAssistantSummary(
      [base, incoming, pending], DEFAULT_CATEGORIES, paymentMethods, new Date(2026, 10, 26, 12),
    );
    expect(summary.days.at(-1)?.totalPiasters).toBe(12500);
    expect(summary.months.at(-1)?.count).toBe(1);
  });

  it("keeps the report window bounded to 14 daily and 12 monthly aggregates", () => {
    const summary = buildAssistantSummary([], DEFAULT_CATEGORIES, paymentMethods, new Date(2026, 10, 26));
    expect(summary.days).toHaveLength(14);
    expect(summary.months).toHaveLength(12);
  });
});
