import { useMutation, useQueryClient } from "@tanstack/react-query";
import { dismissSnack, showSnack } from "../../components/saku";
import { useToast } from "../../components/toast/ToastProvider";
import { ApiClientError } from "../../lib/api-client";
import { addToOfflineQueue, removeFromOfflineQueue } from "../../lib/offline-queue";
import { queryKeys } from "../../lib/query-keys";
import type { Category } from "../categories/category.types";
import { formatSignedAmount } from "../quick-composer/composer-logic";
import {
  addTransactionToListCaches,
  addTransactionToSummaryCache,
  getSummaryCacheSnapshot,
  getTransactionListCacheSnapshot,
  markTransactionDerivedDataStale,
  removeTransactionFromListCaches,
  removeTransactionFromSummaryCache,
  restoreSummaryCacheSnapshot,
  restoreTransactionListCacheSnapshot,
  updateTransactionInListCaches,
  updateTransactionInSummaryCache
} from "../transactions/transaction-cache";
import { getTodayInputValue, toIsoDate } from "../transactions/transaction-date";
import {
  createTransaction,
  deleteTransaction,
  updateTransaction
} from "../transactions/transaction.service";
import type {
  CreateTransactionInput,
  Transaction,
  TransactionType
} from "../transactions/transaction.types";
import { formatDayLabel, formatMonthLabel, isPendingTransaction } from "./beranda-data";

export type TransactionEdit = {
  note: string | null;
  amount: string;
  type: TransactionType;
  categoryId: string;
  /** ISO date; only set when the user picked another day. */
  date?: string;
};

type UpdateVariables = {
  transaction: Transaction;
  edit: TransactionEdit;
};

function getErrorMessage(error: unknown) {
  if (error instanceof ApiClientError || error instanceof Error) {
    return error.message;
  }

  return "Terjadi kesalahan. Silakan coba lagi.";
}

export function getTransactionName(transaction: Transaction) {
  return transaction.note?.trim() || transaction.category.name;
}

function describeForSnack(transaction: Transaction) {
  return `${transaction.category.name} · ${formatSignedAmount(transaction.amount, transaction.type)}`;
}

function applyEdit(
  transaction: Transaction,
  edit: TransactionEdit,
  categories: Category[]
): Transaction {
  const category = categories.find((item) => item.id === edit.categoryId);

  return {
    ...transaction,
    type: edit.type,
    amount: edit.amount,
    note: edit.note,
    date: edit.date ?? transaction.date,
    categoryId: edit.categoryId,
    category: category
      ? {
          id: category.id,
          name: category.name,
          type: category.type,
          icon: category.icon,
          color: category.color,
          isDefault: category.isDefault
        }
      : transaction.category,
    updatedAt: new Date().toISOString()
  };
}

function toCreateInput(transaction: Transaction): CreateTransactionInput {
  return {
    type: transaction.type,
    amount: String(Number(transaction.amount)),
    categoryId: transaction.categoryId || transaction.category.id,
    date: transaction.date,
    ...(transaction.note ? { note: transaction.note } : {})
  };
}

/** Edit, delete and undo-delete for rows in the Beranda and search lists. */
export function useTransactionActions({
  categories
}: {
  categories: Category[];
}) {
  const queryClient = useQueryClient();
  const { addToast } = useToast();

  async function snapshotCaches() {
    await queryClient.cancelQueries({ queryKey: queryKeys.transactions.all });

    return {
      previousLists: getTransactionListCacheSnapshot(queryClient),
      previousSummary: getSummaryCacheSnapshot(queryClient)
    };
  }

  function restoreCaches(
    context: Awaited<ReturnType<typeof snapshotCaches>> | undefined
  ) {
    restoreTransactionListCacheSnapshot(queryClient, context?.previousLists);
    restoreSummaryCacheSnapshot(queryClient, context?.previousSummary);
  }

  const updateMutation = useMutation({
    mutationFn: ({ transaction, edit }: UpdateVariables) =>
      updateTransaction(transaction.id, {
        type: edit.type,
        amount: edit.amount,
        categoryId: edit.categoryId,
        // The API stores an empty note as null.
        note: edit.note ?? "",
        ...(edit.date ? { date: edit.date } : {})
      }),

    onMutate: async ({ transaction, edit }) => {
      const context = await snapshotCaches();
      const next = applyEdit(transaction, edit, categories);

      updateTransactionInListCaches(queryClient, next);
      updateTransactionInSummaryCache(queryClient, {
        previousTransaction: transaction,
        nextTransaction: next
      });

      return context;
    },

    onSuccess: (saved) => {
      updateTransactionInListCaches(queryClient, saved);
      showSnack({
        title: "Perubahan tersimpan",
        detail: `${getTransactionName(saved)} · ${formatSignedAmount(saved.amount, saved.type)}`,
        mood: "happy",
        highlightIds: [saved.id],
        highlightTag: "Diubah"
      });
    },

    onError: (error, _variables, context) => {
      restoreCaches(context);
      addToast({
        variant: "error",
        title: "Perubahan belum tersimpan",
        description: getErrorMessage(error)
      });
    },

    onSettled: () => markTransactionDerivedDataStale(queryClient)
  });

  const restoreMutation = useMutation({
    mutationFn: async (transaction: Transaction) => {
      if (isPendingTransaction(transaction)) {
        addToOfflineQueue(toCreateInput(transaction));
        return null;
      }

      return createTransaction(toCreateInput(transaction));
    },

    onMutate: (transaction) => {
      if (!isPendingTransaction(transaction)) {
        addTransactionToListCaches(queryClient, transaction);
        addTransactionToSummaryCache(queryClient, transaction);
      }
    },

    onSuccess: (saved, transaction) => {
      if (!saved) {
        return;
      }

      // Same amounts as the optimistic row, so only the list needs the new id.
      removeTransactionFromListCaches(queryClient, transaction.id);
      addTransactionToListCaches(queryClient, saved);
    },

    onError: (error, transaction) => {
      removeTransactionFromListCaches(queryClient, transaction.id);
      removeTransactionFromSummaryCache(queryClient, transaction);
      addToast({
        variant: "error",
        title: "Catatan belum kembali",
        description: getErrorMessage(error)
      });
    },

    onSettled: () => markTransactionDerivedDataStale(queryClient)
  });

  const deleteMutation = useMutation({
    mutationFn: async (transaction: Transaction) => {
      if (isPendingTransaction(transaction)) {
        removeFromOfflineQueue(transaction.id);
        return;
      }

      await deleteTransaction(transaction.id);
    },

    onMutate: async (transaction) => {
      const context = await snapshotCaches();

      removeTransactionFromListCaches(queryClient, transaction.id);
      removeTransactionFromSummaryCache(queryClient, transaction);
      showSnack({
        title: `${getTransactionName(transaction)} dihapus`,
        detail: describeForSnack(transaction),
        mood: "worried",
        actionLabel: "Batalkan",
        onAction: () => restoreMutation.mutate(transaction)
      });

      return context;
    },

    onError: (error, _transaction, context) => {
      restoreCaches(context);
      dismissSnack();
      addToast({
        variant: "error",
        title: "Catatan belum terhapus",
        description: getErrorMessage(error)
      });
    },

    onSettled: () => markTransactionDerivedDataStale(queryClient)
  });

  const undoDuplicateMutation = useMutation({
    mutationFn: async (transaction: Transaction) => {
      if (isPendingTransaction(transaction)) {
        removeFromOfflineQueue(transaction.id);
        return;
      }

      await deleteTransaction(transaction.id);
    },

    onMutate: (transaction) => {
      removeTransactionFromListCaches(queryClient, transaction.id);
      removeTransactionFromSummaryCache(queryClient, transaction);
    },

    onError: (error) => {
      addToast({
        variant: "error",
        title: "Gagal membatalkan",
        description: getErrorMessage(error)
      });
    },

    onSettled: () => markTransactionDerivedDataStale(queryClient)
  });

  const duplicateMutation = useMutation({
    mutationFn: (transaction: Transaction) =>
      createTransaction({
        ...toCreateInput(transaction),
        date: toIsoDate(getTodayInputValue())
      }),

    onMutate: async (transaction) => {
      const context = await snapshotCaches();
      const now = new Date().toISOString();
      const optimistic: Transaction = {
        ...transaction,
        id: `optimistic-dup-${Date.now()}`,
        date: toIsoDate(getTodayInputValue()),
        createdAt: now,
        updatedAt: now
      };

      addTransactionToListCaches(queryClient, optimistic);
      addTransactionToSummaryCache(queryClient, optimistic);

      return { ...context, optimisticId: optimistic.id };
    },

    onSuccess: (saved, _transaction, context) => {
      if (context?.optimisticId) {
        removeTransactionFromListCaches(queryClient, context.optimisticId);
      }

      restoreSummaryCacheSnapshot(queryClient, context?.previousSummary);
      addTransactionToListCaches(queryClient, saved);
      addTransactionToSummaryCache(queryClient, saved);
      showSnack({
        title: `Yay, ${getTransactionName(saved).toLowerCase()} dicatat lagi!`,
        detail: describeForSnack(saved),
        mood: "wow",
        actionLabel: "Batalkan",
        onAction: () => undoDuplicateMutation.mutate(saved),
        highlightIds: [saved.id]
      });
    },

    onError: (error, _transaction, context) => {
      restoreCaches(context);
      addToast({
        variant: "error",
        title: "Catatan belum tercatat lagi",
        description: getErrorMessage(error)
      });
    },

    onSettled: () => markTransactionDerivedDataStale(queryClient)
  });

  const bulkDateRestoreMutation = useMutation({
    mutationFn: (originals: Transaction[]) =>
      Promise.all(
        originals.map((transaction) =>
          updateTransaction(transaction.id, {
            type: transaction.type,
            amount: String(Number(transaction.amount)),
            categoryId: transaction.categoryId || transaction.category.id,
            note: transaction.note ?? "",
            date: transaction.date
          })
        )
      ),

    onMutate: async (originals) => {
      const context = await snapshotCaches();

      for (const transaction of originals) {
        updateTransactionInListCaches(queryClient, transaction);
      }

      return context;
    },

    onError: (error, _originals, context) => {
      restoreCaches(context);
      addToast({
        variant: "error",
        title: "Gagal mengembalikan tanggal",
        description: getErrorMessage(error)
      });
    },

    onSettled: () => markTransactionDerivedDataStale(queryClient)
  });

  const bulkDateMutation = useMutation({
    // shortcut: parallel PUT per item, add a bulk date endpoint if users routinely move 20+ items at once.
    mutationFn: async ({
      transactions,
      dateKey
    }: {
      transactions: Transaction[];
      dateKey: string;
      viewedMonthKey?: string;
    }) => {
      const isoDate = toIsoDate(dateKey);
      const settled = await Promise.allSettled(
        transactions.map((transaction) =>
          updateTransaction(transaction.id, {
            type: transaction.type,
            amount: String(Number(transaction.amount)),
            categoryId: transaction.categoryId || transaction.category.id,
            note: transaction.note ?? "",
            date: isoDate
          })
        )
      );

      const saved: Transaction[] = [];
      const succeededOriginals: Transaction[] = [];
      const failedOriginals: Transaction[] = [];
      let firstError: unknown = null;

      settled.forEach((result, index) => {
        if (result.status === "fulfilled") {
          saved.push(result.value);
          succeededOriginals.push(transactions[index]);
        } else {
          failedOriginals.push(transactions[index]);
          firstError ??= result.reason;
        }
      });

      if (saved.length === 0) {
        throw firstError ?? new Error("Tanggal belum berhasil diubah.");
      }

      return { saved, succeededOriginals, failedOriginals };
    },

    onMutate: async ({ transactions, dateKey }) => {
      const context = await snapshotCaches();
      const isoDate = toIsoDate(dateKey);
      const now = new Date().toISOString();

      for (const transaction of transactions) {
        const next: Transaction = { ...transaction, date: isoDate, updatedAt: now };
        updateTransactionInListCaches(queryClient, next);
        updateTransactionInSummaryCache(queryClient, {
          previousTransaction: transaction,
          nextTransaction: next
        });
      }

      return context;
    },

    onSuccess: ({ saved, succeededOriginals, failedOriginals }, { dateKey, viewedMonthKey }) => {
      for (const transaction of saved) {
        updateTransactionInListCaches(queryClient, transaction);
      }

      for (const failed of failedOriginals) {
        updateTransactionInListCaches(queryClient, failed);
      }

      const todayKey = getTodayInputValue();
      const targetMonthKey = dateKey.slice(0, 7);
      const monthNote =
        viewedMonthKey && targetMonthKey !== viewedMonthKey
          ? ` · Masuk ke ${formatMonthLabel(targetMonthKey)}`
          : "";

      showSnack({
        title: `${saved.length} catatan dipindah`,
        detail: `Ke ${formatDayLabel(dateKey, todayKey)}${monthNote}`,
        mood: "happy",
        actionLabel: "Batalkan",
        onAction: () => bulkDateRestoreMutation.mutate(succeededOriginals),
        highlightIds: saved.map((transaction) => transaction.id),
        highlightTag: "Dipindah"
      });

      if (failedOriginals.length > 0) {
        addToast({
          variant: "error",
          title: `${failedOriginals.length} catatan gagal dipindah`,
          description: "Coba lagi untuk catatan yang belum berpindah."
        });
      }
    },

    onError: (error, _variables, context) => {
      restoreCaches(context);
      addToast({
        variant: "error",
        title: "Tanggal belum berubah",
        description: getErrorMessage(error)
      });
    },

    onSettled: () => markTransactionDerivedDataStale(queryClient)
  });

  return {
    updateTransaction: (transaction: Transaction, edit: TransactionEdit) =>
      updateMutation.mutate({ transaction, edit }),
    deleteTransaction: (transaction: Transaction) => deleteMutation.mutate(transaction),
    duplicateTransaction: (transaction: Transaction) => duplicateMutation.mutate(transaction),
    updateTransactionsDate: (
      transactions: Transaction[],
      dateKey: string,
      viewedMonthKey?: string
    ) => bulkDateMutation.mutate({ transactions, dateKey, viewedMonthKey })
  };
}
