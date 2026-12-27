import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  Banknote,
  Receipt,
  PlusCircle,
  Wallet,
  Search,
  Printer,
  LogOut,
  RefreshCw,
  X,
  Plus,
  Merge,
  Trash2,
  CheckCircle2,
  Clock,
  Wifi,
  WifiOff,
  CreditCard,
  QrCode,
  ArrowRight,
  LayoutGrid,
  List,
  ArrowLeftRight,
  Ban,
} from "lucide-react";
import { supabase } from "../../lib/supabase";
import {
  Branch,
  CashShift,
  MenuItem,
  Order,
  OrderItem,
  OrderType,
  PaymentMethod,
  ServiceMode,
} from "../../types/pos";
import { useAuth, saveLastPortal } from "../../hooks/useAuth";
import { useRealtimeOrders, ORDER_SELECT } from "../../hooks/useRealtimeOrders";
import { usePrinter } from "../../hooks/usePrinter";
import { extractErrorMessage } from "../../utils/stock";
import {
  formatBranchName,
  formatDateTimeWIB,
  formatRupiah,
  formatTimeWIB,
  getChannelBadgeClass,
  getChannelLabel,
  getOrderFinalTotal,
  getPaymentLabel,
  getStatusLabel,
  getTimeElapsedID,
} from "../../utils/format";
import {
  printKitchenTicket,
  printPaidReceipt,
  printProformaBill,
  printShiftSummary,
} from "../../services/printer";
import LoginScreen from "../../components/LoginScreen";
import PrinterStatusBar from "../../components/PrinterStatusBar";
import OrderEntryPanel from "../../components/OrderEntryPanel";
import VoidRefundModal from "../../components/VoidRefundModal";
import { useToast } from "../../components/ToastProvider";

interface CashierPageProps {
  branchParam?: string;
}

const CASH_PRESETS = [10000, 20000, 50000, 100000];

export default function CashierPage({ branchParam }: CashierPageProps) {
  const lockedBranch = branchParam || "GAYUNG_SARI";
  const auth = useAuth(["cashier", "admin"], branchParam);
  const printer = usePrinter();
  const { showToast } = useToast();

  const [branches, setBranches] = useState<Branch[]>([]);
  const [selectedBranch, setSelectedBranch] = useState(lockedBranch);
  const activeBranch = auth.user?.role === "admin" ? selectedBranch : auth.user?.branch_name || selectedBranch;

  const [activeTab, setActiveTab] = useState<"bills" | "order" | "shift">("bills");
  const [billView, setBillView] = useState<"grid" | "list">("grid");
  const [billFilter, setBillFilter] = useState<"active" | "paid" | "all">("active");
  const [search, setSearch] = useState("");
  const [initialOrderTable, setInitialOrderTable] = useState<number | null>(null);

  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);
  const [targetOrderForAdd, setTargetOrderForAdd] = useState<Order | null>(null);
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);

  // Move Table & Cancel Bill modals
  const [moveOrder, setMoveOrder] = useState<Order | null>(null);
  const [moveToTable, setMoveToTable] = useState("");
  const [cancelBillOrder, setCancelBillOrder] = useState<Order | null>(null);
  const [cancelBillReason, setCancelBillReason] = useState("");
  const [cancelRestoreStock, setCancelRestoreStock] = useState(true);

  // Checkout / Payment modal
  const [checkoutOrder, setCheckoutOrder] = useState<Order | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("Tunai");
  const [cashInput, setCashInput] = useState("");
  const [discountEnabled, setDiscountEnabled] = useState(false);
  const [discountType, setDiscountType] = useState<"rp" | "pct">("rp");
  const [discountValue, setDiscountValue] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const [isPaying, setIsPaying] = useState(false);

  // Merge & Void modals
  const [mergeSourceOrder, setMergeSourceOrder] = useState<Order | null>(null);
  const [voidItem, setVoidItem] = useState<OrderItem | null>(null);
  const [voidItemIsPaid, setVoidItemIsPaid] = useState(false);

  // Cash Shift state
  const [activeShift, setActiveShift] = useState<CashShift | null>(null);
  const [openingCashInput, setOpeningCashInput] = useState("200000");
  const [actualCashInput, setActualCashInput] = useState("");
  const [shiftNotes, setShiftNotes] = useState("");
  const [isShiftBusy, setIsShiftBusy] = useState(false);

  useEffect(() => {
    if (auth.user) {
      saveLastPortal(`/cashier/${activeBranch}`);
    }
  }, [auth.user, activeBranch]);

  useEffect(() => {
    supabase
      .from("branches")
      .select("name, tax_rate, color_theme, address, phone, receipt_footer")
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

  const activeBranchObj = useMemo(
    () => branches.find((b) => b.name === activeBranch),
    [branches, activeBranch]
  );

  const loadMenu = useCallback(async () => {
    if (!auth.isAuthenticated || !activeBranch) return;
    const { data, error } = await supabase.rpc("get_branch_menu_staff", {
      p_branch_name: activeBranch,
    });
    if (!error && data) {
      setMenuItems(data as MenuItem[]);
    }
  }, [auth.isAuthenticated, activeBranch]);

  const loadActiveShift = useCallback(async () => {
    if (!auth.isAuthenticated || !activeBranch) return;
    const { data } = await supabase
      .from("cash_shifts")
      .select("*")
      .eq("branch_name", activeBranch)
      .eq("status", "open")
      .order("opened_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    setActiveShift((data as CashShift) || null);
  }, [auth.isAuthenticated, activeBranch]);

  useEffect(() => {
    loadMenu();
    loadActiveShift();
  }, [loadMenu, loadActiveShift]);

  const { orders, isLoading, error, isConnected, refresh } = useRealtimeOrders({
    branchName: activeBranch,
    enabled: auth.isAuthenticated,
    enableSound: true,
    onNewKitchenBatch: async (order, unprintedItems, isAddition) => {
      showToast(
        isAddition
          ? `Tambahan pesanan #${order.daily_order_number || order.id}!`
          : `Pesanan baru #${order.daily_order_number || order.id}!`,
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
          console.error("Auto print gagal:", err);
        }
      }
    },
  });

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) || null,
    [orders, selectedOrderId]
  );

  const openOrders = useMemo(
    () => orders.filter((o) => ["cooking", "on_table"].includes(o.status)),
    [orders]
  );

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (billFilter === "active" && !["cooking", "on_table"].includes(o.status)) return false;
      if (billFilter === "paid" && !["completed", "discounted"].includes(o.status)) return false;
      if (!q) return true;
      return (
        String(o.daily_order_number || o.id).includes(q) ||
        String(o.table_number).includes(q) ||
        (o.customer_name || "").toLowerCase().includes(q) ||
        getChannelLabel(o.order_type).toLowerCase().includes(q)
      );
    });
  }, [orders, billFilter, search]);

  // Live shift estimate from paid orders
  const liveShiftTotals = useMemo(() => {
    if (!activeShift) {
      return { cashSales: 0, qrisSales: 0, transferSales: 0, onlineSales: 0, refunds: 0, expectedCash: 0, count: 0 };
    }
    const shiftStart = new Date(activeShift.opened_at).getTime();
    let cashSales = 0;
    let qrisSales = 0;
    let transferSales = 0;
    let onlineSales = 0;
    let refunds = 0;
    let cashRefunds = 0;
    let count = 0;

    for (const o of orders) {
      if (!["completed", "discounted"].includes(o.status)) continue;
      const paidMs = o.paid_at ? new Date(o.paid_at.endsWith("Z") ? o.paid_at : o.paid_at.replace(" ", "T") + "Z").getTime() : 0;
      const belongs = o.shift_id === activeShift.id || (!o.shift_id && paidMs >= shiftStart);
      if (!belongs) continue;

      count++;
      const netPaid = getOrderFinalTotal(o);
      const pm = (o.payment_method || "").toLowerCase();
      if (pm === "tunai" || pm === "cash") {
        cashSales += netPaid;
        cashRefunds += Number(o.refund_amount || 0);
      } else if (pm === "qris") {
        qrisSales += netPaid;
      } else if (pm === "gofood" || pm === "grabfood" || pm === "shopeefood") {
        onlineSales += netPaid;
      } else {
        transferSales += netPaid;
      }
      refunds += Number(o.refund_amount || 0);
    }

    return {
      cashSales,
      qrisSales,
      transferSales,
      onlineSales,
      refunds,
      expectedCash: Number(activeShift.opening_cash || 0) + cashSales - cashRefunds,
      count,
    };
  }, [activeShift, orders]);

  // Fetch single fresh order by ID (for immediate checkout/print)
  const fetchFreshOrder = async (orderId: number): Promise<Order | null> => {
    const { data } = await supabase
      .from("orders")
      .select(ORDER_SELECT)
      .eq("id", orderId)
      .single();
    return (data as unknown as Order) || null;
  };

  // Create or append order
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
    setIsSubmittingOrder(true);
    try {
      const { data, error: rpcErr } = await supabase.rpc("create_or_append_order", {
        p_branch_name: activeBranch,
        p_order_type: payload.orderType,
        p_service_mode: payload.serviceMode,
        p_table_number: payload.tableNumber,
        p_customer_name: payload.customerName,
        p_phone_number: "",
        p_items: payload.items,
        p_target_order_id: payload.targetOrderId,
        p_merge_open_table: true,
        p_notes: payload.notes || null,
      });
      if (rpcErr) throw rpcErr;

      const res = data as { order_id: number; daily_order_number: number; appended: boolean };
      await Promise.all([refresh(), loadMenu()]);
      setTargetOrderForAdd(null);

      showToast(
        res.appended
          ? `Ditambahkan ke tagihan #${res.daily_order_number}!`
          : `Pesanan #${res.daily_order_number} berhasil dibuat!`,
        "success"
      );

      if (payload.payImmediately) {
        const fresh = await fetchFreshOrder(res.order_id);
        if (fresh) {
          openCheckoutModal(fresh);
        }
      } else {
        setActiveTab("bills");
        setSelectedOrderId(res.order_id);
      }
      return true;
    } catch (err) {
      const msg = extractErrorMessage(err, "Gagal menyimpan pesanan");
      showToast(msg, "error");
      await loadMenu();
      return false;
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  const openCheckoutModal = (order: Order) => {
    setCheckoutOrder(order);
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
  };

  const computedDiscount = useMemo(() => {
    if (!checkoutOrder || !discountEnabled) return 0;
    const raw = parseFloat(discountValue) || 0;
    if (raw <= 0) return 0;
    if (discountType === "pct") {
      return Math.min(checkoutOrder.total_amount, Math.round((checkoutOrder.total_amount * Math.min(100, raw)) / 100));
    }
    return Math.min(checkoutOrder.total_amount, Math.round(raw));
  }, [checkoutOrder, discountEnabled, discountType, discountValue]);

  const finalCheckoutTotal = checkoutOrder
    ? Math.max(0, Number(checkoutOrder.total_amount || 0) - computedDiscount)
    : 0;
  const parsedCashReceived = parseFloat(cashInput) || 0;
  const cashChange = Math.max(0, parsedCashReceived - finalCheckoutTotal);

  const handleCompletePayment = async (printAfter: boolean) => {
    if (!checkoutOrder) return;
    if (discountEnabled && computedDiscount > 0 && !discountReason.trim()) {
      showToast("Isi alasan diskon terlebih dahulu", "warning");
      return;
    }
    if (paymentMethod === "Tunai" && parsedCashReceived < finalCheckoutTotal) {
      showToast("Uang tunai kurang dari total tagihan", "warning");
      return;
    }

    setIsPaying(true);
    try {
      const { error: rpcErr } = await supabase.rpc("complete_order_payment", {
        p_order_id: checkoutOrder.id,
        p_payment_method: paymentMethod,
        p_cash_received: paymentMethod === "Tunai" ? parsedCashReceived : null,
        p_discount_amount: computedDiscount,
        p_discount_reason: discountEnabled ? discountReason.trim() : null,
        p_shift_id: activeShift?.id ?? null,
      });
      if (rpcErr) throw rpcErr;

      const fresh = await fetchFreshOrder(checkoutOrder.id);
      setCheckoutOrder(null);
      setSelectedOrderId(null);
      await refresh();

      if (paymentMethod === "Tunai") {
        showToast(`Lunas! Kembalian: ${formatRupiah(cashChange)}`, "success");
      } else {
        showToast(`Pembayaran ${paymentMethod} berhasil!`, "success");
      }

      if (fresh && (printAfter || printer.settings.autoPrintReceipt)) {
        try {
          await printPaidReceipt(fresh, activeBranchObj, auth.user?.username);
        } catch (pErr) {
          showToast(
            pErr instanceof Error ? `Lunas, tapi cetak gagal: ${pErr.message}` : "Lunas, tapi cetak gagal",
            "warning"
          );
        }
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Pembayaran gagal", "error");
    } finally {
      setIsPaying(false);
    }
  };

  const handlePrintProformaBill = async (order: Order) => {
    try {
      await printProformaBill(order, activeBranchObj, auth.user?.username);
      await supabase.rpc("mark_bill_printed", { p_order_id: order.id });
      showToast("Tagihan (belum lunas) dikirim ke printer!", "success");
      refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal mencetak tagihan", "error");
    }
  };

  const handlePrintPaid = async (order: Order) => {
    try {
      await printPaidReceipt(order, activeBranchObj, auth.user?.username);
      showToast("Struk lunas dikirim ke printer!", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal mencetak struk", "error");
    }
  };

  const handlePrintKitchen = async (order: Order) => {
    try {
      await printKitchenTicket(order);
      await supabase.rpc("mark_kitchen_printed", { p_order_id: order.id });
      showToast("Tiket dapur dicetak!", "success");
      refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal mencetak tiket dapur", "error");
    }
  };

  const handleConfirmVoidRefund = async (
    orderItemId: number,
    qty: number,
    reason: string,
    restoreStock: boolean
  ) => {
    const { error: rpcErr } = await supabase.rpc("void_or_refund_order_item", {
      p_order_item_id: orderItemId,
      p_qty: qty,
      p_reason: reason,
      p_restore_stock: restoreStock,
    });
    if (rpcErr) {
      showToast(rpcErr.message, "error");
      throw rpcErr;
    }
    showToast(voidItemIsPaid ? "Refund berhasil dicatat!" : "Item berhasil dibatalkan!", "success");
    await Promise.all([refresh(), loadMenu()]);
  };

  const handleMergeBills = async (targetId: number) => {
    if (!mergeSourceOrder) return;
    try {
      const { error: rpcErr } = await supabase.rpc("merge_open_bills", {
        p_source_order_id: mergeSourceOrder.id,
        p_target_order_id: targetId,
      });
      if (rpcErr) throw rpcErr;
      setMergeSourceOrder(null);
      setSelectedOrderId(targetId);
      await refresh();
      showToast("Kedua tagihan berhasil digabung menjadi 1 struk!", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal menggabung tagihan", "error");
    }
  };

  const handleMoveTable = async () => {
    if (!moveOrder) return;
    const newT = parseInt(moveToTable, 10);
    if (!newT || newT <= 0) {
      showToast("Masukkan nomor meja tujuan yang benar", "warning");
      return;
    }
    const { error: rpcErr } = await supabase.rpc("move_order_table", {
      p_order_id: moveOrder.id,
      p_new_table: newT,
    });
    if (rpcErr) {
      showToast(rpcErr.message, "error");
      return;
    }
    setMoveOrder(null);
    setMoveToTable("");
    await refresh();
    showToast(`Pesanan berhasil dipindah ke Meja ${newT}!`, "success");
  };

  const handleCancelBill = async () => {
    if (!cancelBillOrder || !cancelBillReason.trim()) {
      showToast("Alasan pembatalan wajib diisi", "warning");
      return;
    }
    const { error: rpcErr } = await supabase.rpc("cancel_order", {
      p_order_id: cancelBillOrder.id,
      p_reason: cancelBillReason.trim(),
      p_restore_stock: cancelRestoreStock,
    });
    if (rpcErr) {
      showToast(rpcErr.message, "error");
      return;
    }
    setCancelBillOrder(null);
    setCancelBillReason("");
    setSelectedOrderId(null);
    await Promise.all([refresh(), loadMenu()]);
    showToast("Tagihan dibatalkan & tercatat di Log Audit Admin", "success");
  };

  const handleOpenShift = async () => {
    setIsShiftBusy(true);
    try {
      const opening = Math.max(0, parseFloat(openingCashInput) || 0);
      const { error: rpcErr } = await supabase.rpc("open_cash_shift", {
        p_branch_name: activeBranch,
        p_opening_cash: opening,
      });
      if (rpcErr) throw rpcErr;
      await loadActiveShift();
      showToast("Shift kasir berhasil dibuka!", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal membuka shift", "error");
    } finally {
      setIsShiftBusy(false);
    }
  };

  const handleCloseShift = async () => {
    if (!activeShift) return;
    const actual = parseFloat(actualCashInput);
    if (Number.isNaN(actual) || actual < 0) {
      showToast("Masukkan jumlah uang tunai fisik di laci", "warning");
      return;
    }
    setIsShiftBusy(true);
    try {
      const { data, error: rpcErr } = await supabase.rpc("close_cash_shift", {
        p_shift_id: activeShift.id,
        p_actual_cash: actual,
        p_notes: shiftNotes.trim() || null,
      });
      if (rpcErr) throw rpcErr;

      const summary = data as {
        opening_cash: number;
        total_cash_sales: number;
        total_qris_sales: number;
        total_transfer_sales: number;
        total_online_sales: number;
        total_refunds: number;
        expected_cash: number;
        actual_cash: number;
        cash_difference: number;
      };

      const closedShift: CashShift = {
        ...activeShift,
        ...summary,
        closed_at: new Date().toISOString(),
        notes: shiftNotes.trim() || null,
        status: "closed",
      };

      setActiveShift(null);
      setActualCashInput("");
      setShiftNotes("");
      showToast(
        `Shift ditutup! Selisih kas: ${summary.cash_difference >= 0 ? "+" : ""}${formatRupiah(summary.cash_difference)}`,
        summary.cash_difference === 0 ? "success" : "warning"
      );

      try {
        await printShiftSummary(closedShift);
      } catch {
        // optional print
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal menutup shift", "error");
    } finally {
      setIsShiftBusy(false);
    }
  };

  if (auth.isInitializing) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-50">
        <div className="w-9 h-9 border-4 border-stone-200 border-t-emerald-600 rounded-full animate-spin" />
      </div>
    );
  }

  if (!auth.isAuthenticated) {
    const branchLabel = formatBranchName(branchParam || selectedBranch);
    return (
      <LoginScreen
        title={`Kasir ${branchLabel}`}
        subtitle={`Point of Sale • ${branchLabel}`}
        installAppName={`Kasir ${branchLabel}`}
        icon={<Banknote className="w-8 h-8 text-white" />}
        accentClass="bg-emerald-600"
        isLoggingIn={auth.isLoggingIn}
        error={auth.loginError}
        onLogin={auth.login}
        wrongRoleMessage={
          auth.wrongBranchMessage ||
          (auth.isWrongRole ? "Akun Anda tidak memiliki akses ke aplikasi Kasir." : null)
        }
        onLogoutWrongRole={auth.logout}
      />
    );
  }

  return (
    <div className="h-screen flex flex-col bg-stone-50 overflow-hidden">
      {/* Top Header */}
      <header className="bg-stone-900 text-white px-3.5 py-2.5 flex items-center justify-between gap-2 shrink-0 border-b-2 border-emerald-600">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="font-black text-sm leading-tight truncate">Kasir</h1>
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
          <PrinterStatusBar showAutoKitchenToggle showAutoReceiptToggle />
          <button
            onClick={refresh}
            className="p-2 bg-stone-800 hover:bg-stone-700 rounded-lg text-stone-300"
            title="Muat Ulang"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? "animate-spin" : ""}`} />
          </button>
          <button
            onClick={auth.logout}
            className="p-2 bg-red-600/20 hover:bg-red-600/30 rounded-lg text-red-300"
            title="Keluar"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 min-h-0 overflow-hidden">
        {activeTab === "bills" && (
          <div className="h-full flex flex-col">
            {/* Search & Filter */}
            <div className="bg-white border-b border-stone-200 p-3 space-y-2 shrink-0">
              {!activeShift && (
                <button
                  onClick={() => setActiveTab("shift")}
                  className="w-full py-2 px-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl text-xs font-bold flex items-center justify-between"
                >
                  <span>Shift kasir belum dibuka — tap untuk buka laci kas</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              )}
              <div className="relative">
                <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari meja, nomor order, nama..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-stone-100 text-sm outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500/30 border border-transparent focus:border-emerald-500"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <div className="flex gap-1 bg-stone-100 p-0.5 rounded-lg shrink-0">
                  <button
                    onClick={() => setBillView("grid")}
                    className={`p-1.5 rounded-md ${billView === "grid" ? "bg-white text-emerald-700 shadow-xs" : "text-stone-500"}`}
                    title="Denah Meja"
                  >
                    <LayoutGrid className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => setBillView("list")}
                    className={`p-1.5 rounded-md ${billView === "list" ? "bg-white text-emerald-700 shadow-xs" : "text-stone-500"}`}
                    title="Daftar Tagihan"
                  >
                    <List className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex gap-1.5 flex-1">
                  {[
                    { id: "active", label: `Aktif (${openOrders.length})` },
                    { id: "paid", label: "Lunas" },
                    { id: "all", label: "Semua" },
                  ].map((f) => (
                    <button
                      key={f.id}
                      onClick={() => {
                        setBillFilter(f.id as typeof billFilter);
                        if (f.id !== "active") setBillView("list");
                      }}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-bold border transition ${
                        billFilter === f.id
                          ? "bg-stone-900 text-white border-stone-900"
                          : "bg-stone-50 text-stone-600 border-stone-200"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Order List or ESB Visual Table Grid */}
            <div className="flex-1 overflow-y-auto p-3 space-y-3 pb-20">
              {error && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl text-xs font-semibold">
                  {error}
                </div>
              )}

              {billView === "grid" && billFilter === "active" ? (
                <div className="space-y-4">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <h3 className="text-xs font-black text-stone-600 uppercase tracking-wider">
                        Denah Meja (Dine-in)
                      </h3>
                      <div className="flex items-center gap-2 text-[10px] font-bold text-stone-500">
                        <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-stone-200 inline-block" /> Kosong</span>
                        <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-orange-500 inline-block" /> Terisi</span>
                        <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-sky-500 inline-block" /> Bill Dicetak</span>
                      </div>
                    </div>
                    <div className="grid grid-cols-4 sm:grid-cols-5 lg:grid-cols-8 gap-2">
                      {Array.from({ length: 20 }, (_, i) => i + 1).map((tNum) => {
                        const tableOrder = openOrders.find(
                          (o) => o.order_type.toLowerCase() === "dine-in" && o.table_number === tNum
                        );
                        if (!tableOrder) {
                          return (
                            <button
                              key={tNum}
                              type="button"
                              onClick={() => {
                                setInitialOrderTable(tNum);
                                setTargetOrderForAdd(null);
                                setActiveTab("order");
                              }}
                              className="h-20 rounded-2xl bg-white border-2 border-dashed border-stone-200 hover:border-emerald-400 flex flex-col items-center justify-center text-stone-400 hover:text-emerald-700 transition active:scale-95"
                            >
                              <span className="text-lg font-black">{tNum}</span>
                              <span className="text-[10px] font-bold">Kosong</span>
                            </button>
                          );
                        }
                        const printed = Boolean(tableOrder.bill_printed_at);
                        return (
                          <button
                            key={tNum}
                            type="button"
                            onClick={() => setSelectedOrderId(tableOrder.id)}
                            className={`h-20 rounded-2xl border-2 p-2 flex flex-col items-center justify-between transition active:scale-95 shadow-xs ${
                              printed
                                ? "bg-sky-50 border-sky-500 text-sky-900"
                                : "bg-orange-50 border-orange-500 text-orange-950"
                            }`}
                          >
                            <div className="w-full flex items-center justify-between text-[10px] font-black">
                              <span>M{tNum}</span>
                              <span className="opacity-70">#{tableOrder.daily_order_number || tableOrder.id}</span>
                            </div>
                            <div className="text-[11px] font-black leading-none">
                              {formatRupiah(getOrderFinalTotal(tableOrder))}
                            </div>
                            <div className="text-[9px] font-bold opacity-75">
                              {printed ? "Bill Dicetak" : getTimeElapsedID(tableOrder.created_at)}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Non-table active orders (Takeaway / Online Delivery) */}
                  {openOrders.filter((o) => o.order_type.toLowerCase() !== "dine-in" || o.table_number <= 0).length > 0 && (
                    <div>
                      <h3 className="text-xs font-black text-stone-600 uppercase tracking-wider mb-2">
                        Takeaway & Delivery Aktif
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                        {openOrders
                          .filter((o) => o.order_type.toLowerCase() !== "dine-in" || o.table_number <= 0)
                          .map((o) => (
                            <button
                              key={o.id}
                              onClick={() => setSelectedOrderId(o.id)}
                              className="bg-white rounded-2xl border-2 border-stone-200 hover:border-emerald-400 p-3 flex items-center justify-between text-left"
                            >
                              <div>
                                <div className="flex items-center gap-1.5">
                                  <span className="font-black text-sm">#{o.daily_order_number || o.id}</span>
                                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${getChannelBadgeClass(o.order_type)}`}>
                                    {getChannelLabel(o.order_type)}
                                  </span>
                                </div>
                                <div className="text-[11px] text-stone-500 mt-0.5">
                                  {o.customer_name || "Umum"} • {getTimeElapsedID(o.created_at)}
                                </div>
                              </div>
                              <span className="font-black text-sm text-stone-900">{formatRupiah(getOrderFinalTotal(o))}</span>
                            </button>
                          ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : filteredOrders.length === 0 ? (
                <div className="text-center py-16 text-stone-400 space-y-2">
                  <Receipt className="w-10 h-10 mx-auto opacity-40" />
                  <p className="text-sm font-medium">Belum ada tagihan di daftar ini.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {filteredOrders.map((order) => {
                    const isPaid = ["completed", "discounted"].includes(order.status);
                    const finalTotal = getOrderFinalTotal(order);
                    const activeItems = (order.items || []).filter(
                      (it) => !["voided", "declined"].includes(it.status || "")
                    );
                    const itemCount = activeItems.reduce(
                      (s, it) => s + Math.max(0, it.quantity - (it.refunded_qty || 0)),
                      0
                    );
                    const maxBatch = Math.max(1, ...activeItems.map((it) => it.batch_number || 1));

                    return (
                      <button
                        key={order.id}
                        type="button"
                        onClick={() => setSelectedOrderId(order.id)}
                        className={`bg-white rounded-2xl border p-3.5 text-left transition active:scale-[0.98] shadow-xs hover:border-emerald-400 ${
                          isPaid ? "border-stone-200 opacity-90" : "border-stone-300"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-black text-base text-stone-900">
                              #{order.daily_order_number || order.id}
                            </span>
                            {order.order_type.toLowerCase() === "dine-in" && order.table_number > 0 && (
                              <span className="px-2 py-0.5 rounded-md bg-stone-900 text-white text-xs font-bold">
                                Meja {order.table_number}
                              </span>
                            )}
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${getChannelBadgeClass(
                                order.order_type
                              )}`}
                            >
                              {getChannelLabel(order.order_type)}
                            </span>
                            {maxBatch > 1 && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                +{maxBatch - 1} tambahan
                              </span>
                            )}
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                              isPaid
                                ? "bg-emerald-100 text-emerald-700"
                                : order.status === "on_table"
                                ? "bg-sky-100 text-sky-700"
                                : "bg-orange-100 text-orange-700"
                            }`}
                          >
                            {isPaid ? getPaymentLabel(order.payment_method) : getStatusLabel(order.status)}
                          </span>
                        </div>

                        <div className="mt-2 flex items-center justify-between text-xs text-stone-500">
                          <span className="truncate font-medium">
                            {order.customer_name || "Umum"} • {itemCount} porsi
                          </span>
                          <span className="flex items-center gap-1 shrink-0">
                            <Clock className="w-3 h-3" />
                            {formatTimeWIB(order.created_at)}
                          </span>
                        </div>

                        <div className="mt-2.5 pt-2.5 border-t border-stone-100 flex items-center justify-between">
                          <div className="text-[11px] text-stone-400">
                            {order.bill_printed_at && !isPaid && "Tagihan sudah dicetak"}
                            {!order.bill_printed_at && !isPaid && getTimeElapsedID(order.created_at)}
                            {Number(order.refund_amount || 0) > 0 && (
                              <span className="text-red-600 font-bold">
                                Refund {formatRupiah(order.refund_amount)}
                              </span>
                            )}
                          </div>
                          <span className="font-black text-base text-stone-900">
                            {formatRupiah(finalTotal)}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === "order" && (
          <OrderEntryPanel
            menuItems={menuItems}
            openOrders={openOrders}
            mode="cashier"
            initialTable={initialOrderTable}
            targetOrder={targetOrderForAdd}
            onCancelTarget={() => {
              setTargetOrderForAdd(null);
              setInitialOrderTable(null);
            }}
            isSubmitting={isSubmittingOrder}
            onSubmit={handleOrderSubmit}
          />
        )}

        {activeTab === "shift" && (
          <div className="h-full overflow-y-auto p-4 pb-24 max-w-lg mx-auto space-y-4">
            {!activeShift ? (
              <div className="bg-white rounded-2xl border border-stone-200 p-5 shadow-xs space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 bg-emerald-100 text-emerald-700 rounded-2xl flex items-center justify-center">
                    <Wallet className="w-6 h-6" />
                  </div>
                  <div>
                    <h2 className="font-black text-lg text-stone-900">Buka Shift Kasir</h2>
                    <p className="text-xs text-stone-500">
                      Cabang {formatBranchName(activeBranch)}
                    </p>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-stone-600 uppercase mb-1.5">
                    Modal Awal Uang Tunai di Laci (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={openingCashInput}
                    onChange={(e) => setOpeningCashInput(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 px-4 py-3 text-lg font-black outline-none focus:border-emerald-500"
                  />
                  <div className="flex gap-1.5 mt-2">
                    {[100000, 200000, 300000, 500000].map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setOpeningCashInput(String(val))}
                        className="flex-1 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-xs font-bold text-stone-700"
                      >
                        {val / 1000}rb
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  onClick={handleOpenShift}
                  disabled={isShiftBusy}
                  className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-xl font-bold text-sm"
                >
                  {isShiftBusy ? "Membuka..." : "Buka Shift Sekarang"}
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="bg-stone-900 text-white rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="px-2.5 py-0.5 bg-emerald-500/20 text-emerald-300 rounded-full text-[11px] font-bold">
                      Shift Sedang Berjalan
                    </span>
                    <span className="text-xs text-stone-400">
                      Buka {formatTimeWIB(activeShift.opened_at)}
                    </span>
                  </div>
                  <div>
                    <div className="text-xs text-stone-400">Estimasi Uang Tunai di Laci</div>
                    <div className="text-3xl font-black text-emerald-400 mt-0.5">
                      {formatRupiah(liveShiftTotals.expectedCash)}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-stone-800 text-xs">
                    <div>
                      <span className="text-stone-400 block">Modal Awal</span>
                      <span className="font-bold">{formatRupiah(activeShift.opening_cash)}</span>
                    </div>
                    <div>
                      <span className="text-stone-400 block">Transaksi Shift</span>
                      <span className="font-bold">{liveShiftTotals.count} order</span>
                    </div>
                    <div>
                      <span className="text-stone-400 block">Penjualan Tunai</span>
                      <span className="font-bold">{formatRupiah(liveShiftTotals.cashSales)}</span>
                    </div>
                    <div>
                      <span className="text-stone-400 block">QRIS</span>
                      <span className="font-bold">{formatRupiah(liveShiftTotals.qrisSales)}</span>
                    </div>
                    <div>
                      <span className="text-stone-400 block">Transfer Bank</span>
                      <span className="font-bold">{formatRupiah(liveShiftTotals.transferSales)}</span>
                    </div>
                    <div>
                      <span className="text-stone-400 block">Online Delivery</span>
                      <span className="font-bold text-orange-300">{formatRupiah(liveShiftTotals.onlineSales)}</span>
                    </div>
                    <div>
                      <span className="text-stone-400 block">Total Refund</span>
                      <span className="font-bold text-red-400">-{formatRupiah(liveShiftTotals.refunds)}</span>
                    </div>
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-stone-200 p-5 space-y-3">
                  <h3 className="font-black text-base text-stone-900">Tutup Shift & Hitung Kas</h3>
                  <div>
                    <label className="block text-xs font-bold text-stone-600 uppercase mb-1">
                      Jumlah Uang Tunai Fisik di Laci (Rp)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={actualCashInput}
                      onChange={(e) => setActualCashInput(e.target.value)}
                      placeholder="Hitung uang tunai lalu masukkan..."
                      className="w-full rounded-xl border border-stone-300 px-4 py-3 text-lg font-black outline-none focus:border-emerald-500"
                    />
                    {actualCashInput !== "" && (
                      <div
                        className={`mt-2 p-2.5 rounded-xl text-xs font-bold ${
                          Number(actualCashInput) - liveShiftTotals.expectedCash === 0
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-amber-50 text-amber-800"
                        }`}
                      >
                        Selisih:{" "}
                        {Number(actualCashInput) - liveShiftTotals.expectedCash >= 0 ? "+" : ""}
                        {formatRupiah(Number(actualCashInput) - liveShiftTotals.expectedCash)}
                      </div>
                    )}
                  </div>
                  <textarea
                    rows={2}
                    value={shiftNotes}
                    onChange={(e) => setShiftNotes(e.target.value)}
                    placeholder="Catatan shift (opsional)..."
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                  />
                  <button
                    onClick={handleCloseShift}
                    disabled={isShiftBusy || actualCashInput === ""}
                    className="w-full py-3.5 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white rounded-xl font-bold text-sm"
                  >
                    {isShiftBusy ? "Menutup Shift..." : "Tutup Shift & Cetak Rekap"}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Bottom Navigation */}
      <nav className="bg-white border-t border-stone-200 flex items-center justify-around px-2 pt-1.5 pb-safe shrink-0 z-20">
        {[
          { id: "bills", label: "Tagihan", icon: Receipt, badge: openOrders.length },
          { id: "order", label: "Buat Pesanan", icon: PlusCircle },
          { id: "shift", label: "Shift Kasir", icon: Wallet },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className={`relative flex-1 flex flex-col items-center py-1.5 rounded-xl transition ${
                active ? "text-emerald-700" : "text-stone-400"
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[11px] font-bold mt-0.5">{tab.label}</span>
              {tab.badge !== undefined && tab.badge > 0 && (
                <span className="absolute top-0.5 right-1/4 min-w-4 h-4 px-1 bg-orange-600 text-white text-[9px] font-black rounded-full flex items-center justify-center">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bill Detail Sheet */}
      {selectedOrder && (
        <div className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center">
          <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex items-start justify-between gap-2 bg-stone-50">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg font-black text-stone-900">
                    Order #{selectedOrder.daily_order_number || selectedOrder.id}
                  </h2>
                  {selectedOrder.table_number > 0 && (
                    <span className="px-2 py-0.5 bg-stone-900 text-white rounded text-xs font-bold">
                      Meja {selectedOrder.table_number}
                    </span>
                  )}
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold border ${getChannelBadgeClass(
                      selectedOrder.order_type
                    )}`}
                  >
                    {getChannelLabel(selectedOrder.order_type)}
                  </span>
                </div>
                <p className="text-xs text-stone-500 mt-0.5">
                  {selectedOrder.customer_name || "Umum"} • {formatDateTimeWIB(selectedOrder.created_at)}
                </p>
              </div>
              <button
                onClick={() => setSelectedOrderId(null)}
                className="p-1.5 rounded-lg hover:bg-stone-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {selectedOrder.items.map((it) => {
                const isVoided = ["voided", "declined"].includes(it.status || "");
                const isPaid = ["completed", "discounted"].includes(selectedOrder.status);
                const remaining = Math.max(0, it.quantity - (it.refunded_qty || 0));

                return (
                  <div
                    key={it.id}
                    className={`p-3 rounded-xl border flex items-start justify-between gap-2 ${
                      isVoided
                        ? "bg-red-50/60 border-red-200 opacity-75"
                        : "bg-stone-50 border-stone-200"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`font-bold text-sm ${
                            isVoided ? "line-through text-red-700" : "text-stone-900"
                          }`}
                        >
                          {it.quantity}x {it.menu_item?.name || "Menu"}
                        </span>
                        {it.batch_number > 1 && (
                          <span className="px-1.5 py-0.5 bg-amber-100 text-amber-800 rounded text-[9px] font-bold">
                            Tambahan #{it.batch_number - 1}
                          </span>
                        )}
                      </div>
                      {it.special_notes && (
                        <div className="text-[11px] text-stone-500 mt-0.5">{it.special_notes}</div>
                      )}
                      {it.refunded_qty > 0 && (
                        <div className="text-[11px] text-red-600 font-bold mt-0.5">
                          Direfund: {it.refunded_qty}x ({it.void_reason || "-"})
                        </div>
                      )}
                      {isVoided && (
                        <div className="text-[11px] text-red-600 font-bold mt-0.5">
                          Dibatalkan: {it.void_reason || "-"} ({it.voided_by || "-"})
                        </div>
                      )}
                      <div className="text-xs font-extrabold text-stone-700 mt-1">
                        {formatRupiah(Number(it.unit_price || 0) * it.quantity)}
                      </div>
                    </div>

                    {!isVoided && remaining > 0 && (
                      <button
                        onClick={() => {
                          setVoidItem(it);
                          setVoidItemIsPaid(isPaid);
                        }}
                        className="px-2.5 py-1.5 bg-white border border-red-200 text-red-600 hover:bg-red-50 rounded-lg text-[11px] font-bold flex items-center gap-1 shrink-0"
                      >
                        <Trash2 className="w-3 h-3" />
                        {isPaid ? "Refund" : "Batal"}
                      </button>
                    )}
                  </div>
                );
              })}

              {/* Summary Totals */}
              <div className="pt-3 mt-2 border-t border-stone-200 space-y-1 text-sm">
                {selectedOrder.tax_amount > 0 && (
                  <div className="flex justify-between text-xs text-stone-500">
                    <span>Pajak</span>
                    <span>{formatRupiah(selectedOrder.tax_amount)}</span>
                  </div>
                )}
                {selectedOrder.discount_amount > 0 && (
                  <div className="flex justify-between text-xs text-emerald-700 font-bold">
                    <span>Diskon ({selectedOrder.discount_reason || "-"})</span>
                    <span>-{formatRupiah(selectedOrder.discount_amount)}</span>
                  </div>
                )}
                {selectedOrder.refund_amount > 0 && (
                  <div className="flex justify-between text-xs text-red-600 font-bold">
                    <span>Total Refund</span>
                    <span>-{formatRupiah(selectedOrder.refund_amount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-lg font-black text-stone-900 pt-1">
                  <span>Total Tagihan</span>
                  <span>{formatRupiah(getOrderFinalTotal(selectedOrder))}</span>
                </div>
                {["completed", "discounted"].includes(selectedOrder.status) && (
                  <div className="text-xs text-emerald-700 font-bold text-right">
                    Lunas via {getPaymentLabel(selectedOrder.payment_method)}
                  </div>
                )}
              </div>
            </div>

            {/* Action Buttons */}
            <div className="p-4 border-t border-stone-200 bg-stone-50 space-y-2 pb-safe">
              {!["completed", "discounted"].includes(selectedOrder.status) ? (
                <>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      onClick={() => {
                        setTargetOrderForAdd(selectedOrder);
                        setSelectedOrderId(null);
                        setActiveTab("order");
                      }}
                      className="py-2.5 px-2 bg-white border border-stone-300 text-stone-800 rounded-xl text-xs font-bold flex flex-col items-center gap-1"
                    >
                      <Plus className="w-4 h-4 text-orange-600" />
                      Tambah Item
                    </button>
                    <button
                      onClick={() => setMergeSourceOrder(selectedOrder)}
                      className="py-2.5 px-2 bg-white border border-stone-300 text-stone-800 rounded-xl text-xs font-bold flex flex-col items-center gap-1"
                    >
                      <Merge className="w-4 h-4 text-indigo-600" />
                      Gabung Bill
                    </button>
                    <button
                      onClick={() => handlePrintProformaBill(selectedOrder)}
                      className="py-2.5 px-2 bg-white border border-amber-300 text-amber-800 rounded-xl text-xs font-bold flex flex-col items-center gap-1"
                    >
                      <Printer className="w-4 h-4 text-amber-600" />
                      Cetak Tagihan
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {selectedOrder.order_type.toLowerCase() === "dine-in" && (
                      <button
                        onClick={() => {
                          setMoveOrder(selectedOrder);
                          setMoveToTable(String(selectedOrder.table_number || ""));
                        }}
                        className="py-2 px-3 bg-white border border-stone-200 text-stone-700 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5 text-sky-600" />
                        Pindah Meja
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setCancelBillOrder(selectedOrder);
                        setCancelBillReason("");
                        setCancelRestoreStock(true);
                      }}
                      className={`py-2 px-3 bg-white border border-red-200 text-red-600 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 ${
                        selectedOrder.order_type.toLowerCase() !== "dine-in" ? "col-span-2" : ""
                      }`}
                    >
                      <Ban className="w-3.5 h-3.5" />
                      Batalkan Bill
                    </button>
                  </div>

                  <button
                    onClick={() => openCheckoutModal(selectedOrder)}
                    className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black text-sm flex items-center justify-center gap-2 shadow-md"
                  >
                    <Banknote className="w-5 h-5" />
                    Proses Pembayaran • {formatRupiah(getOrderFinalTotal(selectedOrder))}
                  </button>
                </>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => handlePrintKitchen(selectedOrder)}
                    className="py-3 bg-white border border-stone-300 text-stone-800 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <Printer className="w-4 h-4" />
                    Tiket Dapur
                  </button>
                  <button
                    onClick={() => handlePrintPaid(selectedOrder)}
                    className="py-3 bg-stone-900 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <Printer className="w-4 h-4" />
                    Cetak Ulang Struk
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Checkout / Payment Sheet */}
      {checkoutOrder && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center">
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between bg-emerald-50">
              <div>
                <h2 className="font-black text-base text-emerald-950">
                  Pembayaran Order #{checkoutOrder.daily_order_number || checkoutOrder.id}
                </h2>
                <p className="text-xs text-emerald-700">
                  {getChannelLabel(checkoutOrder.order_type)}
                  {checkoutOrder.table_number > 0 ? ` • Meja ${checkoutOrder.table_number}` : ""}
                </p>
              </div>
              <button onClick={() => setCheckoutOrder(null)} className="p-1.5 rounded-lg hover:bg-emerald-100">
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
                    Hemat {formatRupiah(computedDiscount)} dari {formatRupiah(checkoutOrder.total_amount)}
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
                disabled={isPaying || (paymentMethod === "Tunai" && parsedCashReceived < finalCheckoutTotal)}
                onClick={() => handleCompletePayment(true)}
                className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl font-black text-sm flex items-center justify-center gap-2"
              >
                <CheckCircle2 className="w-5 h-5" />
                {isPaying ? "Memproses..." : "Bayar & Cetak Struk"}
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  disabled={isPaying}
                  onClick={() => handlePrintProformaBill(checkoutOrder)}
                  className="py-2.5 bg-white border border-amber-300 text-amber-800 rounded-xl text-xs font-bold"
                >
                  Cetak Tagihan Dulu
                </button>
                <button
                  disabled={isPaying || (paymentMethod === "Tunai" && parsedCashReceived < finalCheckoutTotal)}
                  onClick={() => handleCompletePayment(false)}
                  className="py-2.5 bg-stone-900 disabled:opacity-50 text-white rounded-xl text-xs font-bold"
                >
                  Bayar Tanpa Cetak
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Merge Bills Modal */}
      {mergeSourceOrder && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center">
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl p-5 space-y-3 max-h-[80vh] overflow-y-auto pb-safe">
            <div className="flex items-center justify-between">
              <h3 className="font-black text-base">
                Gabung #{mergeSourceOrder.daily_order_number || mergeSourceOrder.id} ke...
              </h3>
              <button onClick={() => setMergeSourceOrder(null)} className="p-1 rounded-lg hover:bg-stone-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-stone-500">
              Pilih tagihan aktif lain yang ingin digabung menjadi 1 struk:
            </p>
            {openOrders.filter((o) => o.id !== mergeSourceOrder.id).length === 0 ? (
              <div className="py-8 text-center text-sm text-stone-400">
                Tidak ada tagihan aktif lain untuk digabung.
              </div>
            ) : (
              openOrders
                .filter((o) => o.id !== mergeSourceOrder.id)
                .map((target) => (
                  <button
                    key={target.id}
                    onClick={() => handleMergeBills(target.id)}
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
      )}

      {/* Move Table Modal */}
      {moveOrder && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center">
          <div className="bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl p-5 space-y-4 pb-safe">
            <div className="flex items-center justify-between">
              <h3 className="font-black text-base">
                Pindah Meja (Order #{moveOrder.daily_order_number || moveOrder.id})
              </h3>
              <button onClick={() => setMoveOrder(null)} className="p-1 rounded-lg hover:bg-stone-100">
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
              onClick={handleMoveTable}
              className="w-full py-3 bg-sky-600 hover:bg-sky-700 text-white rounded-xl font-bold text-sm"
            >
              Simpan Pindah Meja
            </button>
          </div>
        </div>
      )}

      {/* Cancel Bill Modal */}
      {cancelBillOrder && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center">
          <div className="bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl p-5 space-y-4 pb-safe">
            <div className="flex items-center justify-between">
              <h3 className="font-black text-base text-red-700">
                Batalkan Bill #{cancelBillOrder.daily_order_number || cancelBillOrder.id}
              </h3>
              <button onClick={() => setCancelBillOrder(null)} className="p-1 rounded-lg hover:bg-stone-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <input
              type="text"
              value={cancelBillReason}
              onChange={(e) => setCancelBillReason(e.target.value)}
              placeholder="Alasan pembatalan (wajib diisi)"
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm outline-none focus:border-red-500"
            />
            <label className="flex items-center justify-between p-3 bg-stone-50 rounded-xl border border-stone-200 cursor-pointer text-xs font-bold">
              <span>Kembalikan stok bahan baku?</span>
              <input
                type="checkbox"
                checked={cancelRestoreStock}
                onChange={(e) => setCancelRestoreStock(e.target.checked)}
                className="w-4 h-4 accent-orange-600"
              />
            </label>
            <button
              onClick={handleCancelBill}
              disabled={!cancelBillReason.trim()}
              className="w-full py-3 bg-red-600 disabled:opacity-50 text-white rounded-xl font-bold text-sm"
            >
              Batalkan Tagihan Sekarang
            </button>
          </div>
        </div>
      )}

      <VoidRefundModal
        item={voidItem}
        isPaid={voidItemIsPaid}
        onClose={() => setVoidItem(null)}
        onConfirm={handleConfirmVoidRefund}
      />
    </div>
  );
}
