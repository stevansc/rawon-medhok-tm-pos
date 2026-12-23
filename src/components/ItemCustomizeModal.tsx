import React, { useState, useEffect } from "react";
import { Minus, Plus, X, Check } from "lucide-react";
import { MenuItem, OrderType, FALLBACK_IMAGE_URL } from "../types/pos";
import { formatRupiah, getChannelPrice } from "../utils/format";

interface ItemCustomizeModalProps {
  item: MenuItem | null;
  orderType: OrderType | string;
  onClose: () => void;
  onConfirm: (item: MenuItem, quantity: number, selectedAddons: string[], notes: string) => void;
}

export default function ItemCustomizeModal({
  item,
  orderType,
  onClose,
  onConfirm,
}: ItemCustomizeModalProps) {
  const [qty, setQty] = useState(1);
  const [selectedAddons, setSelectedAddons] = useState<string[]>([]);
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (item) {
      setQty(1);
      setNotes("");
      const addons = Array.isArray(item.addons) ? item.addons : [];
      // For temperature-like mutually exclusive options (dingin/hangat/panas), pick none or first cleanly; else default-check all
      const hasTemp = addons.some((a) => ["dingin", "hangat", "panas"].includes(a.toLowerCase()));
      setSelectedAddons(hasTemp ? [addons[0]] : [...addons]);
    }
  }, [item]);

  if (!item) return null;

  const price = getChannelPrice(item, orderType);
  const addons = Array.isArray(item.addons) ? item.addons : [];
  const maxStock = item.stock_count !== null && item.stock_count !== undefined ? item.stock_count : 999;

  const toggleAddon = (addon: string) => {
    const lower = addon.toLowerCase();
    const isTemp = ["dingin", "hangat", "panas"].includes(lower);
    if (isTemp) {
      setSelectedAddons((prev) => {
        const withoutTemp = prev.filter((a) => !["dingin", "hangat", "panas"].includes(a.toLowerCase()));
        return prev.includes(addon) ? withoutTemp : [...withoutTemp, addon];
      });
    } else {
      setSelectedAddons((prev) =>
        prev.includes(addon) ? prev.filter((a) => a !== addon) : [...prev, addon]
      );
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center">
      <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="relative h-40 bg-stone-200 shrink-0">
          <img
            src={item.image_url || FALLBACK_IMAGE_URL}
            alt={item.name}
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).src = FALLBACK_IMAGE_URL;
            }}
            className="w-full h-full object-cover"
          />
          <button
            onClick={onClose}
            className="absolute top-3 right-3 w-9 h-9 bg-black/60 text-white rounded-full flex items-center justify-center"
            aria-label="Tutup"
          >
            <X className="w-5 h-5" />
          </button>
          {item.stock_count !== null && item.stock_count !== undefined && (
            <span className="absolute bottom-3 left-3 px-2.5 py-1 bg-black/70 text-white rounded-full text-xs font-bold">
              Sisa stok: {item.stock_count}
            </span>
          )}
        </div>

        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          <div>
            <h2 className="text-lg font-black text-stone-900">{item.name}</h2>
            <p className="text-base font-extrabold text-orange-600 mt-0.5">{formatRupiah(price)}</p>
            {item.description && <p className="text-xs text-stone-500 mt-1">{item.description}</p>}
          </div>

          {addons.length > 0 && (
            <div>
              <p className="text-xs font-bold text-stone-500 uppercase tracking-wider mb-2">
                Pilihan / Pelengkap
              </p>
              <div className="flex flex-wrap gap-2">
                {addons.map((addon) => {
                  const active = selectedAddons.includes(addon);
                  return (
                    <button
                      key={addon}
                      type="button"
                      onClick={() => toggleAddon(addon)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold border-2 flex items-center gap-1.5 capitalize transition active:scale-95 ${
                        active
                          ? "bg-orange-50 border-orange-600 text-orange-700"
                          : "bg-white border-stone-200 text-stone-600"
                      }`}
                    >
                      {active && <Check className="w-3.5 h-3.5" />}
                      {addon}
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
            onClick={() => {
              onConfirm(item, qty, selectedAddons, notes);
              onClose();
            }}
            className="flex-1 py-3.5 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-bold text-sm shadow-md active:scale-[0.98] transition"
          >
            Tambah • {formatRupiah(price * qty)}
          </button>
        </div>
      </div>
    </div>
  );
}
