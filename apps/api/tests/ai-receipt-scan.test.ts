import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  parseScannedReceiptJson,
  scanReceiptToDrafts
} from "../src/modules/ai/ai-receipt-scan.js";

const mocks = vi.hoisted(() => ({
  findCategories: vi.fn()
}));

vi.mock("../src/db/prisma.js", () => ({
  prisma: {
    category: { findMany: mocks.findCategories }
  }
}));

describe("AI receipt & QRIS scan", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.findCategories.mockResolvedValue([
      { id: "cat-food", name: "Makanan", type: "EXPENSE" },
      { id: "cat-other", name: "Pengeluaran Lainnya", type: "EXPENSE" },
      { id: "cat-income", name: "Pemasukan Lainnya", type: "INCOME" }
    ]);
  });

  it("parses JSON wrapped in markdown fences and rejects invalid amounts", () => {
    const parsed = parseScannedReceiptJson(
      '```json\n{"items":[{"note":"Kopi Kenangan","amount":24000,"type":"EXPENSE","date":"2026-12-10"},{"note":"Bad","amount":0,"type":"EXPENSE","date":null}]}\n```',
      "2026-12-11"
    );

    expect(parsed).toEqual([
      { note: "Kopi Kenangan", amount: "24000", type: "EXPENSE", date: "2026-12-10" }
    ]);
  });

  it("maps scanned items to user categories and builds composerText", async () => {
    const generateFromImage = vi.fn().mockResolvedValue({
      text: '{"items":[{"note":"Kopi susu","amount":22000,"type":"EXPENSE","date":"2026-12-10"}]}',
      model: "gemini-2.5-flash"
    });

    const result = await scanReceiptToDrafts(
      {
        userId: "user-1",
        imageBase64: "dGVzdC1pbWFnZS1kYXRhLWJhc2U2NA==",
        mimeType: "image/jpeg",
        defaultDate: "2026-12-11"
      },
      { generateText: vi.fn(), generateFromImage }
    );

    expect(result).toEqual({
      items: [
        {
          note: "Kopi susu",
          amount: "22000",
          type: "EXPENSE",
          date: "2026-12-10",
          categoryId: "cat-food",
          categoryName: "Makanan"
        }
      ],
      composerText: "Kopi susu 22000",
      date: "2026-12-10"
    });
  });

  it("throws 422 when no readable amount is found in the image", async () => {
    const generateFromImage = vi.fn().mockResolvedValue({
      text: '{"items":[]}',
      model: "gemini-2.5-flash"
    });

    await expect(
      scanReceiptToDrafts(
        {
          userId: "user-1",
          imageBase64: "dGVzdC1pbWFnZS1kYXRhLWJhc2U2NA==",
          mimeType: "image/jpeg",
          defaultDate: "2026-12-11"
        },
        { generateText: vi.fn(), generateFromImage }
      )
    ).rejects.toThrow("Nominal tidak terbaca");
  });
});
