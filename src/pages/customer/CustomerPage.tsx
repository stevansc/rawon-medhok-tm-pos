import React, { useCallback, useEffect, useMemo, useState } from "react";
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
  RefreshCw,
  Clock,
  Pencil,
  AlertCircle,
} from "lucide-react";
import { supabase } from "../../lib/supabase";
import { Branch, CartEntry, MenuItem, FALLBACK_IMAGE_URL } from "../../types/pos";
import {
  buildSpecialNotes,
  formatBranchName,
  formatRupiah,
  sortCartEntriesByMenu,
} from "../../utils/format";
import {
  extractErrorMessage,
  getCartStockIssues,
  getMaxAdditionalQty,
  getMaxTotalQtyForItem,
  groupMenuWithVariants,
} from "../../utils/stock";
import ItemCustomizeModal from "../../components/ItemCustomizeModal";
import { useToast } from "../../components/ToastProvider";
import { useModalBackButton, useRootBackGuard } from "../../hooks/useModalBackButton";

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
  savedAt?: number;
}

const ORDER_EXPIRY_MS = 6 * 60 * 60 * 1000; // 6 hours
const MENU_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

function normalizeBranchSlug(raw?: string): string {
  if (!raw) return "";
  const clean = raw.trim();
  if (clean.toLowerCase() === "pusat") return "Pusat";
  return clean.toUpperCase();
}

function readCachedPublicMenu(branch: string): MenuItem[] | null {
  try {
    const raw = sessionStorage.getItem(`rtm_pub_menu:${branch}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { items: MenuItem[]; ts: number };
    if (Date.now() - parsed.ts < MENU_CACHE_TTL_MS && Array.isArray(parsed.items)) {
      return parsed.items;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeCachedPublicMenu(branch: string, items: MenuItem[]) {
  try {
    sessionStorage.setItem(`rtm_pub_menu:${branch}`, JSON.stringify({ items, ts: Date.now() }));
  } catch {
    // ignore storage errors
  }
}

function getStatusMeta(status: string) {
  if (status === "completed" || status === "discounted") {
    return {
      label: "Selesai / Lunas",
      badgeClass: "bg-emerald-100 text-emerald-700",
      pillClass: "bg-emerald-50 border-emerald-200 text-emerald-800",
    };
  }
  if (status === "cancelled") {
    return {
      label: "Dibatalkan",
      badgeClass: "bg-red-100 text-red-700",
      pillClass: "bg-red-50 border-red-200 text-red-800",
    };
  }
  if (status === "on_table") {
    return {
      label: "Sudah Diantar ke Meja",
      badgeClass: "bg-sky-100 text-sky-700",
      pillClass: "bg-sky-50 border-sky-200 text-sky-800",
    };
  }
  return {
    label: "Sedang Dimasak",
    badgeClass: "bg-amber-100 text-amber-800",
    pillClass: "bg-amber-50 border-amber-200 text-amber-900",
  };
}

export default function CustomerPage({ branchParam, tableParam }: CustomerPageProps) {
  const { showToast } = useToast();
  const initialBranch = normalizeBranchSlug(branchParam);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [selectedBranch, setSelectedBranch] = useState(initialBranch);
  const tableNumber = tableParam && /^\d+$/.test(tableParam) ? tableParam : "1";
  const [orderType, setOrderType] = useState<"dine-in" | "takeaway">("dine-in");
  const [customerName, setCustomerName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");

  const [menuItems, setMenuItems] = useState<MenuItem[]>(
    () => (initialBranch ? readCachedPublicMenu(initialBranch) || [] : [])
  );
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [isLoading, setIsLoading] = useState(
    () => !(initialBranch && Boolean(readCachedPublicMenu(initialBranch)))
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [cart, setCart] = useState<CartEntry[]>([]);
  const [cartHydrated, setCartHydrated] = useState(false);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [cartError, setCartError] = useState<string | null>(null);
  const [popupItem, setPopupItem] = useState<MenuItem | null>(null);
  const [editingCartEntry, setEditingCartEntry] = useState<CartEntry | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [placedOrder, setPlacedOrder] = useState<PlacedOrderResult | null>(null);
  const [activeOrder, setActiveOrder] = useState<PlacedOrderResult | null>(null);
  const [liveStatus, setLiveStatus] = useState<string>("cooking");

  const storageKey = selectedBranch
    ? `rawon_tm_order:${selectedBranch}:${orderType === "dine-in" ? tableNumber : "takeaway"}`
    : null;
  const cartStorageKey = selectedBranch
    ? `rtm_pub_cart:${selectedBranch}:${tableNumber}`
    : null;

  // Stack-aware mobile hardware/gesture back button handling
  useModalBackButton(isCartOpen, () => setIsCartOpen(false));
  useModalBackButton(Boolean(popupItem), () => setPopupItem(null));
  useModalBackButton(Boolean(editingCartEntry), () => setEditingCartEntry(null));
  useModalBackButton(Boolean(placedOrder), () => setPlacedOrder(null));
  useRootBackGuard(
    cart.length > 0 && !isCartOpen && !popupItem && !editingCartEntry && !placedOrder,
    () => showToast("Tekan kembali sekali lagi untuk keluar", "info")
  );

  // Restore saved cart from sessionStorage (survives accidental reload / switching apps)
  useEffect(() => {
    if (!cartStorageKey) return;
    try {
      const raw = sessionStorage.getItem(cartStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as CartEntry[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setCart(parsed);
        }
      }
    } catch {
      // ignore storage errors
    } finally {
      setCartHydrated(true);
    }
  }, [cartStorageKey]);

  // Persist cart changes to sessionStorage
  useEffect(() => {
    if (!cartStorageKey || !cartHydrated) return;
    try {
      if (cart.length === 0) sessionStorage.removeItem(cartStorageKey);
      else sessionStorage.setItem(cartStorageKey, JSON.stringify(cart));
    } catch {
      // ignore storage errors
    }
  }, [cartStorageKey, cart, cartHydrated]);

  // Clear stale checkout error when cart changes
  useEffect(() => {
    if (cartError) setCartError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart]);

  // Load saved active order for this branch & table (if < 6h old)
  useEffect(() => {
    if (!storageKey) return;
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) {
        setActiveOrder(null);
        return;
      }
      const parsed = JSON.parse(raw) as PlacedOrderResult;
      if (
        !parsed?.order_id ||
        !parsed.savedAt ||
        Date.now() - parsed.savedAt > ORDER_EXPIRY_MS
      ) {
        localStorage.removeItem(storageKey);
        setActiveOrder(null);
        return;
      }
      setActiveOrder(parsed);
    } catch {
      setActiveOrder(null);
    }
  }, [storageKey]);

  // Live ESB-Order status tracker
  const trackedOrderId = placedOrder?.order_id ?? activeOrder?.order_id ?? null;
  useEffect(() => {
    if (!trackedOrderId) return;
    const poll = () => {
      supabase
        .rpc("get_customer_order_status", { p_order_id: trackedOrderId })
        .then(({ data }) => {
          const st = (data as { status?: string } | null)?.status;
          if (!st) return;
          setLiveStatus(st);
          if (
            storageKey &&
            (st === "completed" || st === "discounted" || st === "cancelled")
          ) {
            try {
              localStorage.removeItem(storageKey);
            } catch {
              // ignore storage error
            }
            if (!placedOrder) setActiveOrder(null);
          }
        });
    };
    poll();
    const id = setInterval(poll, 10000);
    return () => clearInterval(id);
  }, [trackedOrderId, storageKey, placedOrder]);

  // Load branches once and normalize branchParam case-insensitively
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
        if (branchParam) {
          const matched = list.find(
            (b) => b.name.toLowerCase() === branchParam.trim().toLowerCase()
          );
          if (matched) setSelectedBranch(matched.name);
        } else if (list.length > 0) {
          const preferred =
            list.find((b) => b.name === "GAYUNG_SARI") ||
            list.find((b) => b.name.toLowerCase() !== "pusat") ||
            list[0];
          setSelectedBranch(preferred.name);
        }
      });
  }, [branchParam]);

  // Fetch menu + silent ingredient stock requirements for live shared-ingredient protection
  const fetchMenu = useCallback(async (branch: string, silent = false) => {
    if (!branch) return;
    const cached = !silent ? readCachedPublicMenu(branch) : null;
    if (cached) {
      setMenuItems(cached);
      setIsLoading(false);
    } else if (!silent) {
      setIsLoading(true);
    }
    setErrorMsg(null);
    const { data, error } = await supabase.rpc("get_public_menu", {
      p_branch_name: branch,
    });
    if (error) {
      if (!silent && !cached) {
        setErrorMsg("Menu gagal dimuat. Periksa koneksi internet Anda.");
      }
    } else if (data) {
      const list = data as MenuItem[];
      setMenuItems(list);
      writeCachedPublicMenu(branch, list);
    }
    if (!silent) setIsLoading(false);
  }, []);

  useEffect(() => {
    if (!selectedBranch) return;
    fetchMenu(selectedBranch);
  }, [selectedBranch, fetchMenu]);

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

  // Collapse linked Jumbo variants under their parent Regular card
  const { primaryItems, variantsByParent, parentByVariantId } = useMemo(
    () => groupMenuWithVariants(publicMenuItems),
    [publicMenuItems]
  );

  const categories = useMemo(() => {
    const order = ["Makanan", "Makanan Pelengkap", "Minuman"];
    const set = new Set<string>();
    primaryItems.forEach((m) => {
      if (m.category && m.category.toLowerCase() !== "master") set.add(m.category);
    });
    const sorted = Array.from(set).sort((a, b) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });
    return ["all", ...sorted];
  }, [primaryItems]);

  const filteredMenu = useMemo(() => {
    const q = search.trim().toLowerCase();
    return primaryItems.filter((m) => {
      if (categoryFilter !== "all" && m.category !== categoryFilter) return false;
      if (q) {
        const matchBase =
          m.name.toLowerCase().includes(q) ||
          (m.description || "").toLowerCase().includes(q);
        const matchVar = (variantsByParent.get(m.id) || []).some((v) =>
          v.name.toLowerCase().includes(q)
        );
        if (!matchBase && !matchVar) return false;
      }
      return true;
    });
  }, [primaryItems, variantsByParent, categoryFilter, search]);

  const groupedSections = useMemo(() => {
    if (categoryFilter !== "all" || search.trim()) return null;
    const map = new Map<string, MenuItem[]>();
    filteredMenu.forEach((item) => {
      const cat = item.category || "Lainnya";
      if (!map.has(cat)) map.set(cat, []);
      map.get(cat)!.push(item);
    });
    const order = categories.filter((c) => c !== "all");
    return order
      .filter((c) => map.has(c))
      .map((c) => ({ category: c, items: map.get(c)! }));
  }, [categoryFilter, search, filteredMenu, categories]);

  const cartStockIssues = useMemo(
    () => getCartStockIssues(publicMenuItems, cart),
    [publicMenuItems, cart]
  );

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
    const maxAddable = getMaxAdditionalQty(item, publicMenuItems, cart);
    const maxTotal = getMaxTotalQtyForItem(item, publicMenuItems, cart);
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

  const handleUpdateCartEntry = (
    entryId: string,
    updatedItem: MenuItem,
    quantity: number,
    selectedAddons: string[],
    notes: string
  ) => {
    setCart((prev) =>
      prev.map((c) =>
        c.id === entryId
          ? { ...c, item: updatedItem, quantity, selectedAddons, notes: notes.trim() }
          : c
      )
    );
    showToast("Pesanan diperbarui", "success");
  };

  const updateQty = (id: string, delta: number) => {
    if (delta > 0) {
      const entry = cart.find((c) => c.id === id);
      if (entry) {
        const maxAddable = getMaxAdditionalQty(entry.item, publicMenuItems, cart);
        const maxTotal = getMaxTotalQtyForItem(entry.item, publicMenuItems, cart);
        if (maxAddable <= 0) {
          showToast(
            maxTotal <= 0
              ? `Stok ${entry.item.name} sedang habis`
              : `Maksimal ${maxTotal} porsi dapat dipesan`,
            "warning"
          );
          return;
        }
      }
    }
    setCart((prev) =>
      prev
        .map((c) => (c.id === id ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0)
    );
  };

  const handlePlaceOrder = async () => {
    if (cart.length === 0) return;

    if (cartStockIssues.size > 0) {
      const firstIssue = Array.from(cartStockIssues.values())[0];
      setCartError(`Stok tidak mencukupi: ${firstIssue}. Silakan sesuaikan item bertanda merah.`);
      return;
    }

    setIsSubmitting(true);
    setCartError(null);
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
      const result: PlacedOrderResult = {
        ...(data as PlacedOrderResult),
        savedAt: Date.now(),
      };
      setPlacedOrder(result);
      setActiveOrder(result);
      setLiveStatus("cooking");
      if (storageKey) {
        try {
          localStorage.setItem(storageKey, JSON.stringify(result));
        } catch {
          // ignore storage error
        }
      }
      setCart([]);
      setIsCartOpen(false);
      fetchMenu(selectedBranch, true);
    } catch (err) {
      // NEVER wipe cart on error — keep items open & refresh live stock!
      const msg = extractErrorMessage(err, "Gagal mengirim pesanan. Silakan coba lagi.");
      setCartError(msg);
      showToast(msg, "error");
      fetchMenu(selectedBranch, true);
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderMenuCard = (item: MenuItem) => {
    const variants = variantsByParent.get(item.id) || [];
    const variantIds = new Set(variants.map((v) => v.id));
    const maxAddBase = getMaxAdditionalQty(item, publicMenuItems, cart);
    const anyVariantAvail = variants.some(
      (v) => getMaxAdditionalQty(v, publicMenuItems, cart) > 0
    );
    const outOfStock = !item.is_available && !anyVariantAvail;
    const exhaustedNow = maxAddBase <= 0 && !anyVariantAvail;
    const qtyInCart = cart
      .filter((c) => c.item.id === item.id || variantIds.has(c.item.id))
      .reduce((s, c) => s + c.quantity, 0);

    return (
      <div
        key={item.id}
        onClick={() => !outOfStock && !exhaustedNow && setPopupItem(item)}
        className={`bg-white rounded-2xl border overflow-hidden flex flex-col transition ${
          outOfStock || (exhaustedNow && qtyInCart === 0)
            ? "opacity-55 border-stone-200"
            : qtyInCart > 0
            ? "border-orange-500 ring-2 ring-orange-500/20 shadow-sm cursor-pointer active:scale-[0.98]"
            : "border-stone-200 shadow-xs cursor-pointer active:scale-[0.98]"
        }`}
      >
        <div className="relative aspect-square bg-stone-100 overflow-hidden">
          <img
            src={item.image_url || FALLBACK_IMAGE_URL}
            alt={item.name}
            loading="lazy"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).src = FALLBACK_IMAGE_URL;
            }}
            className="w-full h-full object-cover"
          />
          {item.is_bestseller && !outOfStock && (
            <span className="absolute top-1.5 left-1.5 px-2 py-0.5 bg-white/95 text-emerald-700 border border-emerald-200 text-[10px] font-extrabold rounded-md shadow-xs leading-tight">
              Terlaris
            </span>
          )}
          {variants.length > 0 && !outOfStock && (
            <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 bg-stone-900/85 text-amber-300 text-[9px] font-extrabold rounded shadow-xs">
              + Jumbo
            </span>
          )}
          {(outOfStock || (exhaustedNow && qtyInCart === 0)) && (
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
          <div className="flex items-center justify-between gap-1">
            <span className="text-sm font-black text-orange-600">
              {formatRupiah(item.price_normal)}
            </span>
            {!outOfStock && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const hasAddons = Array.isArray(item.addons) && item.addons.length > 0;
                  if (hasAddons || variants.length > 0) {
                    if (exhaustedNow) {
                      const maxTotal = getMaxTotalQtyForItem(item, publicMenuItems, cart);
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
                    handleAddToCart(item, 1, [], "");
                  }
                }}
                className={`w-8 h-8 rounded-full flex items-center justify-center shadow-xs transition shrink-0 ${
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
  };

  if (placedOrder) {
    const statusMeta = getStatusMeta(liveStatus);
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
            <div className="flex justify-between items-center gap-2">
              <span className="text-stone-500">Status Pesanan</span>
              <span className={`font-black text-xs px-2.5 py-0.5 rounded-full ${statusMeta.badgeClass}`}>
                {statusMeta.label}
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

  const activeStatusMeta = activeOrder ? getStatusMeta(liveStatus) : null;
  const popupVariants = popupItem ? variantsByParent.get(popupItem.id) || [] : [];

  const editBaseItem = editingCartEntry
    ? parentByVariantId.get(editingCartEntry.item.id) || editingCartEntry.item
    : null;
  const editVariants = editBaseItem ? variantsByParent.get(editBaseItem.id) || [] : [];

  return (
    <div className="min-h-screen bg-stone-50 pb-28">
      {/* Header with Official Rawon Medhok TM Banner as Background */}
      <header className="relative bg-black text-white sticky top-0 z-20 shadow-md overflow-hidden">
        <img
          src="/menu/banner.webp"
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-contain object-center opacity-35 pointer-events-none select-none"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-black/70 via-black/45 to-black/80 pointer-events-none" />

        <div className="relative z-10 max-w-3xl mx-auto px-4 pt-3 pb-2.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 bg-orange-600 rounded-xl flex items-center justify-center shrink-0 shadow">
                <UtensilsCrossed className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h1 className="font-black text-base leading-tight truncate drop-shadow">
                  Rawon Medhok TM
                </h1>
                <div className="flex items-center gap-1 text-[11px] text-stone-200 font-semibold drop-shadow">
                  <MapPin className="w-3 h-3 text-orange-400 shrink-0" />
                  <span className="truncate">
                    {selectedBranch ? formatBranchName(selectedBranch) : "Memuat..."}
                  </span>
                </div>
              </div>
            </div>

            {orderType === "dine-in" && (
              <div className="bg-black/60 backdrop-blur-xs border border-amber-400/50 px-3 py-1 rounded-xl text-center shrink-0">
                <div className="text-[9px] font-bold text-amber-300 uppercase leading-none">
                  Meja
                </div>
                <div className="text-sm font-black text-white leading-tight">
                  {tableNumber}
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-1.5 bg-black/55 backdrop-blur-xs border border-white/15 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setOrderType("dine-in")}
              className={`py-1.5 rounded-lg text-xs font-bold transition ${
                orderType === "dine-in" ? "bg-orange-600 text-white shadow" : "text-stone-200"
              }`}
            >
              Makan di Tempat
            </button>
            <button
              type="button"
              onClick={() => setOrderType("takeaway")}
              className={`py-1.5 rounded-lg text-xs font-bold transition ${
                orderType === "takeaway" ? "bg-orange-600 text-white shadow" : "text-stone-200"
              }`}
            >
              Bungkus (Takeaway)
            </button>
          </div>
        </div>
      </header>

      {/* Search & Category Pills */}
      <div className="bg-white border-b border-stone-200 sticky top-[106px] z-10">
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

      {/* Persistent Active Order Pill */}
      {activeOrder && activeStatusMeta && (
        <div className="max-w-3xl mx-auto px-4 pt-3">
          <button
            type="button"
            onClick={() => setPlacedOrder(activeOrder)}
            className={`w-full px-3.5 py-2.5 rounded-2xl border flex items-center justify-between gap-2 text-left text-xs font-bold shadow-xs active:scale-[0.99] transition ${activeStatusMeta.pillClass}`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <Clock className="w-4 h-4 shrink-0" />
              <span className="truncate">
                Pesanan #{activeOrder.daily_order_number} • {activeStatusMeta.label}
              </span>
            </span>
            <span className="underline shrink-0">Lihat Detail</span>
          </button>
        </div>
      )}

      {/* Menu Grid */}
      <main className="max-w-3xl mx-auto px-4 py-4 space-y-6">
        {errorMsg ? (
          <div className="p-5 bg-red-50 border border-red-200 text-red-700 rounded-2xl text-sm font-semibold text-center space-y-3">
            <p>{errorMsg}</p>
            <button
              type="button"
              onClick={() => fetchMenu(selectedBranch)}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Muat Ulang Menu
            </button>
          </div>
        ) : isLoading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="bg-white rounded-2xl border border-stone-200 overflow-hidden animate-pulse">
                <div className="aspect-square bg-stone-200" />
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
        ) : groupedSections ? (
          groupedSections.map((section) => (
            <section key={section.category} className="space-y-3">
              <div className="flex items-baseline justify-between border-b border-stone-200 pb-1.5">
                <h2 className="text-base font-black text-stone-900">
                  {section.category}
                </h2>
                <span className="text-xs font-bold text-stone-400">
                  {section.items.length} menu
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {section.items.map(renderMenuCard)}
              </div>
            </section>
          ))
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {filteredMenu.map(renderMenuCard)}
          </div>
        )}
      </main>

      {/* Floating Cart Button */}
      {cartCount > 0 && (
        <div className="fixed bottom-4 left-4 right-4 z-30 max-w-lg mx-auto pb-safe">
          <button
            onClick={() => setIsCartOpen(true)}
            className={`w-full text-white rounded-2xl px-4 py-3.5 shadow-xl flex items-center justify-between active:scale-[0.98] transition ${
              cartStockIssues.size > 0
                ? "bg-red-600 hover:bg-red-700"
                : "bg-orange-600 hover:bg-orange-700"
            }`}
          >
            <div className="flex items-center gap-2.5">
              <div className="bg-white/20 w-8 h-8 rounded-xl flex items-center justify-center font-black text-sm">
                {cartCount}
              </div>
              <div className="text-left">
                <span className="font-bold text-sm block leading-tight">Lihat Pesanan</span>
                {cartStockIssues.size > 0 && (
                  <span className="text-[10px] text-red-100 font-semibold">
                    {cartStockIssues.size} menu melebihi stok
                  </span>
                )}
              </div>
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
              {/* Read-only Order Context Strip */}
              <div className="bg-orange-50 border border-orange-200 rounded-xl px-3.5 py-2.5 space-y-0.5">
                <div className="text-xs font-black text-stone-900">
                  {orderType === "dine-in"
                    ? `Meja ${tableNumber} • Makan di Tempat`
                    : "Bungkus (Takeaway)"}{" "}
                  • {formatBranchName(selectedBranch)}
                </div>
                {orderType === "dine-in" && (
                  <p className="text-[11px] text-orange-800">
                    Pesan tambahan di meja yang sama otomatis digabung ke 1 tagihan.
                  </p>
                )}
              </div>

              {cartError && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{cartError}</span>
                </div>
              )}

              {sortCartEntriesByMenu(cart).map((entry) => {
                const spec = buildSpecialNotes(entry.selectedAddons, entry.notes);
                const issue = cartStockIssues.get(entry.id);
                const maxAddMore = getMaxAdditionalQty(entry.item, publicMenuItems, cart);
                const maxTotal = getMaxTotalQtyForItem(entry.item, publicMenuItems, cart);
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
                        <span className="font-bold text-sm text-stone-900">{entry.item.name}</span>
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
                      <div className="flex items-center gap-3 mt-1">
                        <span className="text-xs font-black text-orange-600">
                          {formatRupiah(entry.item.price_normal * entry.quantity)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setEditingCartEntry(entry)}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-stone-600 hover:text-orange-600 underline"
                        >
                          <Pencil className="w-3 h-3" />
                          Ubah
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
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
                        disabled={maxAddMore <= 0}
                        onClick={() => updateQty(entry.id, 1)}
                        className="w-8 h-8 bg-white border border-stone-300 rounded-lg flex items-center justify-center disabled:opacity-35 disabled:cursor-not-allowed"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {/* Side-by-side Optional Name & WhatsApp */}
              <div className="pt-2 border-t border-stone-200 grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-stone-500 uppercase mb-1">
                    Nama (Opsional)
                  </label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Contoh: Budi"
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-orange-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-stone-500 uppercase mb-1">
                    No. WA (Opsional)
                  </label>
                  <input
                    type="tel"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="08xxxxxxxxxx"
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-orange-500"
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

      {/* Add Item Customize Modal (with live Jumbo photo swap & hidden stock badge) */}
      <ItemCustomizeModal
        item={popupItem}
        variants={popupVariants}
        allMenuItems={publicMenuItems}
        cart={cart}
        orderType={orderType}
        showStock={false}
        onClose={() => setPopupItem(null)}
        onConfirm={handleAddToCart}
      />

      {/* Edit Cart Entry Modal (allows switching Regular ↔ Jumbo when editing) */}
      <ItemCustomizeModal
        item={editBaseItem}
        variants={editVariants}
        initialSelectedMenuId={editingCartEntry?.item.id}
        allMenuItems={publicMenuItems}
        cart={cart}
        editingCartEntryId={editingCartEntry?.id}
        orderType={orderType}
        showStock={false}
        initialQty={editingCartEntry?.quantity}
        initialAddons={editingCartEntry?.selectedAddons}
        initialNotes={editingCartEntry?.notes}
        confirmLabel="Simpan"
        onClose={() => setEditingCartEntry(null)}
        onConfirm={(updatedItem, q, sel, n) => {
          if (editingCartEntry) {
            handleUpdateCartEntry(editingCartEntry.id, updatedItem, q, sel, n);
          }
        }}
      />
    </div>
  );
}
