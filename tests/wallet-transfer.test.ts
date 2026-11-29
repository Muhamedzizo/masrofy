import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  listBalanceEvents: vi.fn(),
  listExpenses: vi.fn(),
  listSalaryRules: vi.fn(),
  saveBalanceEvent: vi.fn(),
  saveSalaryRule: vi.fn(),
}));

vi.mock("@/lib/expense-db", () => db);

import { transferWalletBalance } from "../lib/wallet";

describe("transferWalletBalance", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.listBalanceEvents.mockResolvedValue([
      {
        id: "opening:cash",
        type: "opening",
        amountPiasters: 10_000,
        occurredAt: 100,
        source: "cash",
        description: "الرصيد الحالي",
      },
    ]);
    db.listExpenses.mockResolvedValue([]);
    db.listSalaryRules.mockResolvedValue([]);
    db.saveBalanceEvent.mockResolvedValue(undefined);
  });

  it("records a transfer from the source wallet to the destination", async () => {
    await transferWalletBalance({
      from: "cash",
      to: "instapay",
      amountPiasters: 2_500,
      occurredAt: 200,
    });

    expect(db.saveBalanceEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "transfer",
        amountPiasters: 2_500,
        occurredAt: 200,
        source: "cash",
        destinationSource: "instapay",
        description: "تحويل بين وسائل الدفع",
      }),
    );
  });

  it("rejects a transfer to the same payment method", async () => {
    await expect(
      transferWalletBalance({ from: "cash", to: "cash", amountPiasters: 100 }),
    ).rejects.toThrow("وسيلتي دفع مختلفتين");
    expect(db.saveBalanceEvent).not.toHaveBeenCalled();
  });

  it("rejects a transfer larger than the available balance", async () => {
    await expect(
      transferWalletBalance({
        from: "cash",
        to: "instapay",
        amountPiasters: 10_001,
        occurredAt: 200,
      }),
    ).rejects.toThrow("الرصيد المتاح غير كافٍ");
    expect(db.saveBalanceEvent).not.toHaveBeenCalled();
  });
});
