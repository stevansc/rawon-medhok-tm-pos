import React, { useEffect, useMemo, useState } from "react";
import {
  Search,
  ShoppingBag,
  Plus,
  Minus,
  Trash2,
  X,
  CheckCircle2,
  UtensilsCrossed,
  MapPin,
} from "lucide-react";
import { supabase } from "../../lib/supabase";
import { Branch, CartEntry, MenuItem, FALLBACK_IMAGE_URL } from "../../types/pos";
import {
  buildSpecialNotes,
  formatBranchName,
  formatRupiah,
} from "../../utils/format";
import ItemCustomizeModal from "../../components/ItemCustomizeModal";
import { useToast } from "../../components/ToastProvider";

interface CustomerPageProps {
  branchParam?: string;
  tableParam?: string;
}

interface PlacedOrderResult {
  order_id: number;
  daily_order_number: number;
  appended: boolean;
  total_amount: number;
  tax_amount: number;
}

export default function CustomerPage({ branchParam, tableParam }: CustomerPageProps) {
  const { showToast } = useToast();
  const [branches, setBranches] = useState<Branch[]>([]);
  const [selectedBranch, setSelectedBranch] = useState(branchParam || "");
  const [tableNumber, setTableNumber] = useState(tableParam || "1");
  const [orderType, setOrderType] = useState<"dine-in" | "takeaway">("dine-in");
  const [customerName, setCustomerName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");

  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [cart, setCart] = useState<CartEntry[]>([]);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [popupItem, setPopupItem] = useState<MenuItem | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [placedOrder, setPlacedOrder] = useState<PlacedOrderResult | null>(null);
  const [liveStatus, setLiveStatus] = useState<string>("cooking");

  // Live ESB-Order status tracker (polls every 10s while customer is on confirmation screen)
  useEffect(() => {
    if (!placedOrder) return;
    setLiveStatus("cooking");
    const poll = () => {
      supabase
        .rpc("get_customer_order_status", { p_order_id: placedOrder.order_id })
        .then(({ data }) => {
          const st = (data as { status?: string } | null)?.status;
          if (st) setLiveStatus(st);
        });
    };
    const id = setInterval(poll, 10000);
    return () => clearInterval(id);
  }, [placedOrder]);

  // Load branches once
  useEffect(() => {
    supabase
      .from("branches")
      .select("name, tax_rate, color_theme")
      .order("name", { ascending: true })
      .then(({ data, error }) => {
        if (error) {
          setErrorMsg("Gagal memuat daftar cabang.");
          setIsLoading(false);
          return;
        }
        const list = (data || []) as Branch[];
        setBranches(list);
        if (!branchParam && list.length > 0) {
          const preferred = list.find((b) => b.name === "GAYUNG_SARI") || list[0];
          setSelectedBranch(preferred.name);
        }
      });
  }, [branchParam]);

  // Single fast RPC fetch per branch; all search/category filters run locally at 0ms
  useEffect(() => {
    if (!selectedBranch) return;
    let active = true;
    setIsLoading(true);
    setErrorMsg(null);

    supabase
      .rpc("get_public_menu", { p_branch_name: selectedBranch })
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setErrorMsg("Menu gagal dimuat. Silakan muat ulang halaman.");
        } else {
          setMenuItems((data || []) as MenuItem[]);
        }
        setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selectedBranch]);

  const activeBranchObj = useMemo(
    () => branches.find((b) => b.name === selectedBranch),
    [branches, selectedBranch]
  );

  // Hide internal staff Rp 0 items & Konsumsi Staf category from public customer QR menu
  const publicMenuItems = useMemo(
    () =>
      menuItems.filter(
        (m) =>
          Number(m.price_normal || 0) > 0 &&
          (m.category || "").toLowerCase() !== "konsumsi staf"
      ),
    [menuItems]
  );

  const categories = useMemo(() => {
    const set = new Set<string>();
    publicMenuItems.forEach((m) => {
      if (m.category && m.category.toLowerCase() !== "master") set.add(m.category);
    });
    return ["all", ...Array.from(set)];
  }, [publicMenuItems]);

  const filteredMenu = useMemo(() => {
    const q = search.trim().toLowerCase();
    return publicMenuItems.filter((m) => {
      if (categoryFilter !== "all" && m.category !== categoryFilter) return false;
      if (q && !m.name.toLowerCase().includes(q) && !(m.description || "").toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [publicMenuItems, categoryFilter, search]);

  const cartCount = useMemo(() => cart.reduce((s, c) => s + c.quantity, 0), [cart]);
  const cartSubtotal = useMemo(
    () => cart.reduce((s, c) => s + Number(c.item.price_normal || 0) * c.quantity, 0),
    [cart]
  );
  const estTax = Math.round(cartSubtotal * Number(activeBranchObj?.tax_rate || 0));
  const estTotal = cartSubtotal + estTax;

  const handleAddToCart = (
    item: MenuItem,
    quantity: number,
    selectedAddons: string[],
    notes: string
  ) => {
    setCart((prev) => {
      const sig = JSON.stringify(selectedAddons.slice().sort()) + "|" + notes.trim();
      const idx = prev.findIndex(
        (c) =>
          c.item.id === item.id &&
          JSON.stringify(c.selectedAddons.slice().sort()) + "|" + c.notes.trim() === sig
      );
      if (idx > -1) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + quantity };
        return next;
      }
      return [
        ...prev,
        {
          id: `${item.id}-${Date.now()}`,
          item,
          quantity,
          selectedAddons,
          notes: notes.trim(),
        },
      ];
    });
    showToast(`${item.name} masuk keranjang`, "success");
  };

  const updateQty = (id: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.id === id ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0)
    );
  };

  const handlePlaceOrder = async () => {
    if (cart.length === 0) return;
    if (orderType === "dine-in" && (!tableNumber || Number(tableNumber) <= 0)) {
      showToast("Masukkan nomor meja yang benar", "warning");
      return;
    }

    setIsSubmitting(true);
    try {
      const { data, error } = await supabase.rpc("create_or_append_order", {
        p_branch_name: selectedBranch,
        p_order_type: orderType,
        p_service_mode: "table",
        p_table_number: orderType === "dine-in" ? parseInt(tableNumber, 10) : 0,
        p_customer_name: customerName.trim(),
        p_phone_number: phoneNumber.trim(),
        p_items: cart.map((c) => ({
          menu_item_id: c.item.id,
          quantity: c.quantity,
          special_notes: buildSpecialNotes(c.selectedAddons, c.notes),
        })),
        p_merge_open_table: true,
      });

      if (error) throw error;
      setPlacedOrder(data as PlacedOrderResult);
      setCart([]);
      setIsCartOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal mengirim pesanan", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (placedOrder) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center p-5">
        <div className="bg-white rounded-3xl shadow-xl border border-stone-200 max-w-sm w-full p-7 text-center space-y-4">
          <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-10 h-10" />
          </div>
          <div>
            <p className="text-xs font-bold text-emerald-700 uppercase tracking-wider">
              {placedOrder.appended ? "Ditambahkan ke Tagihan Meja" : "Pesanan Diterima!"}
            </p>
            <h1 className="text-3xl font-black text-stone-900 mt-1">
              #{placedOrder.daily_order_number}
            </h1>
            <p className="text-sm text-stone-500 mt-1">
              {orderType === "dine-in" ? `Meja ${tableNumber} • ` : "Takeaway • "}
              {formatBranchName(selectedBranch)}
            </p>
          </div>
          <div className="bg-stone-50 rounded-2xl p-4 border border-stone-200 space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-stone-500">Status Pesanan</span>
              <span className={`font-black text-xs px-2 py-0.5 rounded-full ${
                liveStatus === "completed" || liveStatus === "discounted"
                  ? "bg-emerald-100 text-emerald-700"
                  : liveStatus === "on_table"
                  ? "bg-sky-100 text-sky-700"
                  : "bg-amber-100 text-amber-800"
              }`}>
                {liveStatus === "completed" || liveStatus === "discounted"
                  ? "Selesai / Lunas"
                  : liveStatus === "on_table"
                  ? "Sudah Diantar ke Meja"
                  : "Sedang Dimasak"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-stone-500">Total Tagihan Saat Ini</span>
              <span className="font-black text-stone-900">{formatRupiah(placedOrder.total_amount)}</span>
            </div>
            {placedOrder.appended && (
              <p className="text-[11px] text-emerald-700 font-semibold pt-1">
                Pesanan tambahan ini sudah digabung ke 1 struk yang sama.
              </p>
            )}
          </div>
          <p className="text-xs text-stone-500 leading-relaxed">
            Mohon tunggu, pesanan Anda sedang disiapkan oleh dapur. Pembayaran dilakukan di kasir.
          </p>
          <button
            onClick={() => setPlacedOrder(null)}
            className="w-full py-3.5 bg-orange-600 hover:bg-orange-700 text-white rounded-2xl font-bold text-sm active:scale-[0.98] transition"
          >
            Pesan Menu Tambahan
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-stone-50 pb-28">
      {/* Official Brand Banner */}
      <div className="bg-black border-b border-stone-800">
        <div className="max-w-3xl mx-auto px-4 py-2 flex items-center justify-center">
          <img
            src="/menu/banner.jpg"
            alt="Rawon Medhok TM"
            className="w-full max-w-[300px] sm:max-w-[380px] h-auto object-contain"
          />
        </div>
      </div>

      {/* Header */}
      <header className="bg-stone-900 text-white sticky top-0 z-20 shadow-md">
        <div className="max-w-3xl mx-auto px-4 pt-3.5 pb-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 bg-orange-600 rounded-xl flex items-center justify-center shrink-0">
                <UtensilsCrossed className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h1 className="font-black text-base leading-tight truncate">Rawon TM</h1>
                <div className="flex items-center gap-1 text-[11px] text-stone-300">
                  <MapPin className="w-3 h-3 text-orange-400 shrink-0" />
                  <select
                    value={selectedBranch}
                    onChange={(e) => {
                      setSelectedBranch(e.target.value);
                      setCart([]);
                    }}
                    className="bg-transparent text-stone-200 font-semibold outline-none cursor-pointer"
                  >
                    {branches.map((b) => (
                      <option key={b.name} value={b.name} className="text-stone-900">
                        {formatBranchName(b.name)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {orderType === "dine-in" && (
              <div className="bg-stone-800 border border-stone-700 px-3 py-1.5 rounded-xl text-center shrink-0">
                <div className="text-[9px] font-bold text-stone-400 uppercase leading-none">Meja</div>
                <div className="text-sm font-black text-orange-400 leading-tight">{tableNumber}</div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-1.5 bg-stone-800 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setOrderType("dine-in")}
              className={`py-1.5 rounded-lg text-xs font-bold transition ${
                orderType === "dine-in" ? "bg-orange-600 text-white" : "text-stone-300"
              }`}
            >
              Makan di Tempat
            </button>
            <button
              type="button"
              onClick={() => setOrderType("takeaway")}
              className={`py-1.5 rounded-lg text-xs font-bold transition ${
                orderType === "takeaway" ? "bg-orange-600 text-white" : "text-stone-300"
              }`}
            >
              Bungkus (Takeaway)
            </button>
          </div>
        </div>
      </header>

      {/* Search & Category Pills */}
      <div className="bg-white border-b border-stone-200 sticky top-[116px] z-10">
        <div className="max-w-3xl mx-auto px-4 py-2.5 space-y-2">
          <div className="relative">
            <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari makanan atau minuman..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-stone-100 text-sm outline-none focus:bg-white focus:ring-2 focus:ring-orange-500/30 border border-transparent focus:border-orange-500"
            />
          </div>
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            {categories.map((cat) => (
              <button
                key={cat}
                onClick={() => setCategoryFilter(cat)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border transition ${
                  categoryFilter === cat
                    ? "bg-stone-900 text-white border-stone-900"
                    : "bg-white text-stone-600 border-stone-200"
                }`}
              >
                {cat === "all" ? "Semua Menu" : cat}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Menu Grid */}
      <main className="max-w-3xl mx-auto px-4 py-4">
        {errorMsg ? (
          <div className="p-4 bg-red-50 border border-red-200 text-red-700 rounded-2xl text-sm font-semibold text-center">
            {errorMsg}
          </div>
        ) : isLoading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="bg-white rounded-2xl border border-stone-200 overflow-hidden animate-pulse">
                <div className="h-32 bg-stone-200" />
                <div className="p-3 space-y-2">
                  <div className="h-3 bg-stone-200 rounded w-3/4" />
                  <div className="h-4 bg-stone-200 rounded w-1/2" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredMenu.length === 0 ? (
          <div className="text-center py-16 text-stone-400 text-sm">
            Menu tidak ditemukan.
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {filteredMenu.map((item) => {
              const outOfStock =
                !item.is_available || (item.stock_count !== null && item.stock_count <= 0);
              const qtyInCart = cart
                .filter((c) => c.item.id === item.id)
                .reduce((s, c) => s + c.quantity, 0);

              return (
                <div
                  key={item.id}
                  onClick={() => !outOfStock && setPopupItem(item)}
                  className={`bg-white rounded-2xl border overflow-hidden flex flex-col transition ${
                    outOfStock
                      ? "opacity-55 border-stone-200"
                      : qtyInCart > 0
                      ? "border-orange-500 ring-2 ring-orange-500/20 shadow-sm cursor-pointer active:scale-[0.98]"
                      : "border-stone-200 shadow-xs cursor-pointer active:scale-[0.98]"
                  }`}
                >
                  <div className="relative h-32 bg-stone-200">
                    <img
                      src={item.image_url || FALLBACK_IMAGE_URL}
                      alt={item.name}
                      loading="lazy"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).src = FALLBACK_IMAGE_URL;
                      }}
                      className="w-full h-full object-cover"
                    />
                    {outOfStock && (
                      <div className="absolute inset-0 bg-black/55 flex items-center justify-center">
                        <span className="px-2.5 py-1 bg-red-600 text-white text-[10px] font-black rounded-lg uppercase">
                          Habis
                        </span>
                      </div>
                    )}
                    {qtyInCart > 0 && (
                      <span className="absolute top-2 right-2 min-w-6 h-6 px-1.5 bg-orange-600 text-white text-xs font-black rounded-full flex items-center justify-center shadow">
                        {qtyInCart}
                      </span>
                    )}
                  </div>
                  <div className="p-3 flex-1 flex flex-col justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-stone-900 leading-snug line-clamp-2">
                        {item.name}
                      </h3>
                      {item.description && (
                        <p className="text-[11px] text-stone-500 line-clamp-1 mt-0.5">
                          {item.description}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-black text-orange-600">
                        {formatRupiah(item.price_normal)}
                      </span>
                      {!outOfStock && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const hasAddons = Array.isArray(item.addons) && item.addons.length > 0;
                            if (hasAddons) setPopupItem(item);
                            else handleAddToCart(item, 1, [], "");
                          }}
                          className="w-8 h-8 rounded-full bg-orange-600 hover:bg-orange-700 text-white flex items-center justify-center shadow-xs active:scale-90 transition"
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
      </main>

      {/* Floating Cart Button */}
      {cartCount > 0 && (
        <div className="fixed bottom-4 left-4 right-4 z-30 max-w-lg mx-auto pb-safe">
          <button
            onClick={() => setIsCartOpen(true)}
            className="w-full bg-orange-600 hover:bg-orange-700 text-white rounded-2xl px-4 py-3.5 shadow-xl flex items-center justify-between active:scale-[0.98] transition"
          >
            <div className="flex items-center gap-2.5">
              <div className="bg-white/20 w-8 h-8 rounded-xl flex items-center justify-center font-black text-sm">
                {cartCount}
              </div>
              <span className="font-bold text-sm">Lihat Pesanan</span>
            </div>
            <span className="font-black text-base">{formatRupiah(estTotal)}</span>
          </button>
        </div>
      )}

      {/* Cart Checkout Sheet */}
      {isCartOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center">
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-5 h-5 text-orange-600" />
                <h2 className="font-black text-base">Keranjang Pesanan</h2>
              </div>
              <button onClick={() => setIsCartOpen(false)} className="p-1.5 rounded-lg hover:bg-stone-100">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {cart.map((entry) => {
                const spec = buildSpecialNotes(entry.selectedAddons, entry.notes);
                return (
                  <div
                    key={entry.id}
                    className="p-3 bg-stone-50 rounded-xl border border-stone-200 flex items-center gap-3"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="font-bold text-sm text-stone-900">{entry.item.name}</div>
                      {spec && <div className="text-[11px] text-stone-500">{spec}</div>}
                      <div className="text-xs font-black text-orange-600 mt-1">
                        {formatRupiah(entry.item.price_normal * entry.quantity)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => updateQty(entry.id, -1)}
                        className="w-8 h-8 bg-white border border-stone-300 rounded-lg flex items-center justify-center"
                      >
                        {entry.quantity === 1 ? (
                          <Trash2 className="w-3.5 h-3.5 text-red-500" />
                        ) : (
                          <Minus className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <span className="w-7 text-center font-black text-sm">{entry.quantity}</span>
                      <button
                        onClick={() => updateQty(entry.id, 1)}
                        className="w-8 h-8 bg-white border border-stone-300 rounded-lg flex items-center justify-center"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}

              <div className="pt-2 border-t border-stone-200 space-y-2.5">
                {orderType === "dine-in" && (
                  <div>
                    <label className="block text-[11px] font-bold text-stone-500 uppercase mb-1">
                      Nomor Meja
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={tableNumber}
                      onChange={(e) => setTableNumber(e.target.value)}
                      className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm font-bold outline-none focus:border-orange-500"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-[11px] font-bold text-stone-500 uppercase mb-1">
                    Nama Anda (Opsional)
                  </label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Contoh: Budi"
                    className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm outline-none focus:border-orange-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-stone-500 uppercase mb-1">
                    No. WhatsApp (Opsional)
                  </label>
                  <input
                    type="tel"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="08xxxxxxxxxx"
                    className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm outline-none focus:border-orange-500"
                  />
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-stone-200 bg-stone-50 space-y-2 pb-safe">
              <div className="flex justify-between text-xs text-stone-600">
                <span>Subtotal</span>
                <span className="font-semibold">{formatRupiah(cartSubtotal)}</span>
              </div>
              {estTax > 0 && (
                <div className="flex justify-between text-xs text-stone-600">
                  <span>Pajak ({Math.round(Number(activeBranchObj?.tax_rate || 0) * 100)}%)</span>
                  <span className="font-semibold">{formatRupiah(estTax)}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-black text-stone-900 pt-1">
                <span>Total Estimasi</span>
                <span>{formatRupiah(estTotal)}</span>
              </div>
              <button
                disabled={isSubmitting || cart.length === 0}
                onClick={handlePlaceOrder}
                className="w-full py-3.5 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white rounded-xl font-bold text-sm mt-1 active:scale-[0.98] transition"
              >
                {isSubmitting ? "Mengirim Pesanan..." : "Kirim Pesanan ke Dapur"}
              </button>
            </div>
          </div>
        </div>
      )}

      <ItemCustomizeModal
        item={popupItem}
        orderType="dine-in"
        onClose={() => setPopupItem(null)}
        onConfirm={handleAddToCart}
      />
    </div>
  );
}
