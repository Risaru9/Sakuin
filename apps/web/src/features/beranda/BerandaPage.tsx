import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, X } from "lucide-react";
import { AppShell } from "../../components/layout/AppShell";
import { BottomSheet, showSnack, StickerButton, useSakuSnack } from "../../components/saku";
import { useOnlineStatus } from "../../hooks/use-online-status";
import { queryKeys } from "../../lib/query-keys";
import { useAuth } from "../auth/auth-context";
import { requestComposerFocus } from "../quick-composer/composer-bridge";
import { getSummary } from "../summary/summary.service";
import { getTodayInputValue } from "../transactions/transaction-date";
import { DateChoiceChips } from "../transactions/TransactionFieldPickers";
import { getTransaction } from "../transactions/transaction.service";
import type { Transaction } from "../transactions/transaction.types";
import { useReferenceData } from "../transactions/use-reference-data";
import {
  buildMonthView,
  describeSafeToSpend,
  fetchWholeMonth,
  formatMonthLabel,
  getMonthListParams,
  isPendingTransaction,
  parseMonthKey,
  splitMonthKey,
  transactionDateKey
} from "./beranda-data";
import { BerandaEmpty, BerandaLoadError } from "./BerandaEmpty";
import { BerandaHeader } from "./BerandaHeader";
import { EditTransactionSheet } from "./EditTransactionSheet";
import { MonthPickerSheet } from "./MonthPickerSheet";
import { TransactionDayList, TransactionListSkeleton } from "./TransactionDayList";
import { usePendingTransactions } from "./use-pending-transactions";
import { useTransactionActions } from "./use-transaction-actions";

const MONTH_STALE_TIME = 60_000;
const SUMMARY_STALE_TIME = 60_000;

const timeFormatter = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit" });

type BerandaPageProps = {
  /** Where the magnifier leads; the dev preview points it at its own route. */
  searchPath?: string;
};

/** Beranda = the month's notes: totals on top, entries by day, the composer at the bottom. */
export function BerandaPage({ searchPath = "/cari" }: BerandaPageProps) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const online = useOnlineStatus();
  const snack = useSakuSnack();
  const [monthSheetOpen, setMonthSheetOpen] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkDateOpen, setBulkDateOpen] = useState(false);
  const [bulkDateKey, setBulkDateKey] = useState(() => getTodayInputValue());

  const todayKey = getTodayInputValue();
  const currentMonthKey = todayKey.slice(0, 7);
  const monthKey = parseMonthKey(searchParams.get("bulan"), currentMonthKey);
  const monthLabel = formatMonthLabel(monthKey);

  const { categories } = useReferenceData();
  const actions = useTransactionActions({ categories });
  const pending = usePendingTransactions(categories);

  const listParams = useMemo(() => getMonthListParams(monthKey), [monthKey]);
  const monthQuery = useQuery({
    queryKey: queryKeys.transactions.list(listParams),
    queryFn: () => fetchWholeMonth(listParams),
    staleTime: MONTH_STALE_TIME,
    refetchOnWindowFocus: false
  });
  const summaryQuery = useQuery({
    queryKey: queryKeys.summary,
    queryFn: () => getSummary(),
    staleTime: SUMMARY_STALE_TIME,
    refetchOnWindowFocus: false
  });

  const view = useMemo(
    () => buildMonthView({ items: monthQuery.data?.items ?? [], pending, monthKey, todayKey }),
    [monthQuery.data, pending, monthKey, todayKey]
  );
  const highlightIds = useMemo(() => new Set(snack?.highlightIds ?? []), [snack]);
  const selectedTransactions = useMemo(
    () =>
      selectedIds.size === 0
        ? []
        : view.groups
            .flatMap((group) => group.items)
            .filter((transaction) => selectedIds.has(transaction.id) && !isPendingTransaction(transaction)),
    [selectedIds, view.groups]
  );
  const isSelecting = selectedTransactions.length > 0;

  useEffect(() => {
    if (!isSelecting || bulkDateOpen) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setSelectedIds(new Set());
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isSelecting, bulkDateOpen]);

  function clearSelection() {
    setSelectedIds(new Set());
    setBulkDateOpen(false);
  }

  function toggleSelection(transaction: Transaction) {
    if (isPendingTransaction(transaction)) {
      return;
    }

    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(transaction.id)) {
        next.delete(transaction.id);
      } else {
        next.add(transaction.id);
      }
      return next;
    });
  }

  function handleRowSelect(transaction: Transaction) {
    if (isSelecting) {
      toggleSelection(transaction);
      return;
    }

    setEditing(transaction);
  }

  function handleRowLongPress(transaction: Transaction) {
    if (isPendingTransaction(transaction)) {
      return;
    }

    setSelectedIds((current) => {
      const next = new Set(current);
      next.add(transaction.id);
      return next;
    });
  }

  function openBulkDateSheet() {
    if (selectedTransactions.length === 0) {
      return;
    }

    setBulkDateKey(transactionDateKey(selectedTransactions[0]));
    setBulkDateOpen(true);
  }

  function applyBulkDate() {
    const targets = selectedTransactions;
    clearSelection();
    if (targets.length > 0) {
      actions.updateTransactionsDate(targets, bulkDateKey, monthKey);
    }
  }

  // The Android widget's "Catat" button opens Beranda with this flag.
  useEffect(() => {
    if (searchParams.get("widgetAction") !== "quick") {
      return;
    }

    requestComposerFocus();
    const next = new URLSearchParams(searchParams);
    next.delete("widgetAction");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    const id = searchParams.get("ubah");
    if (!id || monthQuery.isPending) return;
    let cancelled = false;
    const existing = monthQuery.data?.items.find((item) => item.id === id);
    void (existing ? Promise.resolve(existing) : getTransaction(id)).then(
      (transaction) => { if (!cancelled) setEditing(transaction); },
      () => { if (!cancelled) showSnack({ title: "Catatan gagal dibuka", detail: "Coba lagi saat tersambung internet." }); }
    ).finally(() => {
      if (!cancelled) setSearchParams((current) => {
        const next = new URLSearchParams(current);
        next.delete("ubah");
        return next;
      }, { replace: true });
    });
    return () => { cancelled = true; };
  }, [searchParams, setSearchParams, monthQuery.isPending, monthQuery.data]);

  function selectMonth(nextMonthKey: string) {
    clearSelection();
    const next = new URLSearchParams(searchParams);

    if (nextMonthKey === currentMonthKey) {
      next.delete("bulan");
    } else {
      next.set("bulan", nextMonthKey);
    }

    setSearchParams(next, { replace: true });
  }

  const summary = summaryQuery.data;
  const isLoadingList = monthQuery.isPending && view.count === 0;
  const showLoadError = monthQuery.isError && !monthQuery.data && view.count === 0;
  const isEmpty = !isLoadingList && !showLoadError && view.count === 0;
  const firstTime = isEmpty && summary !== undefined && summary.transactionCount === 0;
  const firstName = user?.name?.trim().split(/\s+/)[0] ?? null;
  const earliestYear = Math.min(
    ...(summary?.availablePeriods.years ?? []),
    splitMonthKey(currentMonthKey).year
  );
  const dataTime = monthQuery.dataUpdatedAt
    ? timeFormatter.format(new Date(monthQuery.dataUpdatedAt))
    : null;

  return (
    <>
      <AppShell bleed offlineNotice="page" showQuickComposer={!isSelecting}>
        <div className="mx-auto w-full max-w-xl">
          <h1 className="sr-only">Catatan {monthLabel}</h1>
          <BerandaHeader
            emptyLabel={firstTime ? "Belum ada catatan" : null}
            isLoading={isLoadingList}
            monthLabel={monthLabel}
            offlineLabel={online ? null : `Offline${dataTime ? ` · data ${dataTime}` : ""}`}
            onOpenMonth={() => setMonthSheetOpen(true)}
            onOpenSearch={() => navigate(`${searchPath}?bulan=${monthKey}`)}
            status={
              monthKey === currentMonthKey && view.count > 0
                ? describeSafeToSpend(summary?.safeToSpend)
                : null
            }
            totals={view.totals}
            totalsUnavailable={showLoadError}
          />

          <div className="mt-1 pb-2">
            {isLoadingList ? <TransactionListSkeleton /> : null}
            {showLoadError ? (
              <BerandaLoadError
                isRetrying={monthQuery.isFetching}
                onRetry={() => void monthQuery.refetch()}
              />
            ) : null}
            {isEmpty ? (
              <BerandaEmpty firstName={firstName} firstTime={firstTime} monthLabel={monthLabel} />
            ) : null}
            {view.count > 0 ? (
              <TransactionDayList
                groups={view.groups}
                highlightIds={highlightIds}
                highlightTag={snack?.highlightTag}
                onLongPress={handleRowLongPress}
                onSelect={handleRowSelect}
                selectedIds={selectedIds}
              />
            ) : null}
          </div>

          {isSelecting ? (
            <div
              aria-label="Aksi catatan terpilih"
              className="sticky bottom-[var(--sakuin-mobile-nav-height)] z-40 mt-4 bg-gradient-to-t from-saku-bg from-85% to-transparent pt-3 pb-2 lg:bottom-0 lg:pb-6"
              role="region"
            >
              <div className="saku-line flex min-h-14 items-center gap-2 rounded-full bg-saku-paper pr-2 pl-2 shadow-saku-sm motion-safe:animate-saku-rise">
                <button
                  aria-label="Batal pilih"
                  className="saku-line-thin saku-press flex size-10 shrink-0 items-center justify-center rounded-full bg-saku-bg focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-saku-accent/30"
                  onClick={clearSelection}
                  type="button"
                >
                  <X aria-hidden="true" className="size-[18px]" strokeWidth={2.6} />
                </button>
                <span className="min-w-0 flex-1 truncate font-saku-head text-[15px] font-semibold">
                  {selectedTransactions.length} dipilih
                </span>
                <StickerButton onClick={openBulkDateSheet} size="md">
                  <CalendarDays aria-hidden="true" className="size-4" strokeWidth={2.6} />
                  Ubah tanggal
                </StickerButton>
              </div>
            </div>
          ) : null}
        </div>
      </AppShell>

      <BottomSheet
        footer={
          <div className="flex gap-2.5">
            <StickerButton onClick={() => setBulkDateOpen(false)} variant="plain">
              Batal
            </StickerButton>
            <StickerButton className="flex-1" onClick={applyBulkDate}>
              Simpan ({selectedTransactions.length})
            </StickerButton>
          </div>
        }
        onClose={() => setBulkDateOpen(false)}
        open={bulkDateOpen}
        subtitle={`${selectedTransactions.length} catatan akan dikelompokkan ke tanggal ini`}
        title="Ubah tanggal"
      >
        <DateChoiceChips onChange={setBulkDateKey} todayKey={todayKey} value={bulkDateKey} />
      </BottomSheet>

      <MonthPickerSheet
        currentMonthKey={currentMonthKey}
        earliestYear={earliestYear}
        monthlyTrend={summary?.monthlyTrend ?? []}
        onClose={() => setMonthSheetOpen(false)}
        onSelect={selectMonth}
        open={monthSheetOpen}
        selectedMonthKey={monthKey}
      />

      <EditTransactionSheet
        categories={categories}
        onClose={() => setEditing(null)}
        onDelete={(transaction) => {
          setEditing(null);
          actions.deleteTransaction(transaction);
        }}
        onDuplicate={(transaction) => {
          setEditing(null);
          actions.duplicateTransaction(transaction);
        }}
        onSave={(transaction, edit) => {
          setEditing(null);
          actions.updateTransaction(transaction, edit);
        }}
        todayKey={todayKey}
        transaction={editing}
      />
    </>
  );
}
