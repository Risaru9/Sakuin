import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "../src/config/env.js";
import { generateWeeklyProactiveInsight } from "../src/modules/ai/ai-weekly-insight.js";
import type { AiTextProviderInput } from "../src/modules/ai/ai.provider.js";

const mocks = vi.hoisted(() => ({
  findUsers: vi.fn(),
  findTransactions: vi.fn(),
  saveInsight: vi.fn(),
  getFinancialContext: vi.fn(),
  sendNotification: vi.fn()
}));

vi.mock("../src/db/prisma.js", () => ({
  prisma: {
    user: { findMany: mocks.findUsers },
    transaction: { findMany: mocks.findTransactions },
    chatMessage: { create: mocks.saveInsight }
  }
}));

vi.mock("../src/modules/ai/ai-financial-context.js", () => ({
  getAiFinancialContext: mocks.getFinancialContext
}));

vi.mock("../src/modules/reminders/reminder.service.js", () => ({
  sendGenericPushNotification: mocks.sendNotification
}));

describe("Saran mingguan", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.findUsers.mockResolvedValue([{
      id: "test-user-id",
      name: "Nama Pribadi Uji",
      email: "pribadi@example.test",
      pushSubscriptions: [{ id: "test-subscription" }]
    }]);
    mocks.findTransactions.mockResolvedValue([{
      type: "EXPENSE",
      amount: new Prisma.Decimal("25000"),
      note: "Catatan transaksi pribadi",
      category: { name: "Kategori Pribadi Uji" }
    }]);
    mocks.getFinancialContext.mockResolvedValue({
      safeBalanceLimit: "100000",
      safeToSpend: { availableToSpend: "200000" },
      currentMonth: { topExpenseCategories: [{ name: "Kategori Pribadi Uji" }] }
    });
  });

  it("mengirim agregat tanpa identitas ke model yang dikonfigurasi", async () => {
    const generateText = vi.fn<(input: AiTextProviderInput) => Promise<{ text: string; model: string }>>()
      .mockResolvedValue({ text: "Tinjau pengeluaran terbesar minggu ini.", model: env.GEMINI_MODEL_DEFAULT });

    await expect(generateWeeklyProactiveInsight({ generateText })).resolves.toEqual({
      processedUsers: 1,
      insightsGenerated: 1
    });

    const [{ model, prompt }] = generateText.mock.calls[0];
    expect(model).toBe(env.GEMINI_MODEL_DEFAULT);
    expect(prompt).toContain("Kategori 1: Rp 25.000");
    for (const privateValue of ["test-user-id", "Nama Pribadi Uji", "pribadi@example.test", "Kategori Pribadi Uji", "Catatan transaksi pribadi"]) {
      expect(prompt).not.toContain(privateValue);
    }
    expect(mocks.saveInsight).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: "test-user-id",
        content: "Tinjau pengeluaran terbesar minggu ini.",
        cards: expect.arrayContaining([{ label: "Kategori Terbesar", value: "Kategori Pribadi Uji" }])
      })
    });
    expect(mocks.sendNotification.mock.calls[0][1].body).not.toContain("Nama Pribadi Uji");
  });

  it("menyimpan saran berbasis angka lokal saat penyedia gagal", async () => {
    const generateText = vi.fn().mockRejectedValueOnce(new Error("Provider unavailable"));

    const result = await generateWeeklyProactiveInsight({ generateText });

    expect(result.insightsGenerated).toBe(1);
    expect(mocks.saveInsight).toHaveBeenCalledWith({
      data: expect.objectContaining({
        content: expect.stringContaining("Pengeluaran minggu ini melebihi pemasukan")
      })
    });
  });

  it("mengembalikan nama kategori asli setelah Gemini menjawab tanpa membocorkannya ke prompt", async () => {
    const generateText = vi.fn<(input: AiTextProviderInput) => Promise<{ text: string; model: string }>>()
      .mockResolvedValue({
        text: "Pengeluaran terbesar minggu ini ada di Kategori 1.",
        model: env.GEMINI_MODEL_DEFAULT
      });

    await generateWeeklyProactiveInsight({ generateText });

    expect(generateText.mock.calls[0][0].prompt).not.toContain("Kategori Pribadi Uji");
    expect(mocks.saveInsight).toHaveBeenCalledWith({
      data: expect.objectContaining({
        content: "Pengeluaran terbesar minggu ini ada di Kategori Pribadi Uji."
      })
    });
  });
});
