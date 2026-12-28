import React, { useState, useEffect, useMemo } from "react";
import {
  Search,
  ShoppingBag,
  Plus,
  Minus,
  Trash2,
  X,
  CheckCircle2,
  Info,
  Grid3X3,
  AlertCircle,
} from "lucide-react";
import { CartEntry, MenuItem, Order, OrderType, ServiceMode, FALLBACK_IMAGE_URL } from "../types/pos";
import {
  buildSpecialNotes,
  formatRupiah,
  getChannelLabel,
  getChannelPrice,
  sortCartEntriesByMenu,
} from "../utils/format";
import {
  getCartStockIssues,
  getMaxAdditionalQty,
  getMaxTotalQtyForItem,
  groupMenuWithVariants,
} from "../utils/stock";
import ItemCustomizeModal from "./ItemCustomizeModal";
import { useToast } from "./ToastProvider";
import { useModalBackButton } from "../hooks/useModalBackButton";

const CHANNELS: OrderType[] = ["dine-in", "takeaway", "GoFood", "GrabFood", "ShopeeFood"];

interface OrderEntryPanelProps {
  menuItems: MenuItem[];
  openOrders?: Order[];
  mode: "cashier" | "employee";
  initialTable?: number | null;
  targetOrder?: Order | null;
  onCancelTarget?: () => void;
  isSubmitting: boolean;
  onSubmit: (payload: {
    orderType: OrderType;
    serviceMode: ServiceMode;
    tableNumber: number;
    customerName: string;
    notes: string;
    targetOrderId: number | null;
    payImmediately: boolean;
    items: Array<{ menu_item_id: number; quantity: number; special_notes: string }>;
  }) => Promise<boolean>;
}

export default function OrderEntryPanel({
  menuItems,
  openOrders = [],
  mode,
  initialTable,
  targetOrder,
  onCancelTarget,
  isSubmitting,
  onSubmit,
}: OrderEntryPanelProps) {
  const { showToast } = useToast();
  const [orderType, setOrderType] = useState<OrderType>(
    (targetOrder?.order_type as OrderType) || "dine-in"
  );
  const [serviceMode, setServiceMode] = useState<ServiceMode>(
    mode === "cashier" ? "counter" : "table"
  );
  const [tableNumber, setTableNumber] = useState(
    targetOrder?.table_number
      ? String(targetOrder.table_number)
      : initialTable
      ? String(initialTable)
      : ""
  );
  const [customerName, setCustomerName] = useState(targetOrder?.customer_name || "");
  const [orderNotes, setOrderNotes] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [popupItem, setPopupItem] = useState<MenuItem | null>(null);
  const [showTablePicker, setShowTablePicker] = useState(false);
  const [pendingSubmitPay, setPendingSubmitPay] = useState<boolean | null>(null);
  const [customTableInput, setCustomTableInput] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);

  useModalBackButton(cartOpen, () => setCartOpen(false));
  useModalBackButton(Boolean(popupItem), () => setPopupItem(null));
  useModalBackButton(showTablePicker, () => {
    setShowTablePicker(false);
    setPendingSubmitPay(null);
  });

  useEffect(() => {
    if (targetOrder?.table_number) {
      setTableNumber(String(targetOrder.table_number));
    } else if (initialTable && initialTable > 0) {
      setTableNumber(String(initialTable));
    } else {
      setTableNumber("");
    }
  }, [targetOrder?.id, targetOrder?.table_number, initialTable]);

  // Clear stale submit error whenever cart changes
  useEffect(() => {
    if (submitError) setSubmitError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart]);

  const effectiveOrderType: OrderType = targetOrder
    ? (targetOrder.order_type as OrderType)
    : orderType;

  const { primaryItems, variantsByParent, parentByVariantId } = useMemo(
    () => groupMenuWithVariants(menuItems.filter((m) => m.category !== "Deleted")),
    [menuItems]
  );

  const categories = useMemo(() => {
    const set = new Set<string>();
    primaryItems.forEach((m) => {
      if (m.category && m.category !== "Deleted" && m.category.toLowerCase() !== "master") {
        set.add(m.category);
      }
    });
    return ["all", ...Array.from(set)];
  }, [primaryItems]);

  const filteredMenu = useMemo(() => {
    const q = search.trim().toLowerCase();
    return primaryItems.filter((m) => {
      if (categoryFilter !== "all" && m.category !== categoryFilter) return false;
      if (q) {
        const matchBase =
          m.name.toLowerCase().includes(q) || (m.description || "").toLowerCase().includes(q);
        const matchVar = (variantsByParent.get(m.id) || []).some((v) =>
          v.name.toLowerCase().includes(q)
        );
        if (!matchBase && !matchVar) return false;
      }
      return true;
    });
  }, [primaryItems, variantsByParent, categoryFilter, search]);

  const matchingOpenBill = useMemo(() => {
    if (targetOrder) return targetOrder;
    if (effectiveOrderType !== "dine-in") return null;
    const tNum = parseInt(tableNumber, 10);
    if (!tNum || tNum <= 0) return null;
    return (
      openOrders.find(
        (o) =>
          o.order_type.toLowerCase() === "dine-in" &&
          o.table_number === tNum &&
          o.is_open_bill &&
          ["cooking", "on_table"].includes(o.status)
      ) || null
    );
  }, [targetOrder, effectiveOrderType, tableNumber, openOrders]);

  const cartStockIssues = useMemo(
    () => getCartStockIssues(menuItems, cart),
    [menuItems, cart]
  );

  const cartSubtotal = useMemo(
    () =>
      cart.reduce((sum, entry) => {
        return sum + getChannelPrice(entry.item, effectiveOrderType) * entry.quantity;
      }, 0),
    [cart, effectiveOrderType]
  );

  const cartCount = useMemo(() => cart.reduce((s, c) => s + c.quantity, 0), [cart]);

  const handleAddItem = (
    item: MenuItem,
    quantity: number,
    selectedAddons: string[],
    notes: string
  ) => {
    const maxAddable = getMaxAdditionalQty(item, menuItems, cart);
    const maxTotal = getMaxTotalQtyForItem(item, menuItems, cart);
    if (maxAddable <= 0) {
      showToast(
        maxTotal <= 0
          ? `Stok ${item.name} sedang habis`
          : `Maksimal ${maxTotal} porsi dapat dipesan`,
        "warning"
      );
      return;
    }
    if (quantity > maxAddable) {
      showToast(`Maksimal ${maxTotal} porsi dapat dipesan`, "warning");
      return;
    }
    setCart((prev) => {
      const key = JSON.stringify(selectedAddons.slice().sort()) + "|" + notes.trim();
      const idx = prev.findIndex(
        (c) =>
          c.item.id === item.id &&
          JSON.stringify(c.selectedAddons.slice().sort()) + "|" + c.notes.trim() === key
      );
      if (idx > -1) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + quantity };
        return next;
      }
      return [
        ...prev,
        {
          id: `${item.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          item,
          quantity,
          selectedAddons,
          notes: notes.trim(),
        },
      ];
    });
  };

  const updateQty = (entryId: string, delta: number) => {
    if (delta > 0) {
      const target = cart.find((c) => c.id === entryId);
      if (target) {
        const maxAddable = getMaxAdditionalQty(target.item, menuItems, cart);
        const maxTotal = getMaxTotalQtyForItem(target.item, menuItems, cart);
        if (maxAddable <= 0) {
          showToast(
            maxTotal <= 0
              ? `Stok ${target.item.name} sedang habis`
              : `Maksimal ${maxTotal} porsi dapat dipesan`,
            "warning"
          );
          return;
        }
      }
    }
    setCart((prev) =>
      prev
        .map((c) => (c.id === entryId ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0)
    );
  };

  const activeTableNumbers = useMemo(() => {
    const set = new Set<number>();
    openOrders.forEach((o) => {
      if (
        o.order_type.toLowerCase() === "dine-in" &&
        o.table_number > 0 &&
        ["cooking", "on_table"].includes(o.status)
      ) {
        set.add(o.table_number);
      }
    });
    return set;
  }, [openOrders]);

  const submitOrderWithTable = async (tNum: number, payImmediately: boolean) => {
    if (cart.length === 0) return;

    // Client-side pre-check so staff gets instant highlight without round-trip
    if (cartStockIssues.size > 0) {
      const firstIssue = Array.from(cartStockIssues.values())[0];
      setSubmitError(`Stok tidak mencukupi: ${firstIssue}. Kurangi item yang ditandai merah.`);
      setCartOpen(true);
      return;
    }

    const ok = await onSubmit({
      orderType: effectiveOrderType,
      serviceMode: payImmediately ? "counter" : serviceMode,
      tableNumber: tNum,
      customerName: customerName.trim(),
      notes: orderNotes.trim(),
      targetOrderId: targetOrder?.id ?? null,
      payImmediately,
      items: cart.map((c) => ({
        menu_item_id: c.item.id,
        quantity: c.quantity,
        special_notes: buildSpecialNotes(c.selectedAddons, c.notes),
      })),
    });

    // ONLY clear cart when server explicitly succeeds!
    if (ok) {
      setCart([]);
      setOrderNotes("");
      setSubmitError(null);
      if (!targetOrder) {
        setCustomerName("");
        setTableNumber("");
      }
      setCartOpen(false);
    } else {
      setSubmitError("Pesanan ditolak karena stok berubah atau kendala jaringan. Silakan cek item bertanda merah.");
      setCartOpen(true);
    }
  };

  const handleSubmit = async (payImmediately: boolean) => {
    if (cart.length === 0) return;
    if (!targetOrder && effectiveOrderType === "dine-in") {
      const parsed = parseInt(tableNumber, 10);
      if (!tableNumber.trim() || Number.isNaN(parsed) || parsed <= 0) {
        setPendingSubmitPay(payImmediately);
        setCustomTableInput("");
        setShowTablePicker(true);
        return;
      }
      await submitOrderWithTable(parsed, payImmediately);
      return;
    }
    const tNum = targetOrder?.table_number ?? 0;
    await submitOrderWithTable(tNum, payImmediately);
  };

  const handlePickTable = async (num: number) => {
    setTableNumber(String(num));
    const pending = pendingSubmitPay;
    setPendingSubmitPay(null);
    setShowTablePicker(false);
    if (pending !== null) {
      await submitOrderWithTable(num, pending);
    }
  };

  const popupVariants = popupItem ? variantsByParent.get(popupItem.id) || [] : [];

  return (
    <div className="flex flex-col h-full bg-stone-50">
      {/* Adding-to-bill Banner */}
      {targetOrder && (
        <div className="bg-emerald-700 text-white px-4 py-2.5 flex items-center justify-between gap-2 text-xs font-bold shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span className="truncate">
              Tambah ke Order #{targetOrder.daily_order_number || targetOrder.id}
              {targetOrder.table_number > 0 ? ` • Meja ${targetOrder.table_number}` : ""}
            </span>
          </div>
          {onCancelTarget && (
            <button onClick={onCancelTarget} className="underline shrink-0">
              Batal
            </button>
          )}
        </div>
      )}

      {/* Channel & Order Header Controls */}
      <div className="bg-white border-b border-stone-200 p-3 space-y-2.5 shrink-0">
        {!targetOrder && (
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {CHANNELS.map((ch) => (
              <button
                key={ch}
                type="button"
                onClick={() => setOrderType(ch)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap border transition ${
                  orderType === ch
                    ? "bg-stone-900 text-white border-stone-900"
                    : "bg-stone-50 text-stone-600 border-stone-200"
                }`}
              >
                {getChannelLabel(ch)}
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center gap-2">
          {!targetOrder && effectiveOrderType === "dine-in" && (
            <div className="shrink-0">
              <label className="text-[10px] font-bold text-stone-500 uppercase block">
                No. Meja <span className="text-red-500">*</span>
              </label>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={1}
                  placeholder="Pilih"
                  value={tableNumber}
                  onChange={(e) => setTableNumber(e.target.value)}
                  className={`w-20 rounded-lg border px-2 py-1.5 text-sm font-black text-center outline-none focus:border-orange-500 ${
                    !tableNumber.trim()
                      ? "border-amber-400 bg-amber-50/70 placeholder:text-amber-700"
                      : "border-stone-300 bg-white"
                  }`}
                />
                <button
                  type="button"
                  onClick={() => {
                    setPendingSubmitPay(null);
                    setCustomTableInput("");
                    setShowTablePicker(true);
                  }}
                  className="p-2 rounded-lg border border-stone-300 bg-stone-100 hover:bg-stone-200 text-stone-700 transition"
                  title="Pilih nomor meja (1-20)"
                >
                  <Grid3X3 className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
          {!targetOrder && (
            <div className="flex-1 min-w-0">
              <label className="text-[10px] font-bold text-stone-500 uppercase">
                Nama / No. Antrean (Opsional)
              </label>
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder={
                  ["GoFood", "GrabFood", "ShopeeFood"].includes(effectiveOrderType)
                    ? "Kode driver / pelanggan"
                    : "Nama pelanggan"
                }
                className="w-full rounded-lg border border-stone-300 px-2.5 py-1.5 text-sm outline-none focus:border-orange-500"
              />
            </div>
          )}
        </div>

        {/* Auto-merge open table bill indicator */}
        {!targetOrder && matchingOpenBill && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
            <Info className="w-4 h-4 shrink-0" />
            <span>
              Meja {tableNumber} punya tagihan aktif (#{matchingOpenBill.daily_order_number || matchingOpenBill.id}). Pesanan ini otomatis digabung ke 1 struk!
            </span>
          </div>
        )}

        {/* Cashier Service Mode Toggle */}
        {mode === "cashier" && !targetOrder && !matchingOpenBill && (
          <div className="grid grid-cols-2 gap-1.5 bg-stone-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setServiceMode("counter")}
              className={`py-1.5 rounded-lg text-xs font-bold transition ${
                serviceMode === "counter" ? "bg-white text-stone-900 shadow-xs" : "text-stone-500"
              }`}
            >
              Bayar Langsung (Kasir)
            </button>
            <button
              type="button"
              onClick={() => setServiceMode("table")}
              className={`py-1.5 rounded-lg text-xs font-bold transition ${
                serviceMode === "table" ? "bg-white text-stone-900 shadow-xs" : "text-stone-500"
              }`}
            >
              Buka Bill (Bayar Belakang)
            </button>
          </div>
        )}

        {/* Search & Categories */}
        <div className="relative">
          <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari menu rawon, soto, teh..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-stone-100 text-sm outline-none focus:bg-white focus:ring-2 focus:ring-orange-500/30 border border-transparent focus:border-orange-500"
          />
        </div>

        <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap border transition ${
                categoryFilter === cat
                  ? "bg-orange-600 text-white border-orange-600"
                  : "bg-white text-stone-600 border-stone-200"
              }`}
            >
              {cat === "all" ? "Semua" : cat}
            </button>
          ))}
        </div>
      </div>

      {/* Menu Grid (Instant client-side filtering) */}
      <div className="flex-1 overflow-y-auto p-3 pb-28">
        {filteredMenu.length === 0 ? (
          <div className="text-center py-12 text-stone-400 text-sm font-medium">
            Menu tidak ditemukan.
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
            {filteredMenu.map((item) => {
              const variants = variantsByParent.get(item.id) || [];
              const variantIds = new Set(variants.map((v) => v.id));
              const price = getChannelPrice(item, effectiveOrderType);
              const maxAddBase = getMaxAdditionalQty(item, menuItems, cart);
              const anyVariantAvailable = variants.some(
                (v) => getMaxAdditionalQty(v, menuItems, cart) > 0
              );
              const outOfStock = !item.is_available && !anyVariantAvailable;
              const exhaustedNow = maxAddBase <= 0 && !anyVariantAvailable;
              const inCartQty = cart
                .filter((c) => c.item.id === item.id || variantIds.has(c.item.id))
                .reduce((s, c) => s + c.quantity, 0);
              const liveRem = maxAddBase < 999 ? maxAddBase : null;

              return (
                <div
                  key={item.id}
                  onClick={() => !outOfStock && !exhaustedNow && setPopupItem(item)}
                  className={`relative bg-white rounded-2xl border text-left overflow-hidden flex flex-col transition ${
                    outOfStock || exhaustedNow
                      ? "opacity-60 border-stone-200"
                      : inCartQty > 0
                      ? "border-orange-500 ring-2 ring-orange-500/20 shadow-sm cursor-pointer active:scale-[0.98]"
                      : "border-stone-200 hover:border-stone-300 shadow-xs cursor-pointer active:scale-[0.98]"
                  }`}
                >
                  <div className="relative h-24 bg-stone-200 w-full">
                    <img
                      src={item.image_url || FALLBACK_IMAGE_URL}
                      alt={item.name}
                      loading="lazy"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).src = FALLBACK_IMAGE_URL;
                      }}
                      className="w-full h-full object-cover"
                    />
                    {(outOfStock || (exhaustedNow && inCartQty === 0)) && (
                      <div className="absolute inset-0 bg-black/55 flex items-center justify-center">
                        <span className="px-2 py-0.5 bg-red-600 text-white text-[10px] font-black rounded-md uppercase">
                          Habis
                        </span>
                      </div>
                    )}
                    {inCartQty > 0 && (
                      <span className="absolute top-2 right-2 min-w-6 h-6 px-1.5 bg-orange-600 text-white text-xs font-black rounded-full flex items-center justify-center shadow-md">
                        {inCartQty}
                      </span>
                    )}
                    {variants.length > 0 && !outOfStock && (
                      <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 bg-stone-900/85 text-amber-300 text-[9px] font-extrabold rounded">
                        + Jumbo
                      </span>
                    )}
                    {liveRem !== null && liveRem > 0 && liveRem <= 5 && (
                      <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 bg-amber-500 text-white text-[10px] font-bold rounded-md">
                        Sisa {liveRem}
                      </span>
                    )}
                  </div>
                  <div className="p-2.5 flex-1 flex flex-col justify-between gap-1.5">
                    <div className="text-xs font-bold text-stone-900 leading-snug line-clamp-2">
                      {item.name}
                    </div>
                    <div className="flex items-center justify-between gap-1">
                      <div className="text-xs font-black text-orange-600">
                        {formatRupiah(price)}
                      </div>
                      {!outOfStock && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const hasAddons = Array.isArray(item.addons) && item.addons.length > 0;
                            if (hasAddons || variants.length > 0) {
                              if (exhaustedNow) {
                                const maxTotal = getMaxTotalQtyForItem(item, menuItems, cart);
                                showToast(
                                  maxTotal <= 0
                                    ? `Stok ${item.name} sedang habis`
                                    : `Maksimal ${maxTotal} porsi dapat dipesan`,
                                  "warning"
                                );
                                return;
                              }
                              setPopupItem(item);
                            } else {
                              handleAddItem(item, 1, [], "");
                            }
                          }}
                          className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition ${
                            exhaustedNow
                              ? "bg-stone-300 text-stone-500"
                              : "bg-orange-600 hover:bg-orange-700 text-white active:scale-90"
                          }`}
                          title="Tambah 1"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Floating Cart Bar */}
      {cartCount > 0 && (
        <div className="fixed bottom-18 left-3 right-3 z-30 max-w-2xl mx-auto">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className={`w-full rounded-2xl px-4 py-3.5 shadow-xl flex items-center justify-between active:scale-[0.98] transition text-white ${
              cartStockIssues.size > 0
                ? "bg-red-700 hover:bg-red-800"
                : "bg-stone-900 hover:bg-stone-800"
            }`}
          >
            <div className="flex items-center gap-2.5">
              <div className="bg-orange-600 w-8 h-8 rounded-xl flex items-center justify-center font-black text-sm">
                {cartCount}
              </div>
              <div className="text-left">
                <div className="text-xs font-bold leading-tight">
                  Lihat Keranjang ({getChannelLabel(effectiveOrderType)})
                </div>
                <div className="text-[11px] text-stone-300">
                  {cartStockIssues.size > 0
                    ? `${cartStockIssues.size} item melebihi stok`
                    : matchingOpenBill
                    ? "Ditambahkan ke bill aktif"
                    : "Siap dikirim"}
                </div>
              </div>
            </div>
            <div className="font-black text-base text-orange-300">{formatRupiah(cartSubtotal)}</div>
          </button>
        </div>
      )}

      {/* Cart Drawer */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center">
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-5 h-5 text-orange-600" />
                <h2 className="font-black text-base">
                  Ringkasan Pesanan ({cartCount})
                </h2>
              </div>
              <button onClick={() => setCartOpen(false)} className="p-1.5 rounded-lg hover:bg-stone-100">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {submitError && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{submitError}</span>
                </div>
              )}

              {sortCartEntriesByMenu(cart).map((entry) => {
                const unitPrice = getChannelPrice(entry.item, effectiveOrderType);
                const spec = buildSpecialNotes(entry.selectedAddons, entry.notes);
                const issue = cartStockIssues.get(entry.id);
                const maxAddMore = getMaxAdditionalQty(entry.item, menuItems, cart);
                const maxTotal = getMaxTotalQtyForItem(entry.item, menuItems, cart);
                const isVariant = parentByVariantId.has(entry.item.id);
                return (
                  <div
                    key={entry.id}
                    className={`p-3 rounded-xl border flex items-center gap-3 ${
                      issue
                        ? "bg-red-50 border-red-400"
                        : "bg-stone-50 border-stone-200"
                    }`}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-sm text-stone-900 truncate">
                          {entry.item.name}
                        </span>
                        {isVariant && (
                          <span className="px-1.5 py-0.5 rounded bg-orange-100 text-orange-700 text-[9px] font-black uppercase">
                            {entry.item.variant_label || "Jumbo"}
                          </span>
                        )}
                      </div>
                      {spec && <div className="text-[11px] text-stone-500 mt-0.5">{spec}</div>}
                      {issue ? (
                        <div className="text-[11px] font-bold text-red-600 mt-0.5">{issue}</div>
                      ) : (
                        maxAddMore <= 0 &&
                        maxTotal < 999 && (
                          <div className="text-[10px] font-semibold text-amber-700 mt-0.5">
                            Maksimal {maxTotal} porsi dapat dipesan
                          </div>
                        )
                      )}
                      <div className="text-xs font-extrabold text-orange-600 mt-1">
                        {formatRupiah(unitPrice * entry.quantity)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateQty(entry.id, -1)}
                        className="w-8 h-8 rounded-lg bg-white border border-stone-300 flex items-center justify-center"
                      >
                        {entry.quantity === 1 ? (
                          <Trash2 className="w-3.5 h-3.5 text-red-500" />
                        ) : (
                          <Minus className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <span className="w-7 text-center font-black text-sm">{entry.quantity}</span>
                      <button
                        type="button"
                        disabled={maxAddMore <= 0}
                        onClick={() => updateQty(entry.id, 1)}
                        className="w-8 h-8 rounded-lg bg-white border border-stone-300 flex items-center justify-center disabled:opacity-35 disabled:cursor-not-allowed"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}

              <input
                type="text"
                value={orderNotes}
                onChange={(e) => setOrderNotes(e.target.value)}
                placeholder="Catatan order keseluruhan (opsional)"
                className="w-full rounded-xl border border-stone-300 px-3 py-2 text-xs outline-none focus:border-orange-500"
              />
            </div>

            <div className="p-4 border-t border-stone-200 bg-stone-50 space-y-2.5 pb-safe">
              <div className="flex justify-between items-center text-sm">
                <span className="font-semibold text-stone-600">Subtotal ({getChannelLabel(effectiveOrderType)})</span>
                <span className="font-black text-lg text-stone-900">{formatRupiah(cartSubtotal)}</span>
              </div>

              {mode === "cashier" && !targetOrder && !matchingOpenBill && serviceMode === "counter" ? (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => handleSubmit(false)}
                    className="py-3 bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white rounded-xl font-bold text-xs"
                  >
                    Simpan ke Antrean
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => handleSubmit(true)}
                    className="py-3 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white rounded-xl font-bold text-xs"
                  >
                    {isSubmitting ? "Menyimpan..." : "Lanjut Bayar"}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => handleSubmit(false)}
                  className="w-full py-3.5 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white rounded-xl font-bold text-sm"
                >
                  {isSubmitting
                    ? "Mengirim..."
                    : targetOrder || matchingOpenBill
                    ? "Tambahkan ke Bill & Kirim ke Dapur"
                    : "Kirim Pesanan ke Dapur"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <ItemCustomizeModal
        item={popupItem}
        variants={popupVariants}
        allMenuItems={menuItems}
        cart={cart}
        orderType={effectiveOrderType}
        onClose={() => setPopupItem(null)}
        onConfirm={handleAddItem}
      />

      {/* Required 1-Tap Table Picker Modal (1-20) */}
      {showTablePicker && (
        <div className="fixed inset-0 z-[60] bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl shadow-2xl p-5 space-y-4 pb-safe">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-black text-base text-stone-900">Pilih Nomor Meja</h3>
                <p className="text-xs text-stone-500 mt-0.5">
                  {pendingSubmitPay !== null
                    ? "Nomor meja wajib diisi untuk pesanan Makan di Tempat."
                    : "Ketuk nomor meja untuk pesanan ini."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowTablePicker(false);
                  setPendingSubmitPay(null);
                }}
                className="p-1.5 rounded-lg hover:bg-stone-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {Array.from({ length: 20 }, (_, i) => i + 1).map((num) => {
                const isActiveBill = activeTableNumbers.has(num);
                const isSelected = tableNumber === String(num);
                return (
                  <button
                    key={num}
                    type="button"
                    onClick={() => handlePickTable(num)}
                    className={`relative py-3 rounded-xl border-2 font-black text-sm transition active:scale-95 ${
                      isSelected
                        ? "bg-orange-600 text-white border-orange-600"
                        : isActiveBill
                        ? "bg-emerald-50 text-emerald-900 border-emerald-400 hover:bg-emerald-100"
                        : "bg-stone-50 text-stone-900 border-stone-200 hover:border-orange-400 hover:bg-orange-50"
                    }`}
                  >
                    {num}
                    {isActiveBill && (
                      <span
                        className={`block text-[9px] font-bold leading-none mt-0.5 ${
                          isSelected ? "text-orange-100" : "text-emerald-700"
                        }`}
                      >
                        Aktif
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 pt-2 border-t border-stone-200">
              <input
                type="number"
                min={1}
                value={customTableInput}
                onChange={(e) => setCustomTableInput(e.target.value)}
                placeholder="Meja lain (mis. 21)"
                className="flex-1 rounded-xl border border-stone-300 px-3 py-2 text-sm font-bold outline-none focus:border-orange-500"
              />
              <button
                type="button"
                onClick={() => {
                  const n = parseInt(customTableInput, 10);
                  if (!Number.isNaN(n) && n > 0) handlePickTable(n);
                }}
                disabled={!customTableInput || parseInt(customTableInput, 10) <= 0}
                className="px-4 py-2 bg-stone-900 hover:bg-stone-800 disabled:opacity-40 text-white rounded-xl text-xs font-bold"
              >
                Gunakan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
