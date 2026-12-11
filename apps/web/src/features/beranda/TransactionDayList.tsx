import { useEffect, useRef, type PointerEvent, type ReactNode } from "react";
import { Check, CloudOff } from "lucide-react";
import { CategoryBadge } from "../../components/saku";
import { cn } from "../../lib/cn";
import { formatSignedAmount } from "../quick-composer/composer-logic";
import type { Transaction } from "../transactions/transaction.types";
import { formatPlainAmount, isPendingTransaction, type DayGroup } from "./beranda-data";
import { getTransactionName } from "./use-transaction-actions";

const LONG_PRESS_MS = 450;
const MOVE_CANCEL_PX = 10;

export function DayHeader({ label, trailing }: { label: string; trailing?: string }) {
  return (
    <div className="flex items-center justify-between px-2 pt-3 pb-0.5">
      <h3 className="saku-line-thin inline-flex items-center rounded-full bg-saku-paper px-2.5 py-0.5 text-xs font-black">
        {label}
      </h3>
      {trailing ? <span className="text-xs font-extrabold text-saku-muted">{trailing}</span> : null}
    </div>
  );
}

function describeDayTotal(group: Pick<DayGroup, "expense" | "income">) {
  const parts: string[] = [];

  if (group.income > 0) {
    parts.push(`Masuk ${formatPlainAmount(group.income)}`);
  }

  if (group.expense > 0) {
    parts.push(`Keluar ${formatPlainAmount(group.expense)}`);
  }

  return parts.length > 0 ? parts.join(" · ") : undefined;
}

type TransactionRowProps = {
  transaction: Transaction;
  isLast: boolean;
  isFresh: boolean;
  /** Sticker shown on a fresh row. */
  freshTag?: string;
  selectionMode?: boolean;
  isSelected?: boolean;
  onSelect: (transaction: Transaction) => void;
  onLongPress?: (transaction: Transaction) => void;
  /** Replaces the plain name, e.g. with the search match marked. */
  title?: ReactNode;
  subtitle?: string;
};

export function TransactionRow({
  transaction,
  isLast,
  isFresh,
  freshTag = "Baru!",
  selectionMode = false,
  isSelected = false,
  onSelect,
  onLongPress,
  title,
  subtitle
}: TransactionRowProps) {
  const pending = isPendingTransaction(transaction);
  const income = transaction.type === "INCOME";
  const name = getTransactionName(transaction);
  const highlighted = isSelected || isFresh || pending;
  const canLongPress = Boolean(onLongPress) && !pending;

  const timerRef = useRef<number | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const heldRef = useRef(false);

  function clearHoldTimer() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startRef.current = null;
  }

  useEffect(() => clearHoldTimer, []);

  function handlePointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (!canLongPress || selectionMode || event.button > 0) {
      return;
    }

    heldRef.current = false;
    startRef.current = { x: event.clientX, y: event.clientY };
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      startRef.current = null;
      heldRef.current = true;
      navigator.vibrate?.(15);
      onLongPress?.(transaction);
    }, LONG_PRESS_MS);
  }

  function handlePointerMove(event: PointerEvent<HTMLButtonElement>) {
    const start = startRef.current;

    if (!start) {
      return;
    }

    if (
      Math.abs(event.clientX - start.x) > MOVE_CANCEL_PX ||
      Math.abs(event.clientY - start.y) > MOVE_CANCEL_PX
    ) {
      clearHoldTimer();
    }
  }

  function handleClick() {
    if (heldRef.current) {
      heldRef.current = false;
      return;
    }

    onSelect(transaction);
  }

  return (
    <li>
      <button
        aria-label={`${name}, ${transaction.category.name}, ${formatSignedAmount(transaction.amount, transaction.type)}${pending ? ", menunggu sinyal" : ""}. ${selectionMode ? (isSelected ? "Terpilih, ketuk untuk batal pilih." : "Ketuk untuk memilih.") : "Ketuk untuk mengubah."}`}
        aria-pressed={selectionMode ? isSelected : undefined}
        className={cn(
          "flex w-full items-center gap-3 rounded-2xl pl-2 text-left focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-saku-accent/30",
          canLongPress && "select-none",
          highlighted && "bg-saku-coin-soft"
        )}
        onClick={handleClick}
        onContextMenu={(event) => {
          if (canLongPress) {
            event.preventDefault();
          }
        }}
        onPointerCancel={clearHoldTimer}
        onPointerDown={handlePointerDown}
        onPointerLeave={clearHoldTimer}
        onPointerMove={handlePointerMove}
        onPointerUp={clearHoldTimer}
        type="button"
      >
        <span className="relative flex shrink-0">
          <CategoryBadge icon={transaction.category.icon} name={transaction.category.name} />
          {selectionMode && !pending ? (
            <span
              className={cn(
                "saku-line-hair absolute -right-1 -bottom-1 flex size-[19px] items-center justify-center rounded-full",
                isSelected ? "bg-saku-accent text-white" : "bg-white"
              )}
            >
              {isSelected ? <Check aria-hidden="true" className="size-3" strokeWidth={3.4} /> : null}
            </span>
          ) : pending ? (
            <span className="saku-line-hair absolute -right-1 -bottom-1 flex size-[17px] items-center justify-center rounded-full bg-white">
              <CloudOff aria-hidden="true" className="size-2.5" strokeWidth={2.8} />
            </span>
          ) : null}
        </span>
        <span
          className={cn(
            "flex min-h-14 min-w-0 flex-1 items-center gap-2 pr-2.5",
            !isLast && !highlighted && "border-b-2 border-dashed border-saku-dash"
          )}
        >
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-extrabold">{title ?? name}</span>
            {subtitle ? (
              <span className="block truncate text-xs font-bold text-saku-muted">{subtitle}</span>
            ) : null}
          </span>
          {pending ? (
            <span className="saku-line-hair shrink-0 rounded-full bg-saku-coin px-2 font-saku-head text-[11px] font-semibold">
              Menunggu sinyal
            </span>
          ) : isFresh ? (
            <span className="saku-line-hair shrink-0 rounded-full bg-saku-coin px-2 font-saku-head text-[11px] font-semibold motion-safe:animate-saku-pop">
              {freshTag}
            </span>
          ) : null}
          <span
            className={cn(
              "ml-auto shrink-0 font-saku-head text-[17px] font-semibold",
              income ? "text-saku-income" : "text-saku-ink"
            )}
          >
            {formatSignedAmount(transaction.amount, transaction.type)}
          </span>
        </span>
      </button>
    </li>
  );
}

type TransactionDayListProps = {
  groups: DayGroup[];
  highlightIds: ReadonlySet<string>;
  highlightTag?: string;
  selectedIds?: ReadonlySet<string>;
  onSelect: (transaction: Transaction) => void;
  onLongPress?: (transaction: Transaction) => void;
};

export function TransactionDayList({
  groups,
  highlightIds,
  highlightTag,
  selectedIds,
  onSelect,
  onLongPress
}: TransactionDayListProps) {
  const selectionMode = Boolean(selectedIds && selectedIds.size > 0);

  return (
    <div className="px-1">
      {groups.map((group) => (
        <section aria-label={group.label} key={group.dateKey}>
          <DayHeader label={group.label} trailing={describeDayTotal(group)} />
          <ul className="flex flex-col">
            {group.items.map((transaction, index) => (
              <TransactionRow
                freshTag={highlightTag}
                isFresh={highlightIds.has(transaction.id)}
                isLast={index === group.items.length - 1}
                isSelected={Boolean(selectedIds?.has(transaction.id))}
                key={transaction.id}
                onLongPress={onLongPress}
                onSelect={onSelect}
                selectionMode={selectionMode}
                transaction={transaction}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function TransactionListSkeleton() {
  return (
    <div aria-label="Memuat catatan" className="px-3 pt-4" role="status">
      {[0, 1, 2, 3, 4].map((index) => (
        <div className="flex min-h-14 items-center gap-3" key={index}>
          <span className="size-[38px] shrink-0 animate-pulse rounded-full bg-saku-track" />
          <span className="h-3.5 flex-1 animate-pulse rounded-full bg-saku-track" />
          <span className="h-3.5 w-16 animate-pulse rounded-full bg-saku-track" />
        </div>
      ))}
    </div>
  );
}
