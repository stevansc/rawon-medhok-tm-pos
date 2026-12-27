import React, { useState, useEffect, useMemo } from "react";
import { Minus, Plus, X, Check, AlertCircle } from "lucide-react";
import { CartEntry, MenuItem, OrderType, FALLBACK_IMAGE_URL } from "../types/pos";
import { formatRupiah, getChannelPrice } from "../utils/format";
import { getMaxAdditionalQty, getMaxTotalQtyForItem } from "../utils/stock";

interface ItemCustomizeModalProps {
  item: MenuItem | null;
  variants?: MenuItem[];
  initialSelectedMenuId?: number;
  allMenuItems?: MenuItem[];
  cart?: CartEntry[];
  editingCartEntryId?: string;
  orderType: OrderType | string;
  showStock?: boolean;
  initialQty?: number;
  initialAddons?: string[];
  initialNotes?: string;
  confirmLabel?: string;
  onClose: () => void;
  onConfirm: (item: MenuItem, quantity: number, selectedAddons: string[], notes: string) => void;
}

interface AddonGroup {
  id: string;
  title: string;
  required: boolean;
  options: string[];
}

const SINGLE_CHOICE_DEFS: Array<{ id: string; title: string; keywords: string[] }> = [
  { id: "temp", title: "Suhu Minuman", keywords: ["biasa", "dingin", "hangat", "panas"] },
  { id: "sweetness", title: "Tingkat Manis", keywords: ["manis", "gula sedikit", "tawar"] },
  { id: "chicken_cut", title: "Potongan Ayam", keywords: ["dada", "paha atas", "paha bawah", "paha"] },
  { id: "egg_style", title: "Olahan Telor", keywords: ["dadar", "mata sapi"] },
  { id: "flavor", title: "Varian Rasa", keywords: ["goreng", "ayam bawang", "kare", "soto"] },
];

function groupAddons(rawAddons: string[]): {
  singleGroups: AddonGroup[];
  optionalOptions: string[];
} {
  const used = new Set<string>();
  const singleGroups: AddonGroup[] = [];

  for (const def of SINGLE_CHOICE_DEFS) {
    const matched = rawAddons.filter((a) => {
      if (used.has(a)) return false;
      return def.keywords.includes(a.trim().toLowerCase());
    });
    if (matched.length >= 2) {
      matched.forEach((m) => used.add(m));
      singleGroups.push({
        id: def.id,
        title: def.title,
        required: true,
        options: matched,
      });
    }
  }

  const optionalOptions = rawAddons.filter((a) => !used.has(a));
  return { singleGroups, optionalOptions };
}

export default function ItemCustomizeModal({
  item,
  variants = [],
  initialSelectedMenuId,
  allMenuItems,
  cart,
  editingCartEntryId,
  orderType,
  showStock = true,
  initialQty,
  initialAddons,
  initialNotes,
  confirmLabel,
  onClose,
  onConfirm,
}: ItemCustomizeModalProps) {
  const [selectedMenuId, setSelectedMenuId] = useState<number | null>(null);
  const [qty, setQty] = useState(1);
  const [selectedAddons, setSelectedAddons] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [missingGroupId, setMissingGroupId] = useState<string | null>(null);

  useEffect(() => {
    if (item) {
      setSelectedMenuId(initialSelectedMenuId ?? item.id);
      setQty(initialQty && initialQty > 0 ? initialQty : 1);
      setNotes(initialNotes || "");
      setSelectedAddons(initialAddons ? [...initialAddons] : []);
      setValidationError(null);
      setMissingGroupId(null);
    }
  }, [item, initialSelectedMenuId, initialQty, initialAddons, initialNotes]);

  const activeItem: MenuItem | null = useMemo(() => {
    if (!item) return null;
    if (selectedMenuId && selectedMenuId !== item.id) {
      const found = variants.find((v) => v.id === selectedMenuId);
      if (found) return found;
    }
    return item;
  }, [item, variants, selectedMenuId]);

  const addons = useMemo(() => {
    if (!activeItem) return [];
    if (Array.isArray(activeItem.addons) && activeItem.addons.length > 0) return activeItem.addons;
    if (item && Array.isArray(item.addons)) return item.addons;
    return [];
  }, [activeItem, item]);

  const { singleGroups, optionalOptions } = useMemo(() => groupAddons(addons), [addons]);

  const maxAddable = useMemo(() => {
    if (!activeItem) return 0;
    if (allMenuItems && cart) {
      return getMaxAdditionalQty(activeItem, allMenuItems, cart, editingCartEntryId);
    }
    if (!activeItem.is_available) return 0;
    return activeItem.stock_count !== null && activeItem.stock_count !== undefined
      ? activeItem.stock_count
      : 999;
  }, [activeItem, allMenuItems, cart, editingCartEntryId]);

  const maxTotal = useMemo(() => {
    if (!activeItem) return 0;
    if (allMenuItems && cart) {
      return getMaxTotalQtyForItem(activeItem, allMenuItems, cart, editingCartEntryId);
    }
    return maxAddable;
  }, [activeItem, allMenuItems, cart, editingCartEntryId, maxAddable]);

  if (!item || !activeItem) return null;

  const basePrice = getChannelPrice(item, orderType);
  const price = getChannelPrice(activeItem, orderType);
  const isAtStockLimit = maxAddable < 999 && qty >= maxAddable;
  const isOutOfStock = maxAddable <= 0;

  const handleSelectVariant = (target: MenuItem) => {
    setSelectedMenuId(target.id);
    const nextMax =
      allMenuItems && cart
        ? getMaxAdditionalQty(target, allMenuItems, cart, editingCartEntryId)
        : target.stock_count !== null && target.stock_count !== undefined
        ? target.stock_count
        : 999;
    if (nextMax > 0 && qty > nextMax) {
      setQty(nextMax);
    }
  };

  const selectSingleOption = (group: AddonGroup, option: string) => {
    setSelectedAddons((prev) => {
      const groupSet = new Set(group.options);
      const others = prev.filter((a) => !groupSet.has(a));
      return [...others, option];
    });
    if (missingGroupId === group.id) {
      setMissingGroupId(null);
      setValidationError(null);
    }
  };

  const toggleOptionalOption = (option: string) => {
    setSelectedAddons((prev) =>
      prev.includes(option) ? prev.filter((a) => a !== option) : [...prev, option]
    );
  };

  const handleConfirm = () => {
    if (isOutOfStock) {
      setValidationError(
        maxTotal <= 0
          ? "Stok menu ini sedang habis / sudah terpakai maksimal di keranjang."
          : `Maksimal ${maxTotal} porsi dapat dipesan.`
      );
      return;
    }
    if (maxAddable < 999 && qty > maxAddable) {
      setQty(maxAddable);
      setValidationError(`Maksimal ${maxTotal} porsi dapat dipesan.`);
      return;
    }
    for (const group of singleGroups) {
      const hasChoice = group.options.some((opt) => selectedAddons.includes(opt));
      if (!hasChoice) {
        setMissingGroupId(group.id);
        setValidationError(`Silakan pilih ${group.title} terlebih dahulu`);
        return;
      }
    }
    onConfirm(activeItem, qty, selectedAddons, notes);
    onClose();
  };

  const optionItems = variants.length > 0 ? [item, ...variants] : [];

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center">
      <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        {/* Hero Image — swaps live when switching Regular ↔ Jumbo */}
        <div className="relative h-52 bg-stone-50 border-b border-stone-200 shrink-0 flex items-center justify-center p-2">
          <img
            key={activeItem.id}
            src={activeItem.image_url || item.image_url || FALLBACK_IMAGE_URL}
            alt={activeItem.name}
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).src = FALLBACK_IMAGE_URL;
            }}
            className="max-h-full max-w-full object-contain rounded-xl transition-opacity duration-200"
          />
          <button
            onClick={onClose}
            className="absolute top-3 right-3 w-9 h-9 bg-black/65 hover:bg-black/80 text-white rounded-full flex items-center justify-center transition"
            aria-label="Tutup"
          >
            <X className="w-5 h-5" />
          </button>
          {variants.length > 0 && activeItem.id !== item.id && (
            <span className="absolute top-3 left-3 px-2.5 py-1 bg-orange-600 text-white rounded-full text-[11px] font-black shadow">
              {activeItem.variant_label || "Jumbo"}
            </span>
          )}
          {showStock && maxAddable < 999 && (
            <span className="absolute bottom-3 left-3 px-2.5 py-1 bg-black/75 text-white rounded-full text-xs font-bold">
              Sisa stok: {maxAddable}
            </span>
          )}
        </div>

        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          <div>
            <h2 className="text-lg font-black text-stone-900 leading-tight">{activeItem.name}</h2>
            <p className="text-base font-extrabold text-orange-600 mt-0.5">{formatRupiah(price)}</p>
            {(activeItem.description || item.description) && (
              <p className="text-xs text-stone-500 mt-1 leading-relaxed">
                {activeItem.description || item.description}
              </p>
            )}
          </div>

          {validationError && (
            <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{validationError}</span>
            </div>
          )}

          {/* Size / Portion Variant Selector (Regular ↔ Jumbo) */}
          {optionItems.length > 1 && (
            <div className="rounded-2xl border border-stone-200 bg-stone-50/50 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-black text-stone-800 uppercase tracking-wide">
                  Ukuran Porsi
                </p>
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold">
                  ✓ Dipilih
                </span>
              </div>

              <div className="space-y-1.5">
                {optionItems.map((opt) => {
                  const isBase = opt.id === item.id;
                  const optPrice = getChannelPrice(opt, orderType);
                  const diff = optPrice - basePrice;
                  const active = activeItem.id === opt.id;
                  const optMax =
                    allMenuItems && cart
                      ? getMaxAdditionalQty(opt, allMenuItems, cart, editingCartEntryId)
                      : opt.stock_count !== null && opt.stock_count !== undefined
                      ? opt.stock_count
                      : 999;
                  const optUnavailable = !opt.is_available || optMax <= 0;

                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={optUnavailable}
                      onClick={() => handleSelectVariant(opt)}
                      className={`w-full px-3.5 py-2.5 rounded-xl border-2 flex items-center justify-between text-left transition ${
                        optUnavailable
                          ? "bg-stone-100 border-stone-200 text-stone-400 cursor-not-allowed opacity-70"
                          : active
                          ? "bg-orange-50 border-orange-500 text-stone-900 active:scale-[0.99]"
                          : "bg-white border-stone-200 text-stone-700 hover:border-stone-300 active:scale-[0.99]"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-sm font-bold">
                          {isBase ? "Regular" : opt.variant_label || "Jumbo"}
                        </span>
                        {optUnavailable && (
                          <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-700 text-[9px] font-black uppercase">
                            Habis
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span
                          className={`text-xs font-extrabold ${
                            optUnavailable
                              ? "text-stone-400"
                              : !isBase && diff > 0
                              ? "text-orange-600"
                              : "text-stone-500"
                          }`}
                        >
                          {isBase
                            ? formatRupiah(optPrice)
                            : diff > 0
                            ? `+${formatRupiah(diff)}`
                            : formatRupiah(optPrice)}
                        </span>
                        <span
                          className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition ${
                            active && !optUnavailable
                              ? "border-orange-600"
                              : "border-stone-300 bg-white"
                          }`}
                        >
                          {active && !optUnavailable && (
                            <span className="w-2.5 h-2.5 rounded-full bg-orange-600" />
                          )}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Single-Choice Radio Groups */}
          {singleGroups.map((group) => {
            const chosen = group.options.find((opt) => selectedAddons.includes(opt));
            const isMissing = missingGroupId === group.id;
            return (
              <div
                key={group.id}
                className={`rounded-2xl border p-3 space-y-2 transition ${
                  isMissing ? "border-red-400 bg-red-50/40" : "border-stone-200 bg-stone-50/50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-black text-stone-800 uppercase tracking-wide">
                    {group.title}
                  </p>
                  {chosen ? (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold">
                      ✓ Dipilih
                    </span>
                  ) : (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        isMissing ? "bg-red-600 text-white" : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      Wajib • Pilih 1
                    </span>
                  )}
                </div>

                <div className="space-y-1.5">
                  {group.options.map((opt) => {
                    const active = selectedAddons.includes(opt);
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => selectSingleOption(group, opt)}
                        className={`w-full px-3.5 py-2.5 rounded-xl border-2 flex items-center justify-between text-left transition active:scale-[0.99] ${
                          active
                            ? "bg-orange-50 border-orange-500 text-stone-900"
                            : "bg-white border-stone-200 text-stone-700 hover:border-stone-300"
                        }`}
                      >
                        <span className="text-sm font-bold capitalize">{opt}</span>
                        <span
                          className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition ${
                            active ? "border-orange-600" : "border-stone-300 bg-white"
                          }`}
                        >
                          {active && <span className="w-2.5 h-2.5 rounded-full bg-orange-600" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* Optional Multi-Select Checkbox Group */}
          {optionalOptions.length > 0 && (
            <div className="rounded-2xl border border-stone-200 bg-stone-50/50 p-3 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-black text-stone-800 uppercase tracking-wide">
                    Pelengkap (Opsional)
                  </p>
                  <p className="text-[11px] text-stone-500">Centang jika ingin ditambahkan</p>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-stone-200 text-stone-600 text-[10px] font-bold shrink-0">
                  Opsional
                </span>
              </div>

              <div className="space-y-1.5">
                {optionalOptions.map((opt) => {
                  const active = selectedAddons.includes(opt);
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => toggleOptionalOption(opt)}
                      className={`w-full px-3.5 py-2.5 rounded-xl border-2 flex items-center justify-between text-left transition active:scale-[0.99] ${
                        active
                          ? "bg-orange-50 border-orange-500 text-stone-900"
                          : "bg-white border-stone-200 text-stone-700 hover:border-stone-300"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 transition ${
                            active
                              ? "bg-orange-600 border-orange-600 text-white"
                              : "bg-white border-stone-300"
                          }`}
                        >
                          {active && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </span>
                        <span className="text-sm font-bold capitalize truncate">{opt}</span>
                      </div>
                      <span className="text-[11px] font-semibold text-stone-400 shrink-0 ml-2">
                        Gratis
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <p className="text-xs font-bold text-stone-500 uppercase tracking-wider mb-1.5">
              Catatan Khusus (Opsional)
            </p>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contoh: tidak pedas, kuah pisah, nasi setengah..."
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm outline-none focus:border-orange-500"
            />
          </div>
        </div>

        <div className="p-4 border-t border-stone-200 bg-stone-50 space-y-2 pb-safe">
          {isAtStockLimit && (
            <p className="text-center text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg py-1 px-2">
              {isOutOfStock
                ? maxTotal <= 0
                  ? "Stok menu ini sedang habis"
                  : `Maksimal ${maxTotal} porsi dapat dipesan`
                : `Maksimal ${maxTotal} porsi dapat dipesan`}
            </p>
          )}
          <div className="flex items-center gap-3">
            <div className="flex items-center bg-white border border-stone-300 rounded-xl p-1 gap-1">
              <button
                type="button"
                onClick={() => setQty((q) => Math.max(1, q - 1))}
                className="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-stone-100 active:scale-95"
              >
                <Minus className="w-4 h-4" />
              </button>
              <span className="w-8 text-center font-black text-base">{qty}</span>
              <button
                type="button"
                disabled={isOutOfStock || isAtStockLimit}
                onClick={() => setQty((q) => Math.min(maxAddable, q + 1))}
                className="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-stone-100 disabled:opacity-35 disabled:cursor-not-allowed active:scale-95"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <button
              type="button"
              disabled={isOutOfStock}
              onClick={handleConfirm}
              className="flex-1 py-3.5 bg-orange-600 hover:bg-orange-700 disabled:opacity-45 disabled:cursor-not-allowed text-white rounded-xl font-bold text-sm shadow-md active:scale-[0.98] transition"
            >
              {isOutOfStock
                ? "Stok Habis"
                : `${confirmLabel || "Tambah"} • ${formatRupiah(price * qty)}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
