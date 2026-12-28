import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  ChefHat,
  PlusCircle,
  Printer,
  LogOut,
  RefreshCw,
  Check,
  Clock,
  Wifi,
  WifiOff,
  Trash2,
  Plus,
} from "lucide-react";
import { supabase } from "../../lib/supabase";
import { Branch, MenuItem, Order, OrderItem, OrderType, ServiceMode } from "../../types/pos";
import { useAuth, saveLastPortal } from "../../hooks/useAuth";
import { useRealtimeOrders } from "../../hooks/useRealtimeOrders";
import { usePrinter } from "../../hooks/usePrinter";
import { extractErrorMessage } from "../../utils/stock";
import {
  formatBranchName,
  getChannelBadgeClass,
  getChannelLabel,
  getStatusLabel,
  getTimeElapsedID,
  sortOrderItemsByMenu,
} from "../../utils/format";
import { printKitchenTicket } from "../../services/printer";
import LoginScreen from "../../components/LoginScreen";
import PrinterStatusBar from "../../components/PrinterStatusBar";
import OrderEntryPanel from "../../components/OrderEntryPanel";
import VoidRefundModal from "../../components/VoidRefundModal";
import { useToast } from "../../components/ToastProvider";

interface EmployeePageProps {
  branchParam?: string;
}

export default function EmployeePage({ branchParam }: EmployeePageProps) {
  const lockedBranch = branchParam || "GAYUNG_SARI";
  const auth = useAuth(["employee", "cashier", "admin"], branchParam);
  const printer = usePrinter();
  const { showToast } = useToast();

  const [branches, setBranches] = useState<Branch[]>([]);
  const [selectedBranch, setSelectedBranch] = useState(lockedBranch);
  const activeBranch = auth.user?.role === "admin" ? selectedBranch : auth.user?.branch_name || selectedBranch;

  const [activeTab, setActiveTab] = useState<"queue" | "order">("queue");
  const [statusFilter, setStatusFilter] = useState<"cooking" | "on_table" | "completed">("cooking");
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [targetOrderForAdd, setTargetOrderForAdd] = useState<Order | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [voidItem, setVoidItem] = useState<OrderItem | null>(null);
  const [checkedItemIds, setCheckedItemIds] = useState<Record<number, boolean>>({});

  const toggleItemChecked = (itemId: number) => {
    setCheckedItemIds((prev) => ({ ...prev, [itemId]: !prev[itemId] }));
  };

  useEffect(() => {
    if (auth.user) {
      saveLastPortal(`/employee/${activeBranch}`);
    }
  }, [auth.user, activeBranch]);

  useEffect(() => {
    supabase
      .from("branches")
      .select("name, tax_rate, color_theme")
      .order("name", { ascending: true })
      .then(({ data }) => {
        const list = (data || []) as Branch[];
        setBranches(list);
        if (!branchParam && auth.user?.role === "admin" && list.length > 0) {
          const pref = list.find((b) => b.name === "GAYUNG_SARI") || list[0];
          setSelectedBranch(pref.name);
        }
      });
  }, [branchParam, auth.user?.role]);

  const loadMenu = useCallback(async () => {
    if (!auth.isAuthenticated || !activeBranch) return;
    const { data, error } = await supabase.rpc("get_branch_menu_staff", {
      p_branch_name: activeBranch,
    });
    if (!error && data) {
      setMenuItems(data as MenuItem[]);
    }
  }, [auth.isAuthenticated, activeBranch]);

  useEffect(() => {
    loadMenu();
  }, [loadMenu]);

  const { orders, isLoading, isConnected, refresh } = useRealtimeOrders({
    branchName: activeBranch,
    enabled: auth.isAuthenticated,
    enableSound: true,
    onNewKitchenBatch: async (order, unprintedItems, isAddition) => {
      showToast(
        isAddition
          ? `Tambahan baru Meja ${order.table_number || getChannelLabel(order.order_type)}!`
          : `Pesanan masuk #${order.daily_order_number || order.id}!`,
        "info"
      );
      if (printer.settings.autoPrintKitchen) {
        try {
          await printKitchenTicket(order, unprintedItems, isAddition);
          const batchNum = Math.max(...unprintedItems.map((i) => i.batch_number || 1));
          await supabase.rpc("mark_kitchen_printed", {
            p_order_id: order.id,
            p_batch_number: batchNum,
          });
        } catch (err) {
          console.error("Auto-print tiket dapur gagal:", err);
        }
      }
    },
  });

  const openOrders = useMemo(
    () => orders.filter((o) => ["cooking", "on_table"].includes(o.status)),
    [orders]
  );

  const cookingCount = useMemo(
    () => orders.filter((o) => o.status === "cooking").length,
    [orders]
  );

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (statusFilter === "completed") return ["completed", "discounted"].includes(o.status);
      return o.status === statusFilter;
    });
  }, [orders, statusFilter]);

  const handleMarkServed = async (order: Order) => {
    const { error } = await supabase
      .from("orders")
      .update({
        status: "on_table",
        served_at: new Date().toISOString().replace("Z", ""),
      })
      .eq("id", order.id);

    if (error) {
      showToast(error.message, "error");
      return;
    }
    showToast(`Order #${order.daily_order_number || order.id} sudah disajikan!`, "success");
    refresh();
  };

  const handlePrintTicket = async (order: Order) => {
    try {
      const unprinted = (order.items || []).filter(
        (it) => !it.kitchen_printed && !["voided", "declined"].includes(it.status || "")
      );
      const isAdd = unprinted.length > 0 && unprinted.some((it) => it.batch_number > 1);
      await printKitchenTicket(order, unprinted.length > 0 ? unprinted : order.items, isAdd);
      await supabase.rpc("mark_kitchen_printed", { p_order_id: order.id });
      showToast("Tiket dapur dikirim ke printer!", "success");
      refresh();
    } catch (err) {
      showToast(extractErrorMessage(err, "Gagal mencetak tiket"), "error");
    }
  };

  const handleOrderSubmit = async (payload: {
    orderType: OrderType;
    serviceMode: ServiceMode;
    tableNumber: number;
    customerName: string;
    notes: string;
    targetOrderId: number | null;
    payImmediately: boolean;
    items: Array<{ menu_item_id: number; quantity: number; special_notes: string }>;
  }) => {
    setIsSubmitting(true);
    try {
      const { data, error } = await supabase.rpc("create_or_append_order", {
        p_branch_name: activeBranch,
        p_order_type: payload.orderType,
        p_service_mode: "table",
        p_table_number: payload.tableNumber,
        p_customer_name: payload.customerName,
        p_phone_number: "",
        p_items: payload.items,
        p_target_order_id: payload.targetOrderId,
        p_merge_open_table: true,
        p_notes: payload.notes || null,
      });
      if (error) throw error;
      const res = data as { daily_order_number: number; appended: boolean };
      setTargetOrderForAdd(null);
      setActiveTab("queue");
      setStatusFilter("cooking");
      await Promise.all([refresh(), loadMenu()]);
      showToast(
        res.appended
          ? `Tambahan masuk ke Order #${res.daily_order_number}!`
          : `Pesanan #${res.daily_order_number} dikirim ke dapur!`,
        "success"
      );
      return true;
    } catch (err) {
      const msg = extractErrorMessage(err, "Gagal mengirim pesanan");
      showToast(msg, "error");
      await loadMenu();
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmVoid = async (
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
    showToast("Item dibatalkan & stok diperbarui", "success");
    await Promise.all([refresh(), loadMenu()]);
  };

  if (auth.isInitializing) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-50">
        <div className="w-9 h-9 border-4 border-stone-200 border-t-orange-600 rounded-full animate-spin" />
      </div>
    );
  }

  if (!auth.isAuthenticated) {
    const branchLabel = formatBranchName(branchParam || selectedBranch);
    return (
      <LoginScreen
        title={`Dapur ${branchLabel}`}
        subtitle={`Antrean Masak & Catat Pesanan • ${branchLabel}`}
        installAppName={`Dapur ${branchLabel}`}
        icon={<ChefHat className="w-8 h-8 text-white" />}
        accentClass="bg-orange-600"
        isLoggingIn={auth.isLoggingIn}
        error={auth.loginError}
        onLogin={auth.login}
        wrongRoleMessage={
          auth.wrongBranchMessage ||
          (auth.isWrongRole ? "Akun Anda tidak memiliki akses ke aplikasi Dapur." : null)
        }
        onLogoutWrongRole={auth.logout}
      />
    );
  }

  return (
    <div className="h-screen flex flex-col bg-stone-50 overflow-hidden">
      {/* Header */}
      <header className="bg-stone-900 text-white px-3.5 py-2.5 flex items-center justify-between gap-2 shrink-0 border-b-2 border-orange-600">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="font-black text-sm leading-tight truncate">Dapur & Karyawan</h1>
            <span
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                isConnected ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/20 text-amber-300"
              }`}
            >
              {isConnected ? <Wifi className="w-2.5 h-2.5" /> : <WifiOff className="w-2.5 h-2.5" />}
              {isConnected ? "Live" : "..."}
            </span>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-stone-400">
            {auth.user?.role === "admin" ? (
              <select
                value={selectedBranch}
                onChange={(e) => setSelectedBranch(e.target.value)}
                className="bg-transparent text-stone-200 font-semibold outline-none cursor-pointer"
              >
                {branches.map((b) => (
                  <option key={b.name} value={b.name} className="text-stone-900">
                    {formatBranchName(b.name)}
                  </option>
                ))}
              </select>
            ) : (
              <span>{formatBranchName(activeBranch)}</span>
            )}
            <span>•</span>
            <span className="truncate">{auth.user?.username}</span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <PrinterStatusBar showAutoKitchenToggle />
          <button
            onClick={refresh}
            className="p-2 bg-stone-800 hover:bg-stone-700 rounded-lg text-stone-300"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? "animate-spin" : ""}`} />
          </button>
          <button
            onClick={auth.logout}
            className="p-2 bg-red-600/20 hover:bg-red-600/30 rounded-lg text-red-300"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      <main className="flex-1 min-h-0 overflow-hidden">
        {activeTab === "queue" ? (
          <div className="h-full flex flex-col">
            <div className="bg-white border-b border-stone-200 p-3 shrink-0">
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { id: "cooking", label: `Dimasak (${cookingCount})` },
                  { id: "on_table", label: "Di Meja" },
                  { id: "completed", label: "Selesai" },
                ].map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setStatusFilter(f.id as typeof statusFilter)}
                    className={`py-2 rounded-xl text-xs font-bold border transition ${
                      statusFilter === f.id
                        ? "bg-orange-600 text-white border-orange-600"
                        : "bg-stone-50 text-stone-600 border-stone-200"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 pb-24">
              {filteredOrders.length === 0 ? (
                <div className="text-center py-16 text-stone-400 space-y-2">
                  <ChefHat className="w-10 h-10 mx-auto opacity-40" />
                  <p className="text-sm font-medium">Tidak ada antrean {getStatusLabel(statusFilter).toLowerCase()}.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {filteredOrders.map((order) => {
                    const activeItems = (order.items || []).filter(
                      (it) => !["voided", "declined"].includes(it.status || "")
                    );
                    const hasUnprintedAddition = activeItems.some(
                      (it) => !it.kitchen_printed && it.batch_number > 1
                    );
                    const createdMs = new Date(
                      order.created_at.endsWith("Z")
                        ? order.created_at
                        : order.created_at.replace(" ", "T") + "Z"
                    ).getTime();
                    const waitMin = Math.max(0, Math.floor((Date.now() - createdMs) / 60000));
                    const urgencyHeader =
                      order.status !== "cooking"
                        ? "bg-stone-50 border-stone-200"
                        : waitMin >= 20
                        ? "bg-red-50 border-red-300"
                        : waitMin >= 10
                        ? "bg-amber-50 border-amber-300"
                        : "bg-emerald-50 border-emerald-200";
                    const urgencyBorder =
                      hasUnprintedAddition
                        ? "border-amber-500 ring-2 ring-amber-400/30"
                        : order.status === "cooking"
                        ? waitMin >= 20
                          ? "border-red-400"
                          : waitMin >= 10
                          ? "border-amber-400"
                          : "border-emerald-300"
                        : "border-stone-200";

                    return (
                      <div
                        key={order.id}
                        className={`bg-white rounded-2xl border-2 overflow-hidden shadow-xs flex flex-col ${urgencyBorder}`}
                      >
                        <div className={`px-4 py-3 border-b flex items-start justify-between gap-2 ${urgencyHeader}`}>
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-black text-lg text-stone-900">
                                #{order.daily_order_number || order.id}
                              </span>
                              {order.table_number > 0 && (
                                <span className="px-2 py-0.5 bg-stone-900 text-white rounded text-xs font-black">
                                  MEJA {order.table_number}
                                </span>
                              )}
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold border ${getChannelBadgeClass(
                                  order.order_type
                                )}`}
                              >
                                {getChannelLabel(order.order_type)}
                              </span>
                            </div>
                            <p className="text-xs text-stone-500 mt-0.5 flex items-center gap-1.5">
                              <span>{order.customer_name || "Umum"}</span>
                              <span>•</span>
                              <span className="flex items-center gap-0.5 font-semibold text-orange-700">
                                <Clock className="w-3 h-3" />
                                {getTimeElapsedID(order.created_at)}
                              </span>
                            </p>
                          </div>
                          {hasUnprintedAddition && (
                            <span className="px-2 py-1 bg-amber-500 text-white text-[10px] font-black rounded-lg uppercase shrink-0">
                              Tambahan Baru!
                            </span>
                          )}
                        </div>

                        <div className="p-3.5 space-y-2 flex-1">
                          {sortOrderItemsByMenu(order.items || []).map((it) => {
                            const isVoided = ["voided", "declined"].includes(it.status || "");
                            const isChecked = Boolean(checkedItemIds[it.id]);
                            return (
                              <div
                                key={it.id}
                                className={`flex items-start justify-between gap-2 p-2 rounded-xl border transition ${
                                  isVoided
                                    ? "bg-red-50/60 border-red-200 opacity-70"
                                    : isChecked
                                    ? "bg-emerald-50 border-emerald-200 opacity-75"
                                    : !it.kitchen_printed && order.status === "cooking"
                                    ? "bg-amber-50 border-amber-300"
                                    : "bg-stone-50 border-stone-100"
                                }`}
                              >
                                {!isVoided && order.status === "cooking" && (
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() => toggleItemChecked(it.id)}
                                    className="w-5 h-5 mt-0.5 accent-emerald-600 shrink-0 cursor-pointer"
                                  />
                                )}
                                <div className="min-w-0 flex-1">
                                  <div
                                    className={`font-bold text-sm leading-tight ${
                                      isVoided
                                        ? "line-through text-red-700"
                                        : isChecked
                                        ? "line-through text-emerald-800"
                                        : "text-stone-900"
                                    }`}
                                  >
                                    <span className="text-orange-600 font-black mr-1">
                                      {it.quantity}x
                                    </span>
                                    {it.menu_item?.name || "Menu"}
                                    {it.batch_number > 1 && (
                                      <span className="ml-1.5 px-1.5 py-0.5 bg-amber-200 text-amber-900 rounded text-[9px] font-black">
                                        TAMBAHAN
                                      </span>
                                    )}
                                  </div>
                                  {it.special_notes && (
                                    <div className="text-[11px] text-stone-600 mt-0.5 font-medium">
                                      Catatan: {it.special_notes}
                                    </div>
                                  )}
                                  {isVoided && (
                                    <div className="text-[10px] text-red-600 font-bold mt-0.5">
                                      Batal: {it.void_reason || "-"}
                                    </div>
                                  )}
                                </div>
                                {!isVoided && order.status !== "completed" && order.status !== "discounted" && (
                                  <button
                                    onClick={() => setVoidItem(it)}
                                    className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg shrink-0"
                                    title="Batal / Stok Habis"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        <div className="p-3 border-t border-stone-200 bg-stone-50 space-y-2">
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              onClick={() => handlePrintTicket(order)}
                              className="py-2.5 bg-white border border-stone-300 text-stone-800 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
                            >
                              <Printer className="w-4 h-4" />
                              Tiket Dapur
                            </button>
                            {["cooking", "on_table"].includes(order.status) && (
                              <button
                                onClick={() => {
                                  setTargetOrderForAdd(order);
                                  setActiveTab("order");
                                }}
                                className="py-2.5 bg-white border border-orange-300 text-orange-700 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
                              >
                                <Plus className="w-4 h-4" />
                                Tambah Item
                              </button>
                            )}
                          </div>
                          {order.status === "cooking" && (
                            <button
                              onClick={() => handleMarkServed(order)}
                              className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition"
                            >
                              <Check className="w-5 h-5" />
                              Sudah Disajikan (Ke Meja)
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          <OrderEntryPanel
            menuItems={menuItems}
            openOrders={openOrders}
            mode="employee"
            targetOrder={targetOrderForAdd}
            onCancelTarget={() => setTargetOrderForAdd(null)}
            isSubmitting={isSubmitting}
            onSubmit={handleOrderSubmit}
          />
        )}
      </main>

      {/* Bottom Navigation */}
      <nav className="bg-white border-t border-stone-200 flex items-center justify-around px-2 pt-1.5 pb-safe shrink-0 z-20">
        <button
          onClick={() => setActiveTab("queue")}
          className={`relative flex-1 flex flex-col items-center py-1.5 rounded-xl transition ${
            activeTab === "queue" ? "text-orange-600" : "text-stone-400"
          }`}
        >
          <ChefHat className="w-5 h-5" />
          <span className="text-[11px] font-bold mt-0.5">Antrean Dapur</span>
          {cookingCount > 0 && (
            <span className="absolute top-0.5 right-1/3 min-w-4 h-4 px-1 bg-orange-600 text-white text-[9px] font-black rounded-full flex items-center justify-center">
              {cookingCount}
            </span>
          )}
        </button>
        <button
          onClick={() => setActiveTab("order")}
          className={`flex-1 flex flex-col items-center py-1.5 rounded-xl transition ${
            activeTab === "order" ? "text-orange-600" : "text-stone-400"
          }`}
        >
          <PlusCircle className="w-5 h-5" />
          <span className="text-[11px] font-bold mt-0.5">Catat Pesanan</span>
        </button>
      </nav>

      <VoidRefundModal
        item={voidItem}
        isPaid={false}
        onClose={() => setVoidItem(null)}
        onConfirm={handleConfirmVoid}
      />
    </div>
  );
}
