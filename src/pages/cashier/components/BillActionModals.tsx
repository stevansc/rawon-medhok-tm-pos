import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Order } from "../../../types/pos";
import { formatRupiah, getChannelLabel, getOrderFinalTotal } from "../../../utils/format";
import { useModalBackButton } from "../../../hooks/useModalBackButton";

interface MergeBillsModalProps {
  sourceOrder: Order | null;
  openOrders: Order[];
  onClose: () => void;
  onMerge: (targetOrderId: number) => void;
}

export function MergeBillsModal({
  sourceOrder,
  openOrders,
  onClose,
  onMerge,
}: MergeBillsModalProps) {
  useModalBackButton(Boolean(sourceOrder), onClose);
  if (!sourceOrder) return null;
  const targets = openOrders.filter((o) => o.id !== sourceOrder.id);

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center">
      <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl p-5 space-y-3 max-h-[80vh] overflow-y-auto pb-safe">
        <div className="flex items-center justify-between">
          <h3 className="font-black text-base">
            Gabung #{sourceOrder.daily_order_number || sourceOrder.id} ke...
          </h3>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-stone-100">
            <X className="w-5 h-5" />
          </button>
        </div>
        <p className="text-xs text-stone-500">
          Pilih tagihan aktif lain yang ingin digabung menjadi 1 struk:
        </p>
        {targets.length === 0 ? (
          <div className="py-8 text-center text-sm text-stone-400">
            Tidak ada tagihan aktif lain untuk digabung.
          </div>
        ) : (
          targets.map((target) => (
            <button
              key={target.id}
              onClick={() => onMerge(target.id)}
              className="w-full p-3.5 rounded-xl border border-stone-200 hover:border-indigo-500 bg-stone-50 flex items-center justify-between text-left"
            >
              <div>
                <div className="font-black text-sm">
                  Order #{target.daily_order_number || target.id}
                  {target.table_number > 0 ? ` • Meja ${target.table_number}` : ""}
                </div>
                <div className="text-xs text-stone-500">
                  {getChannelLabel(target.order_type)} • {target.customer_name || "Umum"}
                </div>
              </div>
              <span className="font-black text-sm text-stone-900">
                {formatRupiah(getOrderFinalTotal(target))}
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}

interface MoveTableModalProps {
  order: Order | null;
  onClose: () => void;
  onConfirm: (order: Order, newTable: number) => void;
}

export function MoveTableModal({ order, onClose, onConfirm }: MoveTableModalProps) {
  const [moveToTable, setMoveToTable] = useState("");
  useModalBackButton(Boolean(order), onClose);

  useEffect(() => {
    if (order) setMoveToTable(String(order.table_number || ""));
  }, [order]);

  if (!order) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center">
      <div className="bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl p-5 space-y-4 pb-safe">
        <div className="flex items-center justify-between">
          <h3 className="font-black text-base">
            Pindah Meja (Order #{order.daily_order_number || order.id})
          </h3>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-stone-100">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div>
          <label className="text-xs font-bold text-stone-500 uppercase">Nomor Meja Tujuan</label>
          <input
            type="number"
            min={1}
            value={moveToTable}
            onChange={(e) => setMoveToTable(e.target.value)}
            className="w-full mt-1 rounded-xl border-2 border-stone-300 px-4 py-3 text-xl font-black text-center outline-none focus:border-sky-500"
          />
        </div>
        <button
          onClick={() => onConfirm(order, parseInt(moveToTable, 10))}
          className="w-full py-3 bg-sky-600 hover:bg-sky-700 text-white rounded-xl font-bold text-sm"
        >
          Simpan Pindah Meja
        </button>
      </div>
    </div>
  );
}

interface CancelBillModalProps {
  order: Order | null;
  onClose: () => void;
  onConfirm: (order: Order, reason: string, restoreStock: boolean) => void;
}

export function CancelBillModal({ order, onClose, onConfirm }: CancelBillModalProps) {
  const [reason, setReason] = useState("");
  const [restoreStock, setRestoreStock] = useState(true);
  useModalBackButton(Boolean(order), onClose);

  useEffect(() => {
    if (order) {
      setReason("");
      setRestoreStock(true);
    }
  }, [order]);

  if (!order) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center">
      <div className="bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl p-5 space-y-4 pb-safe">
        <div className="flex items-center justify-between">
          <h3 className="font-black text-base text-red-700">
            Batalkan Bill #{order.daily_order_number || order.id}
          </h3>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-stone-100">
            <X className="w-5 h-5" />
          </button>
        </div>
        <input
          type="text"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Alasan pembatalan (wajib diisi)"
          className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm outline-none focus:border-red-500"
        />
        <label className="flex items-center justify-between p-3 bg-stone-50 rounded-xl border border-stone-200 cursor-pointer text-xs font-bold">
          <span>Kembalikan stok bahan baku?</span>
          <input
            type="checkbox"
            checked={restoreStock}
            onChange={(e) => setRestoreStock(e.target.checked)}
            className="w-4 h-4 accent-orange-600"
          />
        </label>
        <button
          onClick={() => onConfirm(order, reason.trim(), restoreStock)}
          disabled={!reason.trim()}
          className="w-full py-3 bg-red-600 disabled:opacity-50 text-white rounded-xl font-bold text-sm"
        >
          Batalkan Tagihan Sekarang
        </button>
      </div>
    </div>
  );
}
