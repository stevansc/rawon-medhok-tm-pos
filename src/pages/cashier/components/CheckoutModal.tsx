import React, { useState, useEffect, useMemo } from "react";
import { Banknote, CheckCircle2, CreditCard, QrCode, X } from "lucide-react";
import { Order, PaymentMethod } from "../../../types/pos";
import { formatRupiah, getChannelLabel, getOrderFinalTotal } from "../../../utils/format";
import { useModalBackButton } from "../../../hooks/useModalBackButton";

const CASH_PRESETS = [10000, 20000, 50000, 100000];

interface CheckoutModalProps {
  order: Order | null;
  isPaying: boolean;
  onClose: () => void;
  onPrintProformaBill: (order: Order) => void;
  onCompletePayment: (payload: {
    order: Order;
    paymentMethod: PaymentMethod;
    cashReceived: number;
    discountAmount: number;
    discountReason: string;
    printReceipt: boolean;
  }) => void;
}

export default function CheckoutModal({
  order,
  isPaying,
  onClose,
  onPrintProformaBill,
  onCompletePayment,
}: CheckoutModalProps) {
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("Tunai");
  const [cashInput, setCashInput] = useState("");
  const [discountEnabled, setDiscountEnabled] = useState(false);
  const [discountType, setDiscountType] = useState<"rp" | "pct">("rp");
  const [discountValue, setDiscountValue] = useState("");
  const [discountReason, setDiscountReason] = useState("");

  useModalBackButton(Boolean(order), onClose);

  useEffect(() => {
    if (!order) return;
    const ot = (order.order_type || "").toLowerCase();
    if (ot === "gofood") setPaymentMethod("GoFood");
    else if (ot === "grabfood") setPaymentMethod("GrabFood");
    else if (ot === "shopeefood") setPaymentMethod("ShopeeFood");
    else setPaymentMethod("Tunai");
    setCashInput(String(Math.round(getOrderFinalTotal(order))));
    setDiscountEnabled(false);
    setDiscountType("rp");
    setDiscountValue("");
    setDiscountReason("");
  }, [order]);

  const computedDiscount = useMemo(() => {
    if (!order || !discountEnabled) return 0;
    const raw = parseFloat(discountValue) || 0;
    if (raw <= 0) return 0;
    if (discountType === "pct") {
      return Math.min(order.total_amount, Math.round((order.total_amount * Math.min(100, raw)) / 100));
    }
    return Math.min(order.total_amount, Math.round(raw));
  }, [order, discountEnabled, discountType, discountValue]);

  if (!order) return null;

  const finalCheckoutTotal = Math.max(0, Number(order.total_amount || 0) - computedDiscount);
  const parsedCashReceived = parseFloat(cashInput) || 0;
  const cashChange = Math.max(0, parsedCashReceived - finalCheckoutTotal);
  const isCashShort = paymentMethod === "Tunai" && parsedCashReceived < finalCheckoutTotal;

  const submit = (printReceipt: boolean) => {
    onCompletePayment({
      order,
      paymentMethod,
      cashReceived: parsedCashReceived,
      discountAmount: computedDiscount,
      discountReason: discountReason.trim(),
      printReceipt,
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center">
      <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between bg-emerald-50">
          <div>
            <h2 className="font-black text-base text-emerald-950">
              Pembayaran Order #{order.daily_order_number || order.id}
            </h2>
            <p className="text-xs text-emerald-700">
              {getChannelLabel(order.order_type)}
              {order.table_number > 0 ? ` • Meja ${order.table_number}` : ""}
            </p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-emerald-100">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Total Display */}
          <div className="bg-stone-900 text-white rounded-2xl p-4 text-center">
            <div className="text-xs text-stone-400 uppercase font-bold">Total yang Harus Dibayar</div>
            <div className="text-3xl font-black text-emerald-400 mt-1">
              {formatRupiah(finalCheckoutTotal)}
            </div>
            {computedDiscount > 0 && (
              <div className="text-xs text-amber-300 mt-1">
                Hemat {formatRupiah(computedDiscount)} dari {formatRupiah(order.total_amount)}
              </div>
            )}
          </div>

          {/* Payment Method */}
          <div className="space-y-3">
            <div>
              <p className="text-xs font-bold text-stone-500 uppercase tracking-wider mb-2">
                Pembayaran di Kasir
              </p>
              <div className="grid grid-cols-3 gap-2">
                {([
                  { id: "Tunai", icon: Banknote },
                  { id: "QRIS", icon: QrCode },
                  { id: "Transfer Bank", icon: CreditCard },
                ] as const).map((m) => {
                  const Icon = m.icon;
                  const active = paymentMethod === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPaymentMethod(m.id)}
                      className={`p-3 rounded-xl border-2 flex flex-col items-center gap-1 text-xs font-bold transition ${
                        active
                          ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                          : "border-stone-200 text-stone-600"
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                      {m.id === "Transfer Bank" ? "Transfer" : m.id}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="text-xs font-bold text-stone-500 uppercase tracking-wider mb-2">
                Online Delivery (Platform)
              </p>
              <div className="grid grid-cols-3 gap-2">
                {([
                  { id: "GoFood", activeCls: "border-emerald-600 bg-emerald-50 text-emerald-800" },
                  { id: "GrabFood", activeCls: "border-green-600 bg-green-50 text-green-800" },
                  { id: "ShopeeFood", activeCls: "border-orange-600 bg-orange-50 text-orange-800" },
                ] as const).map((m) => {
                  const active = paymentMethod === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPaymentMethod(m.id)}
                      className={`py-2.5 px-2 rounded-xl border-2 text-xs font-black transition ${
                        active ? m.activeCls : "border-stone-200 text-stone-600"
                      }`}
                    >
                      {m.id}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Cash Quick Denomination Calculator */}
          {paymentMethod === "Tunai" && (
            <div className="space-y-2.5">
              <p className="text-xs font-bold text-stone-500 uppercase tracking-wider">
                Uang Diterima (Rp)
              </p>
              <input
                type="number"
                min={0}
                value={cashInput}
                onChange={(e) => setCashInput(e.target.value)}
                className="w-full rounded-xl border-2 border-stone-300 px-4 py-3 text-xl font-black text-right outline-none focus:border-emerald-500"
              />
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => setCashInput(String(Math.round(finalCheckoutTotal)))}
                  className="py-2 rounded-lg bg-emerald-100 text-emerald-800 text-xs font-bold"
                >
                  Uang Pas
                </button>
                {CASH_PRESETS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setCashInput(String(amt))}
                    className="py-2 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-bold"
                  >
                    {amt / 1000}rb
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setCashInput(String((parseFloat(cashInput) || 0) + 5000))}
                  className="py-2 rounded-lg bg-amber-100 text-amber-800 text-xs font-bold"
                >
                  +5rb
                </button>
              </div>

              <div
                className={`p-3 rounded-xl flex items-center justify-between ${
                  parsedCashReceived >= finalCheckoutTotal
                    ? "bg-emerald-50 border border-emerald-200 text-emerald-900"
                    : "bg-red-50 border border-red-200 text-red-700"
                }`}
              >
                <span className="text-xs font-bold uppercase">
                  {parsedCashReceived >= finalCheckoutTotal ? "Kembalian" : "Kurang"}
                </span>
                <span className="text-xl font-black">
                  {formatRupiah(
                    parsedCashReceived >= finalCheckoutTotal
                      ? cashChange
                      : finalCheckoutTotal - parsedCashReceived
                  )}
                </span>
              </div>
            </div>
          )}

          {/* Optional Discount */}
          <div className="border-t border-stone-200 pt-3">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-xs font-bold text-stone-600 uppercase">Tambah Diskon?</span>
              <input
                type="checkbox"
                checked={discountEnabled}
                onChange={(e) => setDiscountEnabled(e.target.checked)}
                className="w-4 h-4 accent-orange-600"
              />
            </label>
            {discountEnabled && (
              <div className="mt-2.5 space-y-2">
                <div className="flex gap-2">
                  <select
                    value={discountType}
                    onChange={(e) => setDiscountType(e.target.value as "rp" | "pct")}
                    className="rounded-xl border border-stone-300 px-3 py-2 text-sm font-bold bg-stone-50"
                  >
                    <option value="rp">Rp</option>
                    <option value="pct">%</option>
                  </select>
                  <input
                    type="number"
                    min={0}
                    value={discountValue}
                    onChange={(e) => setDiscountValue(e.target.value)}
                    placeholder={discountType === "rp" ? "Contoh: 5000" : "Contoh: 10"}
                    className="flex-1 rounded-xl border border-stone-300 px-3 py-2 text-sm font-bold outline-none focus:border-orange-500"
                  />
                </div>
                <input
                  type="text"
                  value={discountReason}
                  onChange={(e) => setDiscountReason(e.target.value)}
                  placeholder="Alasan diskon (wajib diisi)"
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-xs outline-none focus:border-orange-500"
                />
              </div>
            )}
          </div>
        </div>

        <div className="p-4 border-t border-stone-200 bg-stone-50 space-y-2 pb-safe">
          <button
            disabled={isPaying || isCashShort}
            onClick={() => submit(true)}
            className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl font-black text-sm flex items-center justify-center gap-2"
          >
            <CheckCircle2 className="w-5 h-5" />
            {isPaying ? "Memproses..." : "Bayar & Cetak Struk"}
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button
              disabled={isPaying}
              onClick={() => onPrintProformaBill(order)}
              className="py-2.5 bg-white border border-amber-300 text-amber-800 rounded-xl text-xs font-bold"
            >
              Cetak Tagihan Dulu
            </button>
            <button
              disabled={isPaying || isCashShort}
              onClick={() => submit(false)}
              className="py-2.5 bg-stone-900 disabled:opacity-50 text-white rounded-xl text-xs font-bold"
            >
              Bayar Tanpa Cetak
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
