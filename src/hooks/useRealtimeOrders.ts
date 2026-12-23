import { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "../lib/supabase";
import { Order } from "../types/pos";
import { getTodayWIBStartUtcIso } from "../utils/format";

function playChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.setValueAtTime(880, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.18, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch {
    // ignore autoplay blocks
  }
}

export const ORDER_SELECT = `
  id, branch_name, table_number, customer_name, phone_number,
  order_type, service_mode, is_open_bill, status,
  total_amount, tax_amount, discount_amount, discount_reason, refund_amount,
  payment_method, cash_received, cash_change, cashier_name, shift_id,
  daily_order_number, bill_printed_at, notes,
  created_at, cooked_at, served_at, paid_at,
  items:order_items (
    id, order_id, menu_item_id, quantity, special_notes, status,
    unit_price, unit_cost, batch_number, added_at, added_by,
    void_reason, voided_by, voided_at, refunded_qty, kitchen_printed,
    menu_item:menu_items ( id, name, category, price_normal )
  )
`;

interface UseRealtimeOrdersOptions {
  branchName: string;
  enabled: boolean;
  onNewKitchenBatch?: (order: Order, unprintedItems: Order["items"], isAddition: boolean) => void;
  enableSound?: boolean;
}

export function useRealtimeOrders({
  branchName,
  enabled,
  onNewKitchenBatch,
  enableSound = true,
}: UseRealtimeOrdersOptions) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const hasLoadedOnce = useRef(false);
  const handledPrintKeys = useRef<Set<string>>(new Set());
  const onNewKitchenBatchRef = useRef(onNewKitchenBatch);
  onNewKitchenBatchRef.current = onNewKitchenBatch;
  const enableSoundRef = useRef(enableSound);
  enableSoundRef.current = enableSound;

  const fetchOrders = useCallback(async () => {
    if (!enabled || !branchName) return;
    try {
      setIsLoading(true);
      setError(null);
      const startUtc = getTodayWIBStartUtcIso();

      // Fetch today's WIB orders OR any still-open/unpaid orders from earlier
      const { data, error: qErr } = await supabase
        .from("orders")
        .select(ORDER_SELECT)
        .eq("branch_name", branchName)
        .neq("status", "merged")
        .or(`created_at.gte.${startUtc},status.in.(cooking,on_table)`)
        .order("created_at", { ascending: false });

      if (qErr) throw qErr;
      const list = (data || []) as unknown as Order[];

      // Detect newly added unprinted kitchen batches after initial load
      if (hasLoadedOnce.current) {
        let shouldChime = false;
        for (const o of list) {
          if (o.status !== "cooking") continue;
          const unprinted = (o.items || []).filter(
            (it) => !it.kitchen_printed && !["voided", "declined"].includes(it.status || "")
          );
          if (unprinted.length === 0) continue;

          const maxBatch = Math.max(...unprinted.map((it) => it.batch_number || 1));
          const key = `${o.id}:b${maxBatch}:${unprinted.map((u) => u.id).join(",")}`;
          if (!handledPrintKeys.current.has(key)) {
            handledPrintKeys.current.add(key);
            shouldChime = true;
            if (onNewKitchenBatchRef.current) {
              onNewKitchenBatchRef.current(o, unprinted, maxBatch > 1);
            }
          }
        }
        if (shouldChime && enableSoundRef.current) {
          playChime();
        }
      } else {
        // Seed handled keys so existing orders don't auto-print on fresh open
        for (const o of list) {
          const unprinted = (o.items || []).filter(
            (it) => !it.kitchen_printed && !["voided", "declined"].includes(it.status || "")
          );
          if (unprinted.length > 0) {
            const maxBatch = Math.max(...unprinted.map((it) => it.batch_number || 1));
            handledPrintKeys.current.add(`${o.id}:b${maxBatch}:${unprinted.map((u) => u.id).join(",")}`);
          }
        }
        hasLoadedOnce.current = true;
      }

      setOrders(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat pesanan.");
    } finally {
      setIsLoading(false);
    }
  }, [enabled, branchName]);

  // Reset seeded state when switching branches
  useEffect(() => {
    hasLoadedOnce.current = false;
    handledPrintKeys.current.clear();
  }, [branchName]);

  useEffect(() => {
    if (!enabled || !branchName) return;
    fetchOrders();

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        fetchOrders();
      }, 250);
    };

    const channel = supabase
      .channel(`pos-orders-${branchName}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "orders",
          filter: `branch_name=eq.${branchName}`,
        },
        scheduleRefresh
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "order_items",
        },
        scheduleRefresh
      )
      .subscribe((status) => {
        setIsConnected(status === "SUBSCRIBED");
      });

    // Refresh when phone wakes up / tab becomes visible
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        fetchOrders();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    // Lightweight safety net every 45s in case mobile OS suspends WebSocket
    const safetyInterval = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchOrders();
      }
    }, 45000);

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      clearInterval(safetyInterval);
      document.removeEventListener("visibilitychange", onVisibility);
      supabase.removeChannel(channel);
    };
  }, [enabled, branchName, fetchOrders]);

  return {
    orders,
    isLoading,
    error,
    isConnected,
    refresh: fetchOrders,
  };
}
