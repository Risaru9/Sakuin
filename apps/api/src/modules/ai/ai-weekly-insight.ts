import type { Transaction } from "@prisma/client";
import { env } from "../../config/env.js";
import { prisma } from "../../db/prisma.js";
import { sendGenericPushNotification } from "../reminders/reminder.service.js";
import { aiCircuitBreaker } from "./ai.circuit-breaker.js";
import {
  getAiFinancialContext,
  type AiFinancialContext
} from "./ai-financial-context.js";
import { createGeminiTextProvider, type AiTextProvider } from "./ai.provider.js";

const WEEKLY_AI_REPLY_MAX_CHARS = 6000;

function normalizeWeeklyAiReply(text: string) {
  return text
    .trim()
    .replace(/\n{3,}/g, "\n\n")
    .slice(0, WEEKLY_AI_REPLY_MAX_CHARS);
}

/** Restore real category names after Gemini replies so privacy stays intact while advice feels personal. */
export function rehydrateWeeklyCategoryNames(
  text: string,
  categories: Array<[string, number]>
) {
  return categories.reduce((result, [name], index) => {
    const pattern = new RegExp(`\\bKategori\\s+${index + 1}\\b`, "gi");
    return result.replace(pattern, name);
  }, text);
}

type WeeklyTransaction = Pick<Transaction, "type" | "amount"> & {
  category: { name: string };
};

function summarizeWeek(transactions: WeeklyTransaction[]) {
  let income = 0;
  let expense = 0;
  const expenseByCategory = new Map<string, number>();

  for (const transaction of transactions) {
    const amount = transaction.amount.toNumber();
    if (transaction.type === "INCOME") {
      income += amount;
      continue;
    }

    expense += amount;
    const category = transaction.category.name;
    expenseByCategory.set(category, (expenseByCategory.get(category) ?? 0) + amount);
  }

  const categories = [...expenseByCategory].sort((a, b) => b[1] - a[1]);
  return { expense, income, categories };
}

function buildWeeklyInsightPrompt(
  summary: ReturnType<typeof summarizeWeek>,
  context: AiFinancialContext
) {
  const categorySummary = summary.categories
    .map(([, amount], index) => `- Kategori ${index + 1}: Rp ${amount.toLocaleString("id-ID")}`)
    .join("\n");

  return `
Halo Gemini,
Berikan saran keuangan mingguan berdasarkan rangkuman tujuh hari terakhir:
- Total Pengeluaran: Rp ${summary.expense.toLocaleString("id-ID")}
- Total Pemasukan: Rp ${summary.income.toLocaleString("id-ID")}
- Pengeluaran per Kategori:
${categorySummary || "Tidak ada transaksi pengeluaran."}

Context Keuangan Saat Ini:
- Safe Balance Limit: Rp ${Number(context.safeBalanceLimit).toLocaleString("id-ID")}
- Sisa Safe-to-Spend: Rp ${Number(context.safeToSpend.availableToSpend).toLocaleString("id-ID")}

Tugasmu:
1. Berikan evaluasi singkat (maks 3-4 kalimat) mengenai pengeluaran minggu ini (misalnya jika ada kategori yang terlalu dominan atau jika pengeluaran melebihi pemasukan).
2. Berikan 2 tindakan hemat yang praktis untuk minggu depan. Nama kategori tidak tersedia, jadi rujuk kategori pengeluaran terbesar secara umum.
3. Gunakan nada bicara yang bersahabat, mendukung (tidak menghakimi), dan profesional dalam Bahasa Indonesia.

Format respons kamu harus berupa string teks markdown yang rapi yang siap ditampilkan ke pengguna.
`;
}

export async function generateWeeklyProactiveInsight(
  provider: AiTextProvider = createGeminiTextProvider()
): Promise<{
  processedUsers: number;
  insightsGenerated: number;
}> {
  const users = await prisma.user.findMany({
    select: {
      id: true,
      pushSubscriptions: { select: { id: true }, take: 1 }
    }
  });

  let processedUsers = 0;
  let insightsGenerated = 0;

  const today = new Date();
  const oneWeekAgo = new Date(today);
  oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);

  for (const user of users) {
    processedUsers++;

    try {
      const weeklyTransactions = await prisma.transaction.findMany({
        where: {
          userId: user.id,
          date: { gte: oneWeekAgo, lte: today }
        },
        select: {
          amount: true,
          type: true,
          category: { select: { name: true } }
        }
      });

      if (weeklyTransactions.length === 0) {
        continue;
      }

      const context = await getAiFinancialContext(user.id);
      const summary = summarizeWeek(weeklyTransactions);
      const topCategory = summary.categories[0]?.[0] ?? "N/A";
      const fallback = summary.expense > summary.income
        ? "Pengeluaran minggu ini melebihi pemasukan. Cek kategori dengan pengeluaran terbesar dan tentukan satu pengeluaran yang bisa dikurangi minggu depan."
        : "Pengeluaran minggu ini masih dalam batas pemasukan. Cek kategori terbesar sebelum menentukan anggaran minggu depan.";

      const aiReply = await aiCircuitBreaker.execute(async () => {
        // Kategori bisa berisi nama atau catatan buatan pengguna. Gemini cukup menerima angka agregat.
        const result = await provider.generateText({
          systemInstruction:
            "Kamu adalah Asisten Finansial Sakuin yang memberi saran mingguan yang bersahabat dan praktis.",
          prompt: buildWeeklyInsightPrompt(summary, context),
          model: env.GEMINI_MODEL_DEFAULT,
          maxOutputTokens: 1200,
          temperature: 0.5
        });

        const normalized = normalizeWeeklyAiReply(result.text);
        return normalized ? rehydrateWeeklyCategoryNames(normalized, summary.categories) : fallback;
      }, () => fallback);

      const cards = [
        {
          label: "Pengeluaran Minggu Ini",
          value: `Rp ${summary.expense.toLocaleString("id-ID")}`
        },
        { label: "Kategori Terbesar", value: topCategory },
        {
          label: "Safe-to-Spend",
          value: `Rp ${Number(context.safeToSpend.availableToSpend).toLocaleString("id-ID")}`
        }
      ];

      await prisma.chatMessage.create({
        data: {
          userId: user.id,
          role: "assistant",
          content: aiReply,
          intent: "SPENDING_ANALYSIS",
          cards,
          suggestions: [
            "Bagaimana cara menghemat minggu ini?",
            "Lihat pengeluaran bulan ini",
            "Target tabungan saya masih realistis?"
          ]
        }
      });

      insightsGenerated++;

      if (user.pushSubscriptions.length > 0) {
        await sendGenericPushNotification(user.id, {
          title: "Saran Finansial Mingguan",
          body: "Saran keuangan minggu ini sudah siap. Buka Sakuin untuk melihat ringkasannya.",
          url: "/asisten",
          tag: "sakuin-weekly-insight"
        });
      }
    } catch (error) {
      console.error(
        JSON.stringify({
          level: "error",
          event: "ai.weekly_insight_failed",
          errorName: error instanceof Error ? error.name : "UnknownError",
          timestamp: new Date().toISOString()
        })
      );
    }
  }

  return {
    processedUsers,
    insightsGenerated
  };
}
