import React, { useState, useEffect, useCallback } from "react";
import {
  ShieldCheck,
  BarChart3,
  Receipt,
  Utensils,
  Package,
  Settings,
  LogOut,
  RefreshCw,
  Wallet,
} from "lucide-react";
import { supabase } from "../../lib/supabase";
import { getAdminCache, setAdminCache } from "../../lib/adminCache";
import { AdminAnalytics, Branch } from "../../types/pos";
import { useAuth, saveLastPortal } from "../../hooks/useAuth";
import { formatBranchName, getTodayWIBIsoDate } from "../../utils/format";
import { extractErrorMessage } from "../../utils/stock";
import LoginScreen from "../../components/LoginScreen";
import { useToast } from "../../components/ToastProvider";
import AnalyticsTab from "./tabs/AnalyticsTab";
import TransactionsTab from "./tabs/TransactionsTab";
import ExpensesTab from "./tabs/ExpensesTab";
import MenuManagerTab from "./tabs/MenuManagerTab";
import InventoryTab from "./tabs/InventoryTab";
import SettingsTab from "./tabs/SettingsTab";

type AdminTab = "analytics" | "transactions" | "expenses" | "menu" | "inventory" | "settings";

const EMPTY_ANALYTICS: AdminAnalytics = {
  summary: {
    gross_sales: 0,
    total_discounts: 0,
    total_refunds: 0,
    net_sales: 0,
    total_cogs: 0,
    gross_profit: 0,
    margin_pct: 0,
    operating_expenses: 0,
    raw_material_spend: 0,
    total_expenses: 0,
    operating_expense_count: 0,
    raw_material_count: 0,
    net_profit: 0,
    net_margin_pct: 0,
    cash_flow_net: 0,
    order_count: 0,
    avg_order_value: 0,
    void_count: 0,
    refund_count: 0,
  },
  daily_trend: [],
  expenses_by_category: [],
  by_channel: [],
  by_payment: [],
  by_hour: [],
  dish_performance: [],
  low_stock_alerts: [],
  recent_events: [],
  range: { start_date: "", end_date: "", branch_name: null },
};

export default function AdminPage() {
  const auth = useAuth(["admin"]);
  const { showToast } = useToast();

  const [tab, setTab] = useState<AdminTab>("analytics");
  const [branches, setBranches] = useState<Branch[]>(
    () => getAdminCache<Branch[]>("branches") || []
  );
  const [branchFilter, setBranchFilter] = useState("all");
  const [preset, setPreset] = useState<"today" | "yesterday" | "7d" | "30d" | "custom">("today");
  const [startDate, setStartDate] = useState(() => getTodayWIBIsoDate(0));
  const [endDate, setEndDate] = useState(() => getTodayWIBIsoDate(0));

  const cacheKey = `analytics_v2:${branchFilter}:${startDate}:${endDate}`;
  const [analytics, setAnalytics] = useState<AdminAnalytics>(
    () => getAdminCache<AdminAnalytics>(cacheKey) || EMPTY_ANALYTICS
  );
  const [isLoading, setIsLoading] = useState(false);
  const [hasData, setHasData] = useState(() => Boolean(getAdminCache<AdminAnalytics>(cacheKey)));

  useEffect(() => {
    if (auth.user) saveLastPortal("/admin");
  }, [auth.user]);

  const loadBranches = useCallback(async () => {
    const { data } = await supabase
      .from("branches")
      .select("name, tax_rate, color_theme, address, phone, receipt_footer")
      .order("name", { ascending: true });
    if (data) {
      setBranches(data as Branch[]);
      setAdminCache("branches", data);
    }
  }, []);

  const loadAnalytics = useCallback(async (force = false) => {
    if (!auth.isAuthenticated) return;
    const key = `analytics_v2:${branchFilter}:${startDate}:${endDate}`;
    const cached = getAdminCache<AdminAnalytics>(key);
    if (cached && !force) {
      setAnalytics(cached);
      setHasData(true);
    }
    setIsLoading(true);
    try {
      const { data, error } = await supabase.rpc("get_admin_analytics", {
        p_branch_name: branchFilter === "all" ? null : branchFilter,
        p_start_date: startDate,
        p_end_date: endDate,
      });
      if (error) throw error;
      const fresh = data as AdminAnalytics;
      setAnalytics(fresh);
      setHasData(true);
      setAdminCache(key, fresh);
    } catch (err) {
      if (!cached) {
        showToast(extractErrorMessage(err, "Gagal memuat analitik"), "error");
      }
    } finally {
      setIsLoading(false);
    }
  }, [auth.isAuthenticated, branchFilter, startDate, endDate, showToast]);

  // Background prefetch of Menu & Ingredients so tab switching is 0ms instant!
  const prefetchAdminTabs = useCallback(async () => {
    if (!auth.isAuthenticated) return;
    try {
      const [menuRes, catRes, ingRes, presetRes] = await Promise.all([
        supabase.rpc("get_branch_menu_staff", { p_branch_name: branchFilter === "all" ? "" : branchFilter }),
        supabase.from("menu_categories").select("name").order("name", { ascending: true }),
        branchFilter === "all"
          ? supabase.from("ingredients").select("*").order("branch_name").order("name")
          : supabase.from("ingredients").select("*").eq("branch_name", branchFilter).order("name"),
        supabase.from("expense_presets").select("*").order("sort_order", { ascending: true }).order("name", { ascending: true }),
      ]);
      if (menuRes.data) setAdminCache(`menu:${branchFilter}`, menuRes.data);
      if (catRes.data) setAdminCache("categories", catRes.data.map((c) => c.name as string).filter((c) => c !== "Deleted"));
      if (ingRes.data) setAdminCache(`ingredients:${branchFilter}`, ingRes.data);
      if (presetRes.data) setAdminCache("expense_presets", presetRes.data);
    } catch {
      // silent prefetch
    }
  }, [auth.isAuthenticated, branchFilter]);

  useEffect(() => {
    loadBranches();
  }, [loadBranches]);

  useEffect(() => {
    loadAnalytics(false);
  }, [loadAnalytics]);

  useEffect(() => {
    prefetchAdminTabs();
  }, [prefetchAdminTabs]);

  const applyPreset = (p: typeof preset) => {
    setPreset(p);
    if (p === "today") {
      const d = getTodayWIBIsoDate(0);
      setStartDate(d);
      setEndDate(d);
    } else if (p === "yesterday") {
      const d = getTodayWIBIsoDate(-1);
      setStartDate(d);
      setEndDate(d);
    } else if (p === "7d") {
      setStartDate(getTodayWIBIsoDate(-6));
      setEndDate(getTodayWIBIsoDate(0));
    } else if (p === "30d") {
      setStartDate(getTodayWIBIsoDate(-29));
      setEndDate(getTodayWIBIsoDate(0));
    }
  };

  if (auth.isInitializing) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-50">
        <div className="w-9 h-9 border-4 border-stone-200 border-t-indigo-600 rounded-full animate-spin" />
      </div>
    );
  }

  if (!auth.isAuthenticated) {
    return (
      <LoginScreen
        title="Admin Rawon TM"
        subtitle="Pusat Laporan & Pengaturan (ESB Core Style)"
        installAppName="Admin Rawon TM"
        icon={<ShieldCheck className="w-8 h-8 text-white" />}
        accentClass="bg-indigo-600"
        isLoggingIn={auth.isLoggingIn}
        error={auth.loginError}
        onLogin={auth.login}
        wrongRoleMessage={auth.isWrongRole ? "Halaman ini khusus akun Admin / Owner." : null}
        onLogoutWrongRole={auth.logout}
      />
    );
  }

  const lowCount = analytics.low_stock_alerts?.length || 0;

  return (
    <div className="min-h-screen bg-stone-100 flex flex-col">
      {/* Header */}
      <header className="bg-stone-900 text-white sticky top-0 z-30 border-b-2 border-indigo-500">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div>
            <h1 className="font-black text-base leading-tight">Admin Rawon TM</h1>
            <p className="text-[11px] text-stone-400">Halo, {auth.user?.username}</p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="bg-stone-800 border border-stone-700 text-white rounded-xl px-2.5 py-1.5 text-xs font-bold outline-none"
            >
              <option value="all">Semua Cabang</option>
              {branches.map((b) => (
                <option key={b.name} value={b.name}>
                  {formatBranchName(b.name)}
                </option>
              ))}
            </select>
            <button
              onClick={() => {
                loadAnalytics(true);
                prefetchAdminTabs();
              }}
              className="p-2 bg-stone-800 hover:bg-stone-700 rounded-xl text-stone-200"
              title="Segarkan Data"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? "animate-spin" : ""}`} />
            </button>
            <button
              onClick={auth.logout}
              className="p-2 bg-red-600/20 hover:bg-red-600/30 rounded-xl text-red-300"
              title="Keluar"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs (Low-stock count badge only on Stok Bahan tab) */}
        <div className="max-w-7xl mx-auto px-3 pb-2 flex gap-1.5 overflow-x-auto no-scrollbar">
          {[
            { id: "analytics", label: "Analisis", icon: BarChart3 },
            { id: "transactions", label: "Transaksi & Audit", icon: Receipt },
            { id: "expenses", label: "Biaya", icon: Wallet },
            { id: "menu", label: "Menu", icon: Utensils },
            { id: "inventory", label: "Stok Bahan", icon: Package, badge: lowCount },
            { id: "settings", label: "Pengaturan", icon: Settings },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id as AdminTab)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition ${
                  active ? "bg-indigo-600 text-white" : "text-stone-300 hover:bg-stone-800"
                }`}
              >
                <Icon className="w-4 h-4" />
                {t.label}
                {t.badge !== undefined && t.badge > 0 && (
                  <span className="px-1.5 py-0.5 bg-red-500 text-white rounded-full text-[9px] font-black">
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      <main className="max-w-7xl w-full mx-auto px-3 sm:px-4 py-4 space-y-4 pb-10">
        {/* Date Filter Bar for Analytics, Transactions & Expenses */}
        {(tab === "analytics" || tab === "transactions" || tab === "expenses") && (
          <div className="bg-white rounded-2xl border border-stone-200 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-xs">
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
              {[
                { id: "today", label: "Hari Ini" },
                { id: "yesterday", label: "Kemarin" },
                { id: "7d", label: "7 Hari" },
                { id: "30d", label: "30 Hari" },
                { id: "custom", label: "Pilih Tanggal" },
              ].map((p) => (
                <button
                  key={p.id}
                  onClick={() => applyPreset(p.id as typeof preset)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap ${
                    preset === p.id ? "bg-stone-900 text-white" : "bg-stone-100 text-stone-600"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5 text-xs">
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setPreset("custom");
                  setStartDate(e.target.value);
                }}
                className="rounded-lg border border-stone-300 px-2 py-1 font-semibold"
              />
              <span className="text-stone-400">s/d</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setPreset("custom");
                  setEndDate(e.target.value);
                }}
                className="rounded-lg border border-stone-300 px-2 py-1 font-semibold"
              />
            </div>
          </div>
        )}

        {tab === "analytics" && (
          <AnalyticsTab
            analytics={analytics}
            isLoading={isLoading && !hasData}
            onOpenExpenses={() => setTab("expenses")}
          />
        )}
        {tab === "transactions" && (
          <TransactionsTab
            branchFilter={branchFilter}
            startDate={startDate}
            endDate={endDate}
            recentEvents={analytics.recent_events}
            onRefreshAnalytics={() => loadAnalytics(true)}
          />
        )}
        {tab === "expenses" && (
          <ExpensesTab
            branches={branches}
            branchFilter={branchFilter}
            startDate={startDate}
            endDate={endDate}
            actorUsername={auth.user?.username || "admin"}
            onRefreshAnalytics={() => loadAnalytics(true)}
          />
        )}
        {tab === "menu" && <MenuManagerTab branches={branches} branchFilter={branchFilter} />}
        {tab === "inventory" && (
          <InventoryTab
            branches={branches}
            branchFilter={branchFilter}
            onRefreshAnalytics={() => loadAnalytics(true)}
          />
        )}
        {tab === "settings" && (
          <SettingsTab branches={branches} onBranchesChanged={loadBranches} />
        )}
      </main>
    </div>
  );
}
