import React, { useState, useEffect } from "react";
import { X, AlertTriangle, Minus, Plus } from "lucide-react";
import { OrderItem } from "../types/pos";
import { formatRupiah } from "../utils/format";

interface VoidRefundModalProps {
  item: OrderItem | null;
  isPaid: boolean;
  onClose: () => void;
  onConfirm: (orderItemId: number, qty: number, reason: string, restoreStock: boolean) => Promise<void>;
}

const QUICK_REASONS = [
  "Stok habis",
  "Pelanggan batal",
  "Salah input pesanan",
  "Pesanan tertukar",
  "Komplain pelanggan",
];

export default function VoidRefundModal({
  item,
  isPaid,
  onClose,
  onConfirm,
}: VoidRefundModalProps) {
  const [qty, setQty] = useState(1);
  const [reason, setReason] = useState("");
  const [restoreStock, setRestoreStock] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const remaining = item ? Math.max(0, item.quantity - (item.refunded_qty || 0)) : 0;

  useEffect(() => {
    if (item) {
      setQty(remaining > 0 ? 1 : 0);
      setReason("");
      setRestoreStock(true);
    }
  }, [item, remaining]);

  if (!item) return null;

  const estAmount = qty * Number(item.unit_price || 0);

  const handleSubmit = async () => {
    if (!reason.trim()) return;
    setSubmitting(true);
    try {
      await onConfirm(item.id, qty, reason.trim(), restoreStock);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center">
      <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200 bg-red-50">
          <div className="flex items-center gap-2 text-red-700">
            <AlertTriangle className="w-5 h-5" />
            <h2 className="font-black text-base">
              {isPaid ? "Refund Item (Sudah Dibayar)" : "Batalkan Item"}
            </h2>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-red-100 text-red-700">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 pb-safe">
          <div className="p-3 bg-stone-50 rounded-xl border border-stone-200">
            <div className="font-bold text-stone-900">{item.menu_item?.name || "Item"}</div>
            <div className="text-xs text-stone-500 mt-0.5">
              Harga satuan: {formatRupiah(item.unit_price)} • Sisa aktif: {remaining} porsi
            </div>
          </div>

          <div>
            <p className="text-xs font-bold text-stone-500 uppercase tracking-wider mb-1.5">
              Jumlah yang di-{isPaid ? "refund" : "batalkan"}
            </p>
            <div className="flex items-center justify-between bg-stone-50 border border-stone-200 rounded-xl p-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                  className="w-10 h-10 bg-white border border-stone-300 rounded-lg flex items-center justify-center"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="w-10 text-center font-black text-lg">{qty}</span>
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.min(remaining, q + 1))}
                  className="w-10 h-10 bg-white border border-stone-300 rounded-lg flex items-center justify-center"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
              <div className="text-right pr-2">
                <div className="text-[10px] font-bold text-stone-400 uppercase">Nilai</div>
                <div className="font-black text-red-600">{formatRupiah(estAmount)}</div>
              </div>
            </div>
          </div>

          <div>
            <p className="text-xs font-bold text-stone-500 uppercase tracking-wider mb-1.5">
              Alasan (Wajib untuk catatan Admin)
            </p>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {QUICK_REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setReason(r)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                    reason === r
                      ? "bg-red-600 text-white border-red-600"
                      : "bg-stone-50 text-stone-600 border-stone-200"
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Tulis alasan pembatalan / refund..."
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm outline-none focus:border-red-500"
            />
          </div>

          <label className="flex items-center justify-between p-3 bg-stone-50 rounded-xl border border-stone-200 cursor-pointer">
            <div>
              <div className="text-sm font-bold">Kembalikan stok bahan baku?</div>
              <div className="text-[11px] text-stone-500">
                Matikan jika makanan sudah terlanjur dimasak / terbuang.
              </div>
            </div>
            <input
              type="checkbox"
              checked={restoreStock}
              onChange={(e) => setRestoreStock(e.target.checked)}
              className="w-5 h-5 accent-orange-600"
            />
          </label>

          <button
            type="button"
            disabled={submitting || !reason.trim() || qty <= 0}
            onClick={handleSubmit}
            className="w-full py-3.5 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white rounded-xl font-bold text-sm active:scale-[0.98] transition"
          >
            {submitting
              ? "Memproses..."
              : isPaid
              ? `Proses Refund ${formatRupiah(estAmount)}`
              : `Batalkan Item (${qty}x)`}
          </button>
        </div>
      </div>
    </div>
  );
}
