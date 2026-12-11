import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowLeftRight, CalendarDays, ChevronDown, Loader2, RefreshCw, ScanLine, Settings2 } from "lucide-react";
import {
  BottomSheet,
  CategoryBadge,
  SakuMascot,
  SakuSnackHost,
  StickerChip
} from "../../components/saku";
import { useToast } from "../../components/toast/ToastProvider";
import { cn } from "../../lib/cn";
import { scanReceiptImage } from "../ai/ai.service";
import { DateChoiceChips } from "../transactions/TransactionFieldPickers";
import { describeDateKey, formatAmount, formatSignedAmount } from "./composer-logic";
import { subscribeComposerFocus, takeComposerFocusRequest } from "./composer-bridge";
import { ComposerDetailSheet } from "./ComposerDetailSheet";
import { QuickCategorySettingsSheet } from "./QuickCategorySettingsSheet";
import { getQuickCategoryIds, saveQuickCategoryIds } from "./quick-category-preferences";
import { prepareReceiptImage } from "./receipt-image";
import { useQuickComposer } from "./use-quick-composer";
import type { Category } from "../categories/category.types";

const QUICK_AMOUNTS = ["10rb", "15rb", "20rb", "25rb", "50rb", "100rb"] as const;

type QuickComposerProps = {
  className?: string;
};

/**
 * Instagram-comment style entry: type "kopi 18rb", press Enter, done.
 * Guesses appear as chips above the field; tapping one opens the detail sheet.
 */
export function QuickComposer({ className }: QuickComposerProps) {
  const composer = useQuickComposer();
  const { addToast } = useToast();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [dateSheetOpen, setDateSheetOpen] = useState(false);
  const [quickSettingsOpen, setQuickSettingsOpen] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [savedQuickCategoryIds, setSavedQuickCategoryIds] = useState<string[]>(() => getQuickCategoryIds());
  const inputRef = useRef<HTMLInputElement>(null);
  const scanInputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const hintId = useId();
  const { guess, changeText } = composer;
  const quickCategories = useMemo(() => {
    const configured = savedQuickCategoryIds
      .map((categoryId) => composer.categories.find((category) => category.id === categoryId))
      .filter((category): category is Category => Boolean(category));

    if (configured.length > 0) {
      return configured;
    }

    const expenses = composer.categories.filter((category) => category.type === "EXPENSE");
    const preferred = ["makanan", "transportasi", "belanja", "tagihan"];

    return preferred
      .map(
        (name) =>
          expenses.find((category) => category.name.trim().toLowerCase() === name) ??
          expenses.find((category) => category.name.trim().toLowerCase().includes(name))
      )
      .filter((category): category is Category => Boolean(category));
  }, [composer.categories, savedQuickCategoryIds]);

  const selectedQuickCategory = composer.overrides.categoryId
    ? composer.categories.find((category) => category.id === composer.overrides.categoryId) ?? null
    : null;

  useLayoutEffect(() => {
    if (!composer.text.trim() && selectedQuickCategory) {
      inputRef.current?.focus();
    }
  }, [composer.text, selectedQuickCategory]);

  useEffect(() => {
    if (!guess) {
      setSheetOpen(false);
      setDateSheetOpen(false);
    }
  }, [guess]);

  useEffect(() => {
    function handleFocusRequest() {
      const request = takeComposerFocusRequest();

      if (!request) {
        return;
      }

      if (request.text !== undefined) {
        changeText(request.text);
      }

      inputRef.current?.focus();
    }

    handleFocusRequest();
    return subscribeComposerFocus(handleFocusRequest);
  }, [changeText]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    composer.submit();
  }

  function saveFromSheet() {
    if (composer.submit()) {
      setSheetOpen(false);
    }
  }

  function saveQuickSettings(categoryIds: string[]) {
    const validIds = categoryIds
      .filter((categoryId) => composer.categories.some((category) => category.id === categoryId))
      .slice(0, 6);

    if (validIds.length === 0) {
      return;
    }

    setSavedQuickCategoryIds(validIds);
    saveQuickCategoryIds(validIds);
  }

  async function handleReceiptSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) {
      return;
    }

    setIsScanning(true);

    try {
      const prepared = await prepareReceiptImage(file);
      const scanned = await scanReceiptImage({
        ...prepared,
        defaultDate: composer.todayKey
      });

      composer.clearQuickCategory();
      composer.changeText(scanned.composerText);

      if (scanned.date) {
        composer.updateOverrides({ dateKey: scanned.date });
      }

      if (scanned.items.length === 1 && scanned.items[0].categoryId) {
        composer.updateOverrides({
          type: scanned.items[0].type,
          categoryId: scanned.items[0].categoryId
        });
      }

      inputRef.current?.focus();
    } catch (error) {
      addToast({
        variant: "error",
        title: "Struk belum terbaca",
        description:
          error instanceof Error ? error.message : "Coba foto ulang dengan cahaya lebih jelas."
      });
    } finally {
      setIsScanning(false);
    }
  }

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <SakuSnackHost />

      {isScanning ? (
        <p
          className="saku-line-hair inline-flex items-center gap-2 self-start rounded-2xl bg-saku-coin-soft px-3 py-1.5 text-xs font-extrabold text-saku-ink motion-safe:animate-saku-rise"
          role="status"
        >
          <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
          Saku lagi baca struk…
        </p>
      ) : null}

      {composer.hint ? (
        <p
          className="saku-line-hair self-start rounded-2xl bg-saku-coin-soft px-3 py-1.5 text-xs font-extrabold text-saku-ink motion-safe:animate-saku-rise"
          id={hintId}
          role="alert"
        >
          {composer.hint.message}
          {composer.hint.canRetry ? (
            <button
              className="ml-2 inline-flex items-center gap-1 font-black text-saku-accent underline"
              onClick={composer.retryCategories}
              type="button"
            >
              <RefreshCw aria-hidden="true" className="size-3" />
              Muat ulang
            </button>
          ) : null}
        </p>
      ) : null}

      {!composer.text.trim() && quickCategories.length > 0 ? (
        <div aria-label="Transaksi cepat" className="-mx-1 px-1" role="group">
          <div className="mb-1 flex items-center justify-between px-1">
            <span className="text-[11px] font-black tracking-[0.04em] text-saku-muted uppercase">Catat cepat</span>
            <button
              aria-label="Atur tombol cepat"
              className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-black text-saku-muted hover:text-saku-ink focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-saku-accent/30"
              onClick={() => setQuickSettingsOpen(true)}
              type="button"
            >
              <Settings2 aria-hidden="true" className="size-3.5" />
              Atur
            </button>
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {quickCategories.map((category) => (
              <StickerChip
                active={selectedQuickCategory?.id === category.id}
                aria-label={`Catat ${category.name}`}
                className="min-h-8 gap-1 px-2.5 text-[11px]"
                key={category.id}
                leading={<CategoryBadge icon={category.icon} name={category.name} size={20} />}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  if (selectedQuickCategory?.id === category.id) {
                    composer.clearQuickCategory();
                  } else {
                    composer.selectQuickCategory(category);
                  }
                  inputRef.current?.focus();
                }}
                tone="highlight"
              >
                {category.name}
              </StickerChip>
            ))}
          </div>
          {selectedQuickCategory ? (
            <div
              aria-label="Nominal cepat"
              className="mt-1.5 flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] motion-safe:animate-saku-rise [&::-webkit-scrollbar]:hidden"
              role="group"
            >
              {QUICK_AMOUNTS.map((amount) => (
                <StickerChip
                  aria-label={`Nominal ${amount}`}
                  className="min-h-8 px-2.5 text-[11px]"
                  key={amount}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    composer.changeText(amount);
                    inputRef.current?.focus();
                  }}
                >
                  {amount}
                </StickerChip>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {guess ? (
        <div
          aria-label="Tebakan Saku"
          className="-mx-1 flex gap-2 overflow-x-auto px-1 pt-1 pb-1.5 pr-14 [scrollbar-width:none] motion-safe:animate-saku-rise lg:pr-1 [&::-webkit-scrollbar]:hidden"
          role="group"
        >
          {guess.isMultiple ? (
            <StickerChip
              aria-label={`Rincian ${guess.drafts.length} transaksi`}
              onClick={() => setSheetOpen(true)}
              tone="highlight"
              trailing={<ChevronDown aria-hidden="true" className="size-3.5" strokeWidth={2.6} />}
            >
              {`${guess.drafts.length} transaksi · ${formatAmount(guess.totalAmount)}`}
            </StickerChip>
          ) : (
            <span
              className={cn(
                "saku-line-thin inline-flex min-h-11 shrink-0 items-center rounded-full bg-saku-paper px-3 font-saku-head text-[15px] font-semibold shadow-saku-xs",
                guess.type === "INCOME" ? "text-saku-income" : "text-saku-ink"
              )}
            >
              {formatSignedAmount(guess.totalAmount, guess.type)}
            </span>
          )}

          {guess.category ? (
            <StickerChip
              aria-label={`Kategori ${guess.category.name}${guess.needsCheck ? ", perlu dicek" : ""}`}
              leading={<CategoryBadge icon={guess.category.icon} name={guess.category.name} size={26} />}
              onClick={() => setSheetOpen(true)}
              tone="highlight"
              trailing={<ChevronDown aria-hidden="true" className="size-3.5" strokeWidth={2.6} />}
            >
              {guess.category.name}
              {guess.needsCheck ? (
                <span
                  aria-hidden="true"
                  className="saku-line-hair flex size-4 items-center justify-center rounded-full bg-saku-watch text-[10px]"
                >
                  ?
                </span>
              ) : null}
            </StickerChip>
          ) : null}

          <StickerChip
            aria-label={`Tanggal ${describeDateKey(guess.dateKey, composer.todayKey)}, ketuk untuk mengganti`}
            leading={<CalendarDays aria-hidden="true" className="size-4" />}
            onClick={() => setDateSheetOpen(true)}
            trailing={<ChevronDown aria-hidden="true" className="size-3.5" strokeWidth={2.6} />}
          >
            {describeDateKey(guess.dateKey, composer.todayKey)}
          </StickerChip>

          <StickerChip
            aria-label={`Jenis ${guess.type === "INCOME" ? "masuk" : "keluar"}, ketuk untuk mengganti`}
            leading={<ArrowLeftRight aria-hidden="true" className="size-4" />}
            onClick={composer.toggleType}
          >
            {guess.type === "INCOME" ? "Masuk" : "Keluar"}
          </StickerChip>
        </div>
      ) : null}

      <form
        aria-label="Catat transaksi"
        className="saku-line flex h-14 items-center gap-2.5 rounded-full bg-saku-paper pr-[7px] pl-1.5 font-saku-body shadow-saku-sm"
        onSubmit={handleSubmit}
      >
        {/* Tapping Saku opens the AI chat, "Tanya Saku". */}
        <Link
          aria-label="Tanya Saku"
          className="saku-line-thin saku-press flex size-[42px] shrink-0 items-center justify-center overflow-hidden rounded-full bg-saku-coin-soft focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-saku-accent/30"
          title="Tanya Saku"
          to="/asisten"
        >
          <SakuMascot animated className="mt-1.5" mood={composer.hint ? "worried" : "happy"} size={38} />
        </Link>
        <label className="sr-only" htmlFor={inputId}>
          Catat transaksi, misalnya kopi 18rb
        </label>
        <input
          ref={inputRef}
          aria-describedby={composer.hint ? hintId : undefined}
          autoComplete="off"
          className="min-w-0 flex-1 bg-transparent text-[15px] font-extrabold text-saku-ink outline-none placeholder:font-bold placeholder:text-saku-muted"
          enterKeyHint="send"
          id={inputId}
          maxLength={500}
          onChange={(event) => composer.changeText(event.target.value)}
          placeholder={selectedQuickCategory ? `Nominal ${selectedQuickCategory.name.toLowerCase()}…` : "Catat… misal kopi 18rb"}
          value={composer.text}
        />
        {composer.text.trim() ? (
          <button
            className="saku-line-thin saku-press min-h-11 shrink-0 rounded-full bg-saku-coin px-3.5 font-saku-head text-[15px] font-semibold text-saku-ink shadow-saku-xs focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-saku-accent/30"
            type="submit"
          >
            Simpan
          </button>
        ) : (
          <button
            aria-label="Scan struk atau QRIS"
            className="saku-line-thin saku-press flex size-[42px] shrink-0 items-center justify-center rounded-full bg-saku-bg text-saku-ink shadow-saku-xs focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-saku-accent/30 disabled:opacity-60"
            disabled={isScanning}
            onClick={() => scanInputRef.current?.click()}
            title="Scan struk atau QRIS"
            type="button"
          >
            {isScanning ? (
              <Loader2 aria-hidden="true" className="size-[19px] animate-spin" strokeWidth={2.5} />
            ) : (
              <ScanLine aria-hidden="true" className="size-[19px]" strokeWidth={2.5} />
            )}
          </button>
        )}
        <input
          ref={scanInputRef}
          accept="image/*"
          aria-label="Unggah foto struk atau QRIS"
          className="hidden"
          onChange={(event) => void handleReceiptSelected(event)}
          type="file"
        />
      </form>

      {guess ? (
        <>
          <ComposerDetailSheet
            categories={composer.categories}
            guess={guess}
            onChange={composer.updateOverrides}
            onClose={() => setSheetOpen(false)}
            onSave={saveFromSheet}
            open={sheetOpen}
            todayKey={composer.todayKey}
          />
          <BottomSheet
            onClose={() => setDateSheetOpen(false)}
            open={dateSheetOpen}
            subtitle="Ketuk tanggal untuk langsung mengganti"
            title="Pilih tanggal"
          >
            <DateChoiceChips
              onChange={(dateKey) => {
                composer.updateOverrides({ dateKey });
                setDateSheetOpen(false);
              }}
              todayKey={composer.todayKey}
              value={guess.dateKey}
            />
          </BottomSheet>
        </>
      ) : null}

      <QuickCategorySettingsSheet
        categories={composer.categories}
        onClose={() => setQuickSettingsOpen(false)}
        onSave={saveQuickSettings}
        open={quickSettingsOpen}
        selectedIds={quickCategories.map((category) => category.id)}
      />
    </div>
  );
}
