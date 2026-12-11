import { env } from "../../config/env.js";
import { prisma } from "../../db/prisma.js";
import { HttpError } from "../../utils/http-error.js";
import { parseQuickTransactionInput } from "../transactions/quick-transaction-parser.js";
import { aiCircuitBreaker } from "./ai.circuit-breaker.js";
import {
  AiProviderConfigurationError,
  createGeminiTextProvider,
  type AiTextProvider
} from "./ai.provider.js";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MAX_AMOUNT = 1_000_000_000_000;
const MAX_ITEMS = 12;

export type ScannedReceiptItem = {
  note: string;
  amount: string;
  type: "EXPENSE" | "INCOME";
  date: string;
  categoryId: string;
  categoryName: string;
};

export type ScanReceiptResult = {
  items: ScannedReceiptItem[];
  composerText: string;
  date: string | null;
};

type RawScannedItem = {
  note?: unknown;
  amount?: unknown;
  type?: unknown;
  date?: unknown;
};

const RECEIPT_SYSTEM_INSTRUCTION =
  "Kamu adalah pembaca struk belanja dan bukti transfer/QRIS Indonesia untuk aplikasi keuangan Sakuin. Balas HANYA JSON valid tanpa markdown atau teks tambahan.";

const RECEIPT_PROMPT = `Baca gambar struk belanja, nota, atau screenshot bukti pembayaran/QRIS/transfer ini.
Keluarkan JSON dengan format persis:
{"items":[{"note":"nama merchant atau barang singkat","amount":25000,"type":"EXPENSE","date":"YYYY-MM-DD"}]}

Aturan penting:
1. Untuk struk minimarket/cafe/restoran, cukup gabungkan jadi 1 transaksi total bayar (grand total/total) dengan note nama toko/merchant singkat (misal "Indomaret", "Kopi Kenangan", "Warteg"), KECUALI ada beberapa transaksi terpisah yang jelas berbeda.
2. Untuk screenshot QRIS/GoPay/OVO/DANA/BCA/Jago/Mandiri, baca total bayar (abaikan biaya admin 0) dan nama penerima/merchant. Jika ini uang masuk / transfer diterima, set type ke "INCOME", selain itu "EXPENSE".
3. amount wajib angka rupiah positif tanpa titik/koma ribuan (misal 18500).
4. date isi "YYYY-MM-DD" jika terlihat jelas di gambar, jika tidak terlihat isi null.
5. Jika gambar bukan struk/bukti pembayaran atau nominal tidak terbaca, kembalikan {"items":[]}.`;

function sanitizeNote(value: unknown) {
  if (typeof value !== "string") {
    return "Belanja";
  }

  const cleaned = value
    .replace(/[\r\n\t,;]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);

  return cleaned || "Belanja";
}

function sanitizeAmount(value: unknown) {
  const num = typeof value === "number" ? value : Number(String(value ?? "").replace(/[^\d.]/g, ""));

  if (!Number.isFinite(num) || num < 1 || num > MAX_AMOUNT) {
    return null;
  }

  return Math.round(num * 100) / 100;
}

export function parseScannedReceiptJson(rawText: string, defaultDate: string) {
  const stripped = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const jsonStart = stripped.indexOf("{");
  const jsonEnd = stripped.lastIndexOf("}");

  if (jsonStart === -1 || jsonEnd <= jsonStart) {
    return [];
  }

  let parsed: { items?: unknown };

  try {
    parsed = JSON.parse(stripped.slice(jsonStart, jsonEnd + 1)) as { items?: unknown };
  } catch {
    return [];
  }

  if (!Array.isArray(parsed.items)) {
    return [];
  }

  const normalized: Array<{ note: string; amount: string; type: "EXPENSE" | "INCOME"; date: string }> = [];

  for (const entry of parsed.items.slice(0, MAX_ITEMS)) {
    if (!entry || typeof entry !== "object") {
      continue;
    }

    const raw = entry as RawScannedItem;
    const amount = sanitizeAmount(raw.amount);

    if (amount === null) {
      continue;
    }

    const type = raw.type === "INCOME" ? "INCOME" : "EXPENSE";
    const date = typeof raw.date === "string" && DATE_PATTERN.test(raw.date.trim())
      ? raw.date.trim()
      : defaultDate;

    normalized.push({
      note: sanitizeNote(raw.note),
      amount: Number.isInteger(amount) ? String(amount) : String(amount),
      type,
      date
    });
  }

  return normalized;
}

export async function scanReceiptToDrafts(
  {
    userId,
    imageBase64,
    mimeType,
    defaultDate
  }: {
    userId: string;
    imageBase64: string;
    mimeType: "image/jpeg" | "image/png" | "image/webp";
    defaultDate: string;
  },
  provider: AiTextProvider = createGeminiTextProvider()
): Promise<ScanReceiptResult> {
  if (!provider.generateFromImage) {
    throw new HttpError("Fitur scan struk belum tersedia di server.", 503);
  }

  let rawText: string;

  try {
    rawText = await aiCircuitBreaker.execute(
      async () => {
        const response = await provider.generateFromImage!({
          systemInstruction: RECEIPT_SYSTEM_INSTRUCTION,
          prompt: RECEIPT_PROMPT,
          imageBase64,
          mimeType,
          model: env.GEMINI_MODEL_DEFAULT,
          maxOutputTokens: 600,
          temperature: 0.1
        });
        return response.text;
      },
      () => {
        throw new HttpError("Layanan scan struk sedang sibuk. Coba lagi sebentar atau ketik manual.", 503);
      }
    );
  } catch (error) {
    if (error instanceof HttpError) {
      throw error;
    }

    if (error instanceof AiProviderConfigurationError) {
      throw new HttpError("Fitur scan struk belum aktif (API key belum diatur).", 503);
    }

    throw new HttpError("Struk belum bisa dibaca saat ini. Coba foto lebih jelas atau ketik manual.", 502);
  }

  const parsedItems = parseScannedReceiptJson(rawText, defaultDate);

  if (parsedItems.length === 0) {
    throw new HttpError(
      "Nominal tidak terbaca dari gambar. Pastikan foto struk atau screenshot QRIS terlihat jelas.",
      422
    );
  }

  const categories = await prisma.category.findMany({
    where: { OR: [{ userId: null }, { userId }] },
    select: { id: true, name: true, type: true }
  });

  const items: ScannedReceiptItem[] = parsedItems.map((item) => {
    const matched = parseQuickTransactionInput({
      input: `${item.type === "INCOME" ? "masuk " : ""}${item.note} ${item.amount}`,
      categories,
      defaultDate: item.date
    }).drafts[0];

    return {
      note: item.note,
      amount: item.amount,
      type: item.type,
      date: item.date,
      categoryId: matched?.categoryId ?? "",
      categoryName: matched?.categoryName ?? (item.type === "INCOME" ? "Pemasukan Lainnya" : "Pengeluaran Lainnya")
    };
  });

  const composerText = items
    .map((item) => `${item.type === "INCOME" ? "masuk " : ""}${item.note} ${item.amount}`)
    .join(", ");

  const uniqueDates = new Set(items.map((item) => item.date));
  const date = uniqueDates.size === 1 ? items[0].date : null;

  return { items, composerText, date };
}
