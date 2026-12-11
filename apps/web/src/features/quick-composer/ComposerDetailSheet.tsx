import { useState } from "react";
import { BottomSheet, CategoryBadge, SegmentedControl, StickerButton } from "../../components/saku";
import { CategoryPickerGrid } from "../categories/CategoryPickerGrid";
import type { Category } from "../categories/category.types";
import { NewCategorySheet } from "../categories/NewCategorySheet";
import {
  DateChoiceChips,
  PickerLabel
} from "../transactions/TransactionFieldPickers";
import type { TransactionType } from "../transactions/transaction.types";
import {
  formatSignedAmount,
  type ComposerGuess,
  type ComposerOverrides
} from "./composer-logic";

type ComposerDetailSheetProps = {
  open: boolean;
  onClose: () => void;
  onSave: () => void;
  guess: ComposerGuess;
  categories: Category[];
  todayKey: string;
  onChange: (patch: ComposerOverrides) => void;
};

const TYPE_OPTIONS: Array<{ value: TransactionType; label: string }> = [
  { value: "EXPENSE", label: "Keluar" },
  { value: "INCOME", label: "Masuk" }
];

export function ComposerDetailSheet({
  open,
  onClose,
  onSave,
  guess,
  categories,
  todayKey,
  onChange
}: ComposerDetailSheetProps) {
  const [creatingCategory, setCreatingCategory] = useState(false);

  return (
    <>
      <BottomSheet
        footer={
          <div className="flex gap-2.5">
            <StickerButton onClick={onClose} variant="plain">
              Selesai
            </StickerButton>
            <StickerButton className="flex-1" onClick={onSave}>
              Simpan · {formatSignedAmount(guess.totalAmount, guess.type)}
            </StickerButton>
          </div>
        }
        onClose={onClose}
        open={open}
        subtitle={guess.isMultiple ? `${guess.drafts.length} transaksi sekaligus` : guess.drafts[0].note}
        title="Detail catatan"
      >
        <SegmentedControl
          ariaLabel="Jenis transaksi"
          onChange={(type) => onChange({ type, categoryId: undefined })}
          options={TYPE_OPTIONS}
          value={guess.type}
        />

        {guess.isMultiple ? (
          <div className="mt-3 space-y-2">
            <ul aria-label="Rincian transaksi" className="saku-line-thin divide-y divide-dashed divide-saku-dash rounded-2xl bg-saku-paper px-3">
              {guess.drafts.map((draft) => {
                const draftCategory = categories.find((item) => item.id === draft.categoryId);

                return (
                  <li className="flex items-center gap-2.5 py-2" key={draft.id}>
                    <CategoryBadge icon={draftCategory?.icon} name={draft.categoryName} size={28} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-extrabold">{draft.note}</span>
                      <span className="block truncate text-[11px] font-bold text-saku-muted">{draft.categoryName}</span>
                    </span>
                    <span className="shrink-0 font-saku-head text-sm font-semibold">
                      {formatSignedAmount(draft.amount, draft.type)}
                    </span>
                  </li>
                );
              })}
            </ul>
            <p className="rounded-2xl bg-saku-bg px-3 py-2 text-xs font-bold text-saku-muted">
              Kategori setiap transaksi ditebak otomatis. Untuk mengubah satu kategori saja, catat terpisah atau ubah setelah disimpan.
            </p>
          </div>
        ) : (
          <>
            <PickerLabel>Kategori</PickerLabel>
            <CategoryPickerGrid
              categories={categories}
              onAdd={() => setCreatingCategory(true)}
              onSelect={(category) => onChange({ categoryId: category.id })}
              selectedId={guess.category?.id ?? null}
              type={guess.type}
            />
          </>
        )}

        <PickerLabel>Tanggal</PickerLabel>
        <DateChoiceChips
          onChange={(dateKey) => onChange({ dateKey })}
          todayKey={todayKey}
          value={guess.dateKey}
        />
      </BottomSheet>

      <NewCategorySheet
        initialType={guess.type}
        onClose={() => setCreatingCategory(false)}
        onCreated={(category) => onChange({ type: category.type, categoryId: category.id })}
        open={open && creatingCategory}
      />
    </>
  );
}
