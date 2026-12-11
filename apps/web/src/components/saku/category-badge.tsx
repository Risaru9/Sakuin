import {
  Apple,
  BadgeDollarSign,
  Banknote,
  Bike,
  BookOpen,
  Briefcase,
  Building2,
  BusFront,
  Car,
  CircleDollarSign,
  CircleMinus,
  CirclePlus,
  Coins,
  Coffee,
  CreditCard,
  Dumbbell,
  Fuel,
  Gamepad2,
  GraduationCap,
  Gift,
  HeartHandshake,
  HeartPulse,
  House,
  Lightbulb,
  Music,
  PawPrint,
  Pill,
  Pizza,
  PiggyBank,
  Plane,
  Receipt,
  ShoppingCart,
  Shirt,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Store,
  Tag,
  Ticket,
  TrendingUp,
  Tv,
  Utensils,
  Wallet,
  Wifi,
  Wrench,
  type LucideIcon
} from "lucide-react";
import { cn } from "../../lib/cn";

export type CategoryVisual = {
  Icon: LucideIcon;
  /** Soft sticker background. */
  background: string;
  /** Icon color; readable on the background. */
  foreground: string;
};

// Always use a recognizable shaped icon as fallback, never vague dots ("...").
const FALLBACK_VISUAL: CategoryVisual = {
  Icon: Tag,
  background: "#ebe8f2",
  foreground: "#4b4666"
};

const VISUAL_KEYS_BY_CATEGORY_NAME: Array<[RegExp, string]> = [
  [/\b(makan|makanan|kuliner|restoran|resto|warung|jajan|snack|cemilan|camilan|sarapan|makan siang|makan malam|lunch|dinner|roti|bakso|mie|nasi|ayam|soto|sate)\b/i, "utensils"],
  [/\b(minum|minuman|kopi|ngopi|coffee|teh|cafe|kafe|boba|jus)\b/i, "coffee"],
  [/\b(pizza)\b/i, "pizza"],
  [/\b(buah|sayur|groceries|sembako)\b/i, "apple"],
  [/\b(transportasi|transport|kendaraan|mobil|motor|ojek|ojol|gojek|grab|taksi|taxi|parkir|tol)\b/i, "car"],
  [/\b(sepeda|bike)\b/i, "bike"],
  [/\b(bus|angkot|transit|kereta)\b/i, "bus-front"],
  [/\b(bensin|pertalite|pertamax|bbm|fuel)\b/i, "fuel"],
  [/\b(skincare|kosmetik|makeup|kecantikan|salon|barber|perawatan|sabun|shampoo|parfum)\b/i, "sparkles"],
  [/\b(pakaian|baju|celana|fashion|sepatu|sandal|laundry|cuci)\b/i, "shirt"],
  [/\b(belanja|shopping|market|supermarket|minimarket|toko|mall|pasar|shopee|tokopedia|lazada|kebutuhan)\b/i, "shopping-bag"],
  [/\b(listrik|token|pln|lampu)\b/i, "lightbulb"],
  [/\b(internet|wifi|pulsa|kuota|data|indihome)\b/i, "wifi"],
  [/\b(langganan|subscription|netflix|spotify|youtube|streaming|tv)\b/i, "tv"],
  [/\b(tagihan|bill|bayar|cicilan|kredit|bpjs|pdam|pajak|asuransi|utang|hutang)\b/i, "receipt"],
  [/\b(rumah|kos|kosan|kost|kontrakan|sewa|properti)\b/i, "house"],
  [/\b(kesehatan|sehat|dokter|rumah sakit|obat|vitamin|klinik|apotek)\b/i, "heart-pulse"],
  [/\b(olahraga|gym|fitness|futsal|badminton|lari|renang)\b/i, "dumbbell"],
  [/\b(servis|service|bengkel|perbaikan|maintenance|tukang)\b/i, "wrench"],
  [/\b(pendidikan|sekolah|kuliah|kursus|buku|belajar|ukt|spp)\b/i, "book-open"],
  [/\b(elektronik|hp|gadget|laptop|komputer|aksesoris)\b/i, "smartphone"],
  [/\b(hiburan|game|gaming|permainan)\b/i, "gamepad-2"],
  [/\b(musik|konser|lagu)\b/i, "music"],
  [/\b(film|bioskop|nonton|tiket)\b/i, "ticket"],
  [/\b(hewan|peliharaan|kucing|anjing|pet)\b/i, "paw-print"],
  [/\b(liburan|travel|perjalanan|wisata|pesawat|hotel)\b/i, "plane"],
  [/\b(keluarga|ortu|orang tua|anak|bayi|pacar|pasangan|sosial|arisan|sedekah|zakat|infak|amal|donasi|sumbangan)\b/i, "heart-handshake"],
  [/\b(hadiah|kado|bonus|thr|tunjangan)\b/i, "gift"],
  [/\b(investasi|saham|reksadana|crypto|emas|dividen|bunga)\b/i, "trending-up"],
  [/\b(tabungan|nabung|saving)\b/i, "piggy-bank"],
  [/\b(transfer|kirim|tarik tunai|top up|topup|ewallet|dompet)\b/i, "credit-card"],
  [/\b(gaji|salary|pendapatan|pemasukan|upah)\b/i, "wallet"],
  [/\b(kerja|pekerjaan|freelance|bisnis|usaha|proyek|project|jualan)\b/i, "briefcase"],
  [/\b(refund|cashback|kiriman|uang saku)\b/i, "plus-circle"]
];

// Keyed by the `icon` value stored on categories (see apps/api default-categories.ts).
// Keys other than the defaults are the ones offered when creating a category.
const CATEGORY_VISUALS: Record<string, CategoryVisual> = {
  apple: { Icon: Apple, background: "#e2f5d8", foreground: "#3f7d20" },
  "badge-dollar-sign": { Icon: BadgeDollarSign, background: "#d4f5e0", foreground: "#15803d" },
  utensils: { Icon: Utensils, background: "#ffe3bd", foreground: "#b45309" },
  pizza: { Icon: Pizza, background: "#ffe3bd", foreground: "#b45309" },
  car: { Icon: Car, background: "#d6e4ff", foreground: "#2b63e0" },
  bike: { Icon: Bike, background: "#d6f3f7", foreground: "#0e7490" },
  "bus-front": { Icon: BusFront, background: "#d6e4ff", foreground: "#2b63e0" },
  fuel: { Icon: Fuel, background: "#e4e1ee", foreground: "#3f3a5a" },
  "shopping-bag": { Icon: ShoppingBag, background: "#ffd6e6", foreground: "#be185d" },
  "shopping-cart": { Icon: ShoppingCart, background: "#ffd6e6", foreground: "#be185d" },
  receipt: { Icon: Receipt, background: "#ccf1ea", foreground: "#0f766e" },
  lightbulb: { Icon: Lightbulb, background: "#fff0b3", foreground: "#8a6100" },
  wifi: { Icon: Wifi, background: "#dde8ff", foreground: "#1f4fb8" },
  "heart-pulse": { Icon: HeartPulse, background: "#d4f5e0", foreground: "#15803d" },
  pill: { Icon: Pill, background: "#d4f5e0", foreground: "#15803d" },
  "book-open": { Icon: BookOpen, background: "#e7ddff", foreground: "#6d28d9" },
  "graduation-cap": { Icon: GraduationCap, background: "#e7ddff", foreground: "#6d28d9" },
  "minus-circle": { Icon: CircleMinus, background: "#ebe8f2", foreground: "#4b4666" },
  wallet: { Icon: Wallet, background: "#d4f5e0", foreground: "#15803d" },
  gift: { Icon: Gift, background: "#fff0b3", foreground: "#8a6100" },
  "plus-circle": { Icon: CirclePlus, background: "#d4f5e0", foreground: "#15803d" },
  coffee: { Icon: Coffee, background: "#f3e1cf", foreground: "#8a4b16" },
  shirt: { Icon: Shirt, background: "#dff3ff", foreground: "#0b6b99" },
  house: { Icon: House, background: "#ffe1dc", foreground: "#b42318" },
  smartphone: { Icon: Smartphone, background: "#dde8ff", foreground: "#1f4fb8" },
  plane: { Icon: Plane, background: "#d6f3f7", foreground: "#0e7490" },
  "gamepad-2": { Icon: Gamepad2, background: "#e7ddff", foreground: "#5b21b6" },
  gamepad: { Icon: Gamepad2, background: "#e7ddff", foreground: "#5b21b6" },
  music: { Icon: Music, background: "#e7ddff", foreground: "#5b21b6" },
  ticket: { Icon: Ticket, background: "#ffd6e6", foreground: "#be185d" },
  "paw-print": { Icon: PawPrint, background: "#fde7c8", foreground: "#9a4d00" },
  banknote: { Icon: Banknote, background: "#d4f5e0", foreground: "#15803d" },
  briefcase: { Icon: Briefcase, background: "#e4e1ee", foreground: "#3f3a5a" },
  "trending-up": { Icon: TrendingUp, background: "#ccf1ea", foreground: "#0f766e" },
  "piggy-bank": { Icon: PiggyBank, background: "#ffd6e6", foreground: "#be185d" },
  "circle-dollar-sign": { Icon: CircleDollarSign, background: "#d4f5e0", foreground: "#15803d" },
  coins: { Icon: Coins, background: "#fff0b3", foreground: "#8a6100" },
  "credit-card": { Icon: CreditCard, background: "#dde8ff", foreground: "#1f4fb8" },
  "building-2": { Icon: Building2, background: "#e4e1ee", foreground: "#3f3a5a" },
  store: { Icon: Store, background: "#ffd6e6", foreground: "#be185d" },
  sparkles: { Icon: Sparkles, background: "#ffd6e6", foreground: "#be185d" },
  dumbbell: { Icon: Dumbbell, background: "#d6f3f7", foreground: "#0e7490" },
  wrench: { Icon: Wrench, background: "#e4e1ee", foreground: "#3f3a5a" },
  "heart-handshake": { Icon: HeartHandshake, background: "#ffe1dc", foreground: "#b42318" },
  tv: { Icon: Tv, background: "#e7ddff", foreground: "#5b21b6" },
  tag: FALLBACK_VISUAL
};

/** Icon keys offered in "Kategori baru", per transaction type. */
export const CATEGORY_ICON_CHOICES = {
  EXPENSE: [
    "utensils",
    "coffee",
    "pizza",
    "apple",
    "car",
    "bike",
    "bus-front",
    "fuel",
    "shopping-bag",
    "shopping-cart",
    "shirt",
    "sparkles",
    "receipt",
    "house",
    "lightbulb",
    "wifi",
    "tv",
    "heart-pulse",
    "pill",
    "dumbbell",
    "wrench",
    "book-open",
    "graduation-cap",
    "smartphone",
    "gamepad-2",
    "music",
    "ticket",
    "paw-print",
    "plane",
    "heart-handshake",
    "gift",
    "piggy-bank",
    "tag"
  ],
  INCOME: [
    "wallet",
    "banknote",
    "circle-dollar-sign",
    "coins",
    "credit-card",
    "badge-dollar-sign",
    "briefcase",
    "building-2",
    "store",
    "trending-up",
    "gift",
    "piggy-bank",
    "plus-circle",
    "tag"
  ]
} as const;

function normalizeCategoryName(name: string) {
  return name
    .trim()
    .toLocaleLowerCase("id-ID")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function getNameVisualKey(name?: string | null) {
  if (!name) {
    return null;
  }

  const normalizedName = normalizeCategoryName(name);
  return VISUAL_KEYS_BY_CATEGORY_NAME.find(([pattern]) => pattern.test(normalizedName))?.[1] ?? null;
}

function resolveVisualKey(icon?: string | null, name?: string | null) {
  // Treat legacy "ellipsis" icons as unspecified so existing categories get a real shaped icon.
  if (icon && icon !== "ellipsis" && CATEGORY_VISUALS[icon]) {
    return icon;
  }

  return getNameVisualKey(name);
}

export function getCategoryVisual(icon?: string | null, name?: string | null): CategoryVisual {
  const key = resolveVisualKey(icon, name);
  return key ? CATEGORY_VISUALS[key] : FALLBACK_VISUAL;
}

type CategoryBadgeProps = {
  icon?: string | null;
  name?: string | null;
  size?: number;
  className?: string;
};

export function CategoryBadge({ icon, name, size = 38, className }: CategoryBadgeProps) {
  const key = resolveVisualKey(icon, name);
  const visual = key ? CATEGORY_VISUALS[key] : FALLBACK_VISUAL;

  return (
    <span
      aria-hidden="true"
      className={cn("saku-line-thin inline-flex shrink-0 items-center justify-center rounded-full", className)}
      data-icon={key ?? "fallback"}
      style={{ width: size, height: size, background: visual.background }}
    >
      <visual.Icon
        color={visual.foreground}
        size={Math.round(size * 0.48)}
        strokeWidth={2.3}
      />
    </span>
  );
}
