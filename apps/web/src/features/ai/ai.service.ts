import { apiRequest } from "../../lib/api-client";
import type { AiChatRequest, AiChatResponse, AiChatMessage } from "./ai.types";

export type ScannedReceiptItem = {
  note: string;
  amount: string;
  type: "EXPENSE" | "INCOME";
  date: string;
  categoryId: string;
  categoryName: string;
};

export type ScanReceiptResponse = {
  items: ScannedReceiptItem[];
  composerText: string;
  date: string | null;
};

export function sendAiChatMessage(input: AiChatRequest) {
  return apiRequest<AiChatResponse & { id?: string }>("/api/ai/chat", {
    method: "POST",
    body: input
  });
}

export function scanReceiptImage(input: {
  imageBase64: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  defaultDate: string;
}) {
  return apiRequest<ScanReceiptResponse>("/api/ai/scan-receipt", {
    method: "POST",
    body: input
  });
}

export function getAiChatHistory() {
  return apiRequest<AiChatMessage[]>("/api/ai/chat", {
    method: "GET"
  });
}

export function clearAiChatHistory() {
  return apiRequest<{ success: boolean }>("/api/ai/chat", {
    method: "DELETE"
  });
}