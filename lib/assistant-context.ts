import type { Expense } from "@/lib/expense-db";
import type { ExpenseCategory } from "@/lib/categories";
import type { PaymentMethod } from "@/lib/personalization";

export type AssistantAggregateLine = {
  id: string;
  label: string;
  amountPiasters: number;
  count: number;
};

export type AssistantPeriodSummary = {
  period: string;
  totalPiasters: number;
  count: number;
  categories: AssistantAggregateLine[];
  paymentSources: AssistantAggregateLine[];
};

function localDayStart(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function summarizePeriod(
  expenses: Expense[],
  period: string,
  startAt: number,
  endAt: number,
  categories: ExpenseCategory[],
  paymentMethods: PaymentMethod[],
): AssistantPeriodSummary {
  const categoryTotals = new Map<string, { amountPiasters: number; count: number }>();
  const sourceTotals = new Map<string, { amountPiasters: number; count: number }>();
  for (const expense of expenses) {
    if (
      expense.status !== "confirmed" ||
      expense.direction === "incoming" ||
      expense.occurredAt < startAt ||
      expense.occurredAt >= endAt
    ) continue;
    const category = categoryTotals.get(expense.categoryId) ?? { amountPiasters: 0, count: 0 };
    category.amountPiasters += expense.amountPiasters;
    category.count += 1;
    categoryTotals.set(expense.categoryId, category);
    const source = sourceTotals.get(expense.source) ?? { amountPiasters: 0, count: 0 };
    source.amountPiasters += expense.amountPiasters;
    source.count += 1;
    sourceTotals.set(expense.source, source);
  }
  const lines = (
    totals: Map<string, { amountPiasters: number; count: number }>,
    labels: { id: string; label: string }[],
  ): AssistantAggregateLine[] => [...totals.entries()]
    .map(([id, value]) => ({ id, label: labels.find((item) => item.id === id)?.label ?? id, ...value }))
    .sort((a, b) => b.amountPiasters - a.amountPiasters);
  const categoryLines = lines(categoryTotals, categories);
  const paymentLines = lines(sourceTotals, paymentMethods);
  return {
    period,
    totalPiasters: categoryLines.reduce((sum, line) => sum + line.amountPiasters, 0),
    count: categoryLines.reduce((sum, line) => sum + line.count, 0),
    categories: categoryLines,
    paymentSources: paymentLines,
  };
}

/** Produces only totals grouped by day/month, category, and payment source. */
export function buildAssistantSummary(
  expenses: Expense[],
  categories: ExpenseCategory[],
  paymentMethods: PaymentMethod[],
  now = new Date(),
) {
  const today = localDayStart(now);
  const days: AssistantPeriodSummary[] = [];
  for (let offset = 13; offset >= 0; offset -= 1) {
    const start = new Date(today);
    start.setDate(start.getDate() - offset);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    const period = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}`;
    days.push(summarizePeriod(expenses, period, start.getTime(), end.getTime(), categories, paymentMethods));
  }

  const months: AssistantPeriodSummary[] = [];
  const currentMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  for (let offset = 11; offset >= 0; offset -= 1) {
    const start = new Date(currentMonth.getFullYear(), currentMonth.getMonth() - offset, 1);
    const end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
    const period = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}`;
    months.push(summarizePeriod(expenses, period, start.getTime(), end.getTime(), categories, paymentMethods));
  }
  return { today: `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`, days, months };
}
