import { z } from "zod";

const aiChatHistoryMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z
    .string()
    .trim()
    .min(1, "Isi history tidak boleh kosong")
    .max(1500, "Isi history maksimal 1500 karakter")
});

export const aiChatSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, "Pesan wajib diisi")
    .max(1000, "Pesan maksimal 1000 karakter"),
  history: z.array(aiChatHistoryMessageSchema).max(12).optional().default([])
});

export const aiScanReceiptSchema = z.object({
  imageBase64: z
    .string()
    .trim()
    .min(20, "Gambar struk tidak valid")
    .max(900_000, "Ukuran gambar terlalu besar, coba foto ulang"),
  mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  defaultDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal tidak valid")
    .optional()
});

export type AiScanReceiptRequest = z.infer<typeof aiScanReceiptSchema>;