import React, { useState, useEffect, useCallback } from "react";
import { ChevronDown, ChevronUp, ShieldAlert, Wallet, Receipt, Trash2 } from "lucide-react";
import { supabase } from "../../../lib/supabase";
import { ORDER_SELECT } from "../../../hooks/useRealtimeOrders";
import { CashShift, Order, OrderEvent, OrderItem } from "../../../types/pos";
import {
  formatBranchName,
  formatDateTimeWIB,
  formatRupiah,
  getChannelBadgeClass,
  getChannelLabel,
  getEventLabel,
  getOrderFinalTotal,
  getPaymentLabel,
  getStatusLabel,
  sortOrderItemsByMenu,
} from "../../../utils/format";
import VoidRefundModal from "../../../components/VoidRefundModal";
import { useToast } from "../../../components/ToastProvider";
import { extractErrorMessage } from "../../../utils/stock";

interface TransactionsTabProps {
  branchFilter: string;
  startDate: string;
  endDate: string;
  recentEvents: OrderEvent[];
  onRefreshAnalytics: () => void;
}

export default function TransactionsTab({
  branchFilter,
  startDate,
  endDate,
  recentEvents,
  onRefreshAnalytics,
}: TransactionsTabProps) {
  const { showToast } = useToast();
  const [subTab, setSubTab] = useState<"orders" | "audit" | "shifts">("orders");
  const [orders, setOrders] = useState<Order[]>([]);
  const [shifts, setShifts] = useState<CashShift[]>([]);
  const [loading, setLoading] = useState(false);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [voidItem, setVoidItem] = useState<{ item: OrderItem; isPaid: boolean } | null>(null);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const startUtc = new Date(`${startDate}T00:00:00+07:00`).toISOString().replace("Z", "");
      const endUtc = new Date(`${endDate}T23:59:59+07:00`).toISOString().replace("Z", "");
      let q = supabase
        .from("orders")
        .select(ORDER_SELECT)
        .neq("status", "merged")
        .gte("created_at", startUtc)
        .lte("created_at", endUtc)
        .order("created_at", { ascending: false })
        .limit(200);
      if (branchFilter !== "all") {
        q = q.eq("branch_name", branchFilter);
      }
      const { data, error } = await q;
      if (error) throw error;
      setOrders((data || []) as unknown as Order[]);
    } catch (err) {
      showToast(extractErrorMessage(err, "Gagal memuat transaksi"), "error");
    } finally {
      setLoading(false);
    }
  }, [branchFilter, startDate, endDate, showToast]);

  const loadShifts = useCallback(async () => {
    let q = supabase
      .from("cash_shifts")
      .select("*")
      .order("opened_at", { ascending: false })
      .limit(50);
    if (branchFilter !== "all") {
      q = q.eq("branch_name", branchFilter);
    }
    const { data } = await q;
    setShifts((data || []) as CashShift[]);
  }, [branchFilter]);

  useEffect(() => {
    if (subTab === "orders") loadOrders();
    if (subTab === "shifts") loadShifts();
  }, [subTab, loadOrders, loadShifts]);

  const handleConfirmVoidRefund = async (
    orderItemId: number,
    qty: number,
    reason: string,
    restoreStock: boolean
  ) => {
    const { error } = await supabase.rpc("void_or_refund_order_item", {
      p_order_item_id: orderItemId,
      p_qty: qty,
      p_reason: reason,
      p_restore_stock: restoreStock,
    });
    if (error) {
      showToast(error.message, "error");
      throw error;
    }
    showToast("Perubahan transaksi & audit berhasil disimpan!", "success");
    loadOrders();
    onRefreshAnalytics();
  };

  return (
    <div className="space-y-4">
      <div className="flex gap-2 overflow-x-auto no-scrollbar">
        {[
          { id: "orders", label: "Daftar Transaksi", icon: Receipt },
          { id: "audit", label: `Log Audit (${recentEvents.length})`, icon: ShieldAlert },
          { id: "shifts", label: "Rekap Shift Kasir", icon: Wallet },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id as typeof subTab)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 whitespace-nowrap ${
                subTab === t.id
                  ? "bg-stone-900 text-white border-stone-900"
                  : "bg-white text-stone-600 border-stone-200"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {subTab === "orders" && (
        <div className="space-y-2.5">
          {loading ? (
            <div className="py-12 text-center text-sm text-stone-400">Memuat transaksi...</div>
          ) : orders.length === 0 ? (
            <div className="bg-white rounded-2xl border border-stone-200 py-12 text-center text-sm text-stone-400">
              Tidak ada transaksi pada periode ini.
            </div>
          ) : (
            orders.map((o) => {
              const expanded = expandedId === o.id;
              const isPaid = ["completed", "discounted"].includes(o.status);
              return (
                <div key={o.id} className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-xs">
                  <button
                    onClick={() => setExpandedId(expanded ? null : o.id)}
                    className="w-full p-3.5 flex items-center justify-between gap-2 text-left"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-black text-sm text-stone-900">
                          #{o.daily_order_number || o.id}
                        </span>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${getChannelBadgeClass(o.order_type)}`}>
                          {getChannelLabel(o.order_type)}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            isPaid ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"
                          }`}
                        >
                          {isPaid ? getPaymentLabel(o.payment_method) : getStatusLabel(o.status)}
                        </span>
                        {Number(o.refund_amount || 0) > 0 && (
                          <span className="px-2 py-0.5 rounded bg-red-100 text-red-700 text-[10px] font-bold">
                            Refund -{formatRupiah(o.refund_amount)}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-stone-500 mt-0.5">
                        {formatBranchName(o.branch_name)} • {formatDateTimeWIB(o.created_at)}
                        {o.cashier_name ? ` • Kasir: ${o.cashier_name}` : ""}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-black text-sm text-stone-900">
                        {formatRupiah(getOrderFinalTotal(o))}
                      </span>
                      {expanded ? <ChevronUp className="w-4 h-4 text-stone-400" /> : <ChevronDown className="w-4 h-4 text-stone-400" />}
                    </div>
                  </button>

                  {expanded && (
                    <div className="px-3.5 pb-3.5 pt-2 border-t border-stone-100 bg-stone-50 space-y-2">
                      {sortOrderItemsByMenu(o.items || []).map((it) => {
                        const isVoided = ["voided", "declined"].includes(it.status || "");
                        const rem = Math.max(0, it.quantity - (it.refunded_qty || 0));
                        return (
                          <div key={it.id} className="flex items-center justify-between gap-2 text-xs py-1">
                            <div className="min-w-0">
                              <span className={`font-bold ${isVoided ? "line-through text-red-600" : "text-stone-800"}`}>
                                {it.quantity}x {it.menu_item?.name || "Menu"}
                              </span>
                              {it.special_notes && (
                                <span className="text-stone-500 ml-1">({it.special_notes})</span>
                              )}
                              {it.void_reason && (
                                <div className="text-[10px] text-red-600 font-semibold">
                                  Alasan: {it.void_reason} • oleh {it.voided_by || "-"}
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-semibold">
                                {formatRupiah(Number(it.unit_price || 0) * it.quantity)}
                              </span>
                              {!isVoided && rem > 0 && (
                                <button
                                  onClick={() => setVoidItem({ item: it, isPaid })}
                                  className="p-1 text-red-600 hover:bg-red-100 rounded"
                                  title={isPaid ? "Refund item" : "Batalkan item"}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                      {o.discount_amount > 0 && (
                        <div className="text-xs text-emerald-700 font-bold pt-1 border-t border-stone-200">
                          Diskon: -{formatRupiah(o.discount_amount)} ({o.discount_reason || "-"})
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {subTab === "audit" && (
        <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-xs">
          {recentEvents.length === 0 ? (
            <div className="py-12 text-center text-sm text-stone-400">
              Belum ada aktivitas void, refund, diskon, atau gabung bill.
            </div>
          ) : (
            <div className="divide-y divide-stone-100">
              {recentEvents.map((ev) => {
                const isDanger = ev.event_type === "item_voided" || ev.event_type === "item_refunded";
                return (
                  <div key={ev.id} className="p-3.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            isDanger
                              ? "bg-red-100 text-red-700"
                              : ev.event_type === "discount_applied"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-indigo-100 text-indigo-700"
                          }`}
                        >
                          {getEventLabel(ev.event_type)}
                        </span>
                        <span className="font-bold text-xs text-stone-900">
                          Order #{ev.daily_order_number || ev.order_id}
                        </span>
                        <span className="text-[11px] text-stone-400">
                          {formatBranchName(ev.branch_name)}
                        </span>
                      </div>
                      <p className="text-xs text-stone-700 mt-1">
                        {ev.details && typeof ev.details === "object" && "menu_name" in ev.details
                          ? `${String(ev.details.qty || "")}x ${String(ev.details.menu_name)} — `
                          : ""}
                        <strong>{ev.reason || "-"}</strong>
                      </p>
                      <p className="text-[10px] text-stone-400 mt-0.5">
                        Oleh: <strong>{ev.actor_username}</strong> ({ev.actor_role}) • {formatDateTimeWIB(ev.created_at)}
                      </p>
                    </div>
                    {Number(ev.amount_delta || 0) !== 0 && (
                      <span className={`font-black text-xs shrink-0 ${Number(ev.amount_delta) < 0 ? "text-red-600" : "text-emerald-700"}`}>
                        {formatRupiah(ev.amount_delta)}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {subTab === "shifts" && (
        <div className="space-y-2.5">
          {shifts.length === 0 ? (
            <div className="bg-white rounded-2xl border border-stone-200 py-12 text-center text-sm text-stone-400">
              Belum ada riwayat shift kasir.
            </div>
          ) : (
            shifts.map((s) => (
              <div key={s.id} className="bg-white rounded-2xl border border-stone-200 p-4 shadow-xs space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-black text-sm text-stone-900">
                        {formatBranchName(s.branch_name)}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          s.status === "open"
                            ? "bg-emerald-100 text-emerald-700"
                            : "bg-stone-100 text-stone-600"
                        }`}
                      >
                        {s.status === "open" ? "Aktif" : "Ditutup"}
                      </span>
                    </div>
                    <p className="text-[11px] text-stone-500">
                      Kasir: <strong>{s.cashier_name}</strong> • Buka {formatDateTimeWIB(s.opened_at)}
                      {s.closed_at ? ` s/d ${formatDateTimeWIB(s.closed_at)}` : ""}
                    </p>
                  </div>
                  {s.status === "closed" && (
                    <span
                      className={`px-2.5 py-1 rounded-lg text-xs font-black ${
                        Number(s.cash_difference) === 0
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-amber-50 text-amber-800"
                      }`}
                    >
                      Selisih: {Number(s.cash_difference) >= 0 ? "+" : ""}
                      {formatRupiah(s.cash_difference)}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2 border-t border-stone-100 text-xs">
                  <div>
                    <span className="text-stone-400 block">Modal Awal</span>
                    <span className="font-bold">{formatRupiah(s.opening_cash)}</span>
                  </div>
                  <div>
                    <span className="text-stone-400 block">Tunai</span>
                    <span className="font-bold">{formatRupiah(s.total_cash_sales)}</span>
                  </div>
                  <div>
                    <span className="text-stone-400 block">QRIS / Transfer</span>
                    <span className="font-bold">
                      {formatRupiah(Number(s.total_qris_sales || 0) + Number(s.total_transfer_sales || 0))}
                    </span>
                  </div>
                  <div>
                    <span className="text-stone-400 block">Online Delivery</span>
                    <span className="font-bold text-orange-700">{formatRupiah(s.total_online_sales || 0)}</span>
                  </div>
                  <div>
                    <span className="text-stone-400 block">Kas Fisik / Est.</span>
                    <span className="font-bold">
                      {s.status === "closed"
                        ? `${formatRupiah(s.actual_cash)} / ${formatRupiah(s.expected_cash)}`
                        : "Berjalan"}
                    </span>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      <VoidRefundModal
        item={voidItem?.item || null}
        isPaid={Boolean(voidItem?.isPaid)}
        onClose={() => setVoidItem(null)}
        onConfirm={handleConfirmVoidRefund}
      />
    </div>
  );
}
