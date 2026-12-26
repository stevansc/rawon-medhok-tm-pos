import React, { useState, useEffect, useMemo } from "react";
import { Minus, Plus, X, Check, AlertCircle } from "lucide-react";
import { MenuItem, OrderType, FALLBACK_IMAGE_URL } from "../types/pos";
import { formatRupiah, getChannelPrice } from "../utils/format";

interface ItemCustomizeModalProps {
  item: MenuItem | null;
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
  orderType,
  showStock = true,
  initialQty,
  initialAddons,
  initialNotes,
  confirmLabel,
  onClose,
  onConfirm,
}: ItemCustomizeModalProps) {
  const [qty, setQty] = useState(1);
  const [selectedAddons, setSelectedAddons] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [missingGroupId, setMissingGroupId] = useState<string | null>(null);

  const addons = useMemo(
    () => (item && Array.isArray(item.addons) ? item.addons : []),
    [item]
  );
  const { singleGroups, optionalOptions } = useMemo(() => groupAddons(addons), [addons]);

  useEffect(() => {
    if (item) {
      setQty(initialQty && initialQty > 0 ? initialQty : 1);
      setNotes(initialNotes || "");
      // Restore saved selections when editing; otherwise default ALL options unchecked!
      setSelectedAddons(initialAddons ? [...initialAddons] : []);
      setValidationError(null);
      setMissingGroupId(null);
    }
  }, [item, initialQty, initialAddons, initialNotes]);

  if (!item) return null;

  const price = getChannelPrice(item, orderType);
  const maxStock = item.stock_count !== null && item.stock_count !== undefined ? item.stock_count : 999;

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
    for (const group of singleGroups) {
      const hasChoice = group.options.some((opt) => selectedAddons.includes(opt));
      if (!hasChoice) {
        setMissingGroupId(group.id);
        setValidationError(`Silakan pilih ${group.title} terlebih dahulu`);
        return;
      }
    }
    onConfirm(item, qty, selectedAddons, notes);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center">
      <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        {/* Hero Image (object-contain so lids, plates & handles are never clipped) */}
        <div className="relative h-52 bg-stone-50 border-b border-stone-200 shrink-0 flex items-center justify-center p-2">
          <img
            src={item.image_url || FALLBACK_IMAGE_URL}
            alt={item.name}
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).src = FALLBACK_IMAGE_URL;
            }}
            className="max-h-full max-w-full object-contain rounded-xl"
          />
          <button
            onClick={onClose}
            className="absolute top-3 right-3 w-9 h-9 bg-black/65 hover:bg-black/80 text-white rounded-full flex items-center justify-center transition"
            aria-label="Tutup"
          >
            <X className="w-5 h-5" />
          </button>
          {showStock && item.stock_count !== null && item.stock_count !== undefined && (
            <span className="absolute bottom-3 left-3 px-2.5 py-1 bg-black/75 text-white rounded-full text-xs font-bold">
              Sisa stok: {item.stock_count}
            </span>
          )}
        </div>

        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          <div>
            <h2 className="text-lg font-black text-stone-900 leading-tight">{item.name}</h2>
            <p className="text-base font-extrabold text-orange-600 mt-0.5">{formatRupiah(price)}</p>
            {item.description && (
              <p className="text-xs text-stone-500 mt-1 leading-relaxed">{item.description}</p>
            )}
          </div>

          {validationError && (
            <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{validationError}</span>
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
                        isMissing
                          ? "bg-red-600 text-white"
                          : "bg-amber-100 text-amber-800"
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
                  <p className="text-[11px] text-stone-500">
                    Centang jika ingin ditambahkan
                  </p>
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

        <div className="p-4 border-t border-stone-200 bg-stone-50 flex items-center gap-3 pb-safe">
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
              onClick={() => setQty((q) => Math.min(maxStock, q + 1))}
              className="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-stone-100 active:scale-95"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
          <button
            type="button"
            onClick={handleConfirm}
            className="flex-1 py-3.5 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-bold text-sm shadow-md active:scale-[0.98] transition"
          >
            {confirmLabel || "Tambah"} • {formatRupiah(price * qty)}
          </button>
        </div>
      </div>
    </div>
  );
}
