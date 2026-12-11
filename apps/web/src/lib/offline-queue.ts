import { apiRequest } from "./api-client";
import { getActiveAccountScope } from "./auth-storage";
import type { CreateTransactionInput } from "../features/transactions/transaction.types";

const OFFLINE_QUEUE_KEY = "sakuin_offline_transactions_queue";
const MAX_OFFLINE_QUEUE_ITEMS = 100;
const OFFLINE_QUEUE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface OfflineTransaction extends CreateTransactionInput {
  offlineId: string;
  requestId?: string;
  queuedAt: string;
  ownerScope: string;
}

function createRequestId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }

  return `00000000-0000-4000-8000-${Date.now().toString(16).padStart(12, "0")}`;
}

function getOfflineQueueKey(ownerScope: string) {
  return `${OFFLINE_QUEUE_KEY}:${encodeURIComponent(ownerScope)}`;
}

export function getOfflineQueue(
  ownerScope = getActiveAccountScope()
): OfflineTransaction[] {
  if (typeof window === "undefined") return [];
  if (!ownerScope) return [];

  try {
    const queue = localStorage.getItem(getOfflineQueueKey(ownerScope));
    const parsed = queue ? (JSON.parse(queue) as Partial<OfflineTransaction>[]) : [];
    const cutoff = Date.now() - OFFLINE_QUEUE_TTL_MS;
    const normalized = parsed
      .filter((transaction) => {
        const queuedAt = Date.parse(transaction.queuedAt ?? "");
        return Number.isFinite(queuedAt) && queuedAt >= cutoff;
      })
      .slice(-MAX_OFFLINE_QUEUE_ITEMS)
      .map((transaction) => ({
        ...transaction,
        requestId: transaction.requestId ?? createRequestId()
      })) as OfflineTransaction[];

    if (normalized.length !== parsed.length || normalized.some((item, index) => item.requestId !== parsed[index]?.requestId)) {
      localStorage.setItem(getOfflineQueueKey(ownerScope), JSON.stringify(normalized));
    }

    return normalized;
  } catch (e) {
    console.error("[OfflineQueue] Gagal mengambil antrean offline:", e);
    return [];
  }
}

export function saveOfflineQueue(
  queue: OfflineTransaction[],
  ownerScope = getActiveAccountScope()
) {
  if (typeof window === "undefined") return;
  if (!ownerScope) return;

  try {
    localStorage.setItem(getOfflineQueueKey(ownerScope), JSON.stringify(queue));
    // Trigger custom event agar UI tahu antrean berubah
    window.dispatchEvent(new Event("sakuin-offline-queue-changed"));
  } catch (e) {
    console.error("[OfflineQueue] Gagal menyimpan antrean offline:", e);
  }
}

export function addToOfflineQueue(transaction: CreateTransactionInput) {
  const ownerScope = getActiveAccountScope();

  if (!ownerScope) {
    throw new Error("Akun aktif diperlukan untuk menyimpan transaksi offline.");
  }

  const queue = getOfflineQueue(ownerScope);
  if (queue.length >= MAX_OFFLINE_QUEUE_ITEMS) {
    throw new Error("Antrean offline penuh. Sambungkan perangkat ke internet terlebih dahulu.");
  }

  const newTx: OfflineTransaction = {
    ...transaction,
    offlineId: `offline-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    requestId: createRequestId(),
    queuedAt: new Date().toISOString(),
    ownerScope
  };
  queue.push(newTx);
  saveOfflineQueue(queue, ownerScope);
  console.log("[OfflineQueue] Transaksi ditambahkan ke antrean offline.");
  return newTx;
}

/** Removes a not-yet-synced transaction, e.g. when the user taps "Batalkan". */
export function removeFromOfflineQueue(offlineId: string) {
  const ownerScope = getActiveAccountScope();

  if (!ownerScope) {
    return false;
  }

  const queue = getOfflineQueue(ownerScope);
  const nextQueue = queue.filter((transaction) => transaction.offlineId !== offlineId);

  if (nextQueue.length === queue.length) {
    return false;
  }

  saveOfflineQueue(nextQueue, ownerScope);
  return true;
}

let syncInFlight: Promise<boolean> | null = null;

async function syncOfflineTransactionsInternal(): Promise<boolean> {
  const ownerScope = getActiveAccountScope();

  if (!ownerScope) return false;

  const storedQueue = getOfflineQueue(ownerScope);
  const queue = storedQueue.filter(
    (transaction) => transaction.ownerScope === ownerScope
  );
  if (queue.length === 0) return false;

  console.log(`[OfflineQueue] Memulai sinkronisasi ${queue.length} transaksi offline ke server...`);
  
  try {
    const batchRequestId = queue[0].requestId ?? createRequestId();
    const batchOfflineIds = new Set(queue.map((transaction) => transaction.offlineId));
    const transactions = queue.map((transaction) => {
      const payload = {
        categoryId: transaction.categoryId,
        amount: transaction.amount,
        type: transaction.type,
        date: transaction.date
      };

      return transaction.note === undefined
        ? payload
        : { ...payload, note: transaction.note };
    });

    await apiRequest("/api/transactions/bulk", {
      method: "POST",
      body: {
        requestId: batchRequestId,
        transactions
      }
    });

    const syncedCount = queue.length;
    saveOfflineQueue(
      getOfflineQueue(ownerScope).filter(
        (item) => !batchOfflineIds.has(item.offlineId)
      ),
      ownerScope
    );

    console.log(`[OfflineQueue] Sinkronisasi ${syncedCount} transaksi offline berhasil!`);
    // Trigger refresh transaksi
    window.dispatchEvent(new Event("sakuin:transaction-added"));
    
    // Tampilkan notifikasi toast jika didukung
    window.dispatchEvent(new CustomEvent("sakuin-toast", {
      detail: {
        message: `${syncedCount} transaksi offline berhasil disinkronkan!`,
        type: "success"
      }
    }));
    return true;
  } catch (error) {
    console.error("[OfflineQueue] Gagal sinkronisasi transaksi offline:", error);
    return false;
  }
}

export function syncOfflineTransactions(): Promise<boolean> {
  if (!syncInFlight) {
    syncInFlight = syncOfflineTransactionsInternal().finally(() => {
      syncInFlight = null;
    });
  }

  return syncInFlight;
}

export function hasLegacyOfflineQueue() {
  if (typeof window === "undefined") return false;

  return Boolean(localStorage.getItem(OFFLINE_QUEUE_KEY));
}
