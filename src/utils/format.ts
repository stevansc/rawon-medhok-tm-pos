import { MenuItem, OrderType } from "../types/pos";

export function formatRupiah(amount: number | null | undefined): string {
  const num = Number(amount || 0);
  const abs = Math.abs(Math.round(num)).toLocaleString("id-ID");
  return num < 0 ? `-Rp ${abs}` : `Rp ${abs}`;
}

export function formatNumber(amount: number | null | undefined): string {
  return Math.round(Number(amount || 0)).toLocaleString("id-ID");
}

// Parse naive UTC timestamps (legacy orders.created_at) or ISO timestamptz safely
export function parseUtcDate(dateStr: string | null | undefined): Date {
  if (!dateStr) return new Date();
  const hasTz = /[zZ]$|[+-]\d{2}:?\d{2}$/.test(dateStr);
  return new Date(hasTz ? dateStr : `${dateStr.replace(" ", "T")}Z`);
}

export function formatTimeWIB(dateStr: string | null | undefined): string {
  if (!dateStr) return "-";
  return parseUtcDate(dateStr).toLocaleTimeString("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function formatDateWIB(dateStr: string | null | undefined): string {
  if (!dateStr) return "-";
  return parseUtcDate(dateStr).toLocaleDateString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatDateTimeWIB(dateStr: string | null | undefined): string {
  if (!dateStr) return "-";
  return `${formatDateWIB(dateStr)} ${formatTimeWIB(dateStr)}`;
}

export function getTodayWIBIsoDate(offsetDays = 0): string {
  const now = new Date();
  const wibMs = now.getTime() + 7 * 60 * 60 * 1000 + offsetDays * 24 * 60 * 60 * 1000;
  return new Date(wibMs).toISOString().slice(0, 10);
}

export function getTodayWIBStartUtcIso(): string {
  const todayWib = getTodayWIBIsoDate(0);
  // Start of today WIB (00:00+07:00) converted to naive UTC string for orders.created_at filter
  const startUtc = new Date(`${todayWib}T00:00:00+07:00`);
  return startUtc.toISOString().replace("Z", "");
}

export function getTimeElapsedID(dateStr: string | null | undefined): string {
  if (!dateStr) return "-";
  const diffMin = Math.max(0, Math.floor((Date.now() - parseUtcDate(dateStr).getTime()) / 60000));
  if (diffMin < 1) return "Baru saja";
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const hours = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  if (hours < 24) return mins > 0 ? `${hours} jam ${mins} mnt` : `${hours} jam lalu`;
  const days = Math.floor(hours / 24);
  return `${days} hari lalu`;
}

export function getChannelPrice(item: MenuItem, orderType: OrderType | string): number {
  const t = orderType.toLowerCase();
  if (t === "gofood") return Number(item.price_gofood ?? item.price_normal ?? 0);
  if (t === "grabfood") return Number(item.price_grabfood ?? item.price_normal ?? 0);
  if (t === "shopeefood") return Number(item.price_shopee ?? item.price_normal ?? 0);
  return Number(item.price_normal ?? 0);
}

export function getChannelLabel(orderType: string | null | undefined): string {
  const t = (orderType || "").toLowerCase();
  if (t === "dine-in") return "Dine-in";
  if (t === "takeaway" || t === "take-away") return "Takeaway";
  if (t === "gofood") return "GoFood";
  if (t === "grabfood") return "GrabFood";
  if (t === "shopeefood") return "ShopeeFood";
  return orderType || "Lainnya";
}

export function getChannelBadgeClass(orderType: string | null | undefined): string {
  const t = (orderType || "").toLowerCase();
  if (t === "gofood") return "bg-emerald-100 text-emerald-800 border-emerald-200";
  if (t === "grabfood") return "bg-green-100 text-green-800 border-green-200";
  if (t === "shopeefood") return "bg-orange-100 text-orange-800 border-orange-200";
  if (t === "takeaway" || t === "take-away") return "bg-sky-100 text-sky-800 border-sky-200";
  return "bg-stone-100 text-stone-700 border-stone-200";
}

export function getPaymentLabel(method: string | null | undefined): string {
  const m = (method || "").toLowerCase();
  if (m === "cash" || m === "tunai") return "Tunai";
  if (m === "qris") return "QRIS";
  if (m === "debit" || m === "transfer bank" || m === "transfer") return "Transfer Bank";
  if (m === "gofood") return "GoFood";
  if (m === "grabfood") return "GrabFood";
  if (m === "shopeefood") return "ShopeeFood";
  return method || "Belum Bayar";
}

export function getStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case "cooking":
      return "Dimasak";
    case "on_table":
      return "Di Meja";
    case "completed":
      return "Lunas";
    case "discounted":
      return "Lunas (Diskon)";
    case "merged":
      return "Digabung";
    case "cancelled":
      return "Dibatalkan";
    default:
      return status || "-";
  }
}

export function getRoleLabel(role: string | null | undefined): string {
  if (role === "admin") return "Admin / Owner";
  if (role === "cashier") return "Kasir";
  if (role === "employee") return "Karyawan / Dapur";
  return role || "-";
}

export function formatBranchName(name: string | null | undefined): string {
  if (!name) return "Semua Cabang";
  return name.replace(/_/g, " ");
}

export function buildSpecialNotes(selectedAddons: string[], notes: string): string {
  const parts: string[] = [];
  if (selectedAddons.length > 0) parts.push(selectedAddons.join(", "));
  if (notes.trim()) parts.push(notes.trim());
  return parts.join(" | ");
}

export function getOrderFinalTotal(order: {
  total_amount: number;
  discount_amount?: number;
  refund_amount?: number;
}): number {
  return Math.max(
    0,
    Number(order.total_amount || 0) - Number(order.discount_amount || 0)
  );
}

export function getEventLabel(eventType: string): string {
  switch (eventType) {
    case "created":
      return "Pesanan Baru";
    case "items_added":
      return "Tambah Item";
    case "item_voided":
      return "Batal Item";
    case "item_refunded":
      return "Refund Item";
    case "discount_applied":
      return "Diskon";
    case "bill_merged":
      return "Gabung Bill";
    case "bill_printed":
      return "Cetak Tagihan";
    case "table_moved":
      return "Pindah Meja";
    case "order_cancelled":
      return "Batal Bill";
    case "paid":
      return "Pembayaran";
    default:
      return eventType;
  }
}
