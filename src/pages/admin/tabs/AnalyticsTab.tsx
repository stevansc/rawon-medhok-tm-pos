import React, { useState, useMemo } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import {
  TrendingUp,
  ShoppingBag,
  Percent,
  RotateCcw,
  ArrowUpDown,
  Award,
  Wallet,
  Banknote,
  Receipt,
  Plus,
} from "lucide-react";
import { AdminAnalytics } from "../../../types/pos";
import { formatBranchName, formatRupiah } from "../../../utils/format";
import { EXPENSE_CATEGORY_META } from "./ExpensesTab";

const COLORS = ["#ea580c", "#059669", "#2563eb", "#7c3aed", "#d97706", "#57534e"];

interface AnalyticsTabProps {
  analytics: AdminAnalytics;
  isLoading: boolean;
  onOpenExpenses?: () => void;
}

export default function AnalyticsTab({ analytics, isLoading, onOpenExpenses }: AnalyticsTabProps) {
  const [sortBy, setSortBy] = useState<"qty_sold" | "revenue" | "profit" | "margin_pct">("qty_sold");
  const [chartMode, setChartMode] = useState<"accrual" | "cashflow">("accrual");
  const { summary, daily_trend, by_channel, by_payment, by_hour, dish_performance } = analytics;
  const expensesByCategory = analytics.expenses_by_category || [];

  const operatingExpenses = Number(summary.operating_expenses || 0);
  const rawMaterialSpend = Number(summary.raw_material_spend || 0);
  const totalExpenses = Number(summary.total_expenses || 0);
  const netProfit =
    summary.net_profit !== undefined
      ? Number(summary.net_profit)
      : Number(summary.gross_profit || 0) - operatingExpenses;
  const netMarginPct =
    summary.net_margin_pct !== undefined
      ? Number(summary.net_margin_pct)
      : Number(summary.net_sales || 0) > 0
      ? Number(((netProfit / Number(summary.net_sales)) * 100).toFixed(1))
      : 0;
  const cashFlowNet =
    summary.cash_flow_net !== undefined
      ? Number(summary.cash_flow_net)
      : Number(summary.net_sales || 0) - rawMaterialSpend - operatingExpenses;

  const sortedDishes = useMemo(() => {
    return [...(dish_performance || [])].sort((a, b) => Number(b[sortBy] || 0) - Number(a[sortBy] || 0));
  }, [dish_performance, sortBy]);

  const dailyFormatted = useMemo(
    () =>
      (daily_trend || []).map((d) => ({
        ...d,
        net_profit:
          d.net_profit !== undefined
            ? Number(d.net_profit)
            : Number(d.profit || 0) - Number(d.operating_expenses || 0),
        cash_flow:
          d.cash_flow !== undefined
            ? Number(d.cash_flow)
            : Number(d.revenue || 0) -
              Number(d.operating_expenses || 0) -
              Number(d.raw_material_spend || 0),
        label: new Date(`${d.date}T00:00:00+07:00`).toLocaleDateString("id-ID", {
          day: "2-digit",
          month: "short",
        }),
      })),
    [daily_trend]
  );

  const hourFormatted = useMemo(() => {
    const map = new Map<number, { orders: number; revenue: number }>();
    (by_hour || []).forEach((h) => map.set(h.hour, { orders: h.orders, revenue: Number(h.revenue) }));
    return Array.from({ length: 18 }, (_, idx) => {
      const hour = idx + 6; // 06:00 - 23:00 WIB
      const found = map.get(hour);
      return {
        label: `${String(hour).padStart(2, "0")}:00`,
        orders: found?.orders || 0,
        revenue: found?.revenue || 0,
      };
    });
  }, [by_hour]);

  if (isLoading) {
    return (
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 animate-pulse">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-28 bg-white rounded-2xl border border-stone-200" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Hybrid KPI Cards (6 cards) */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold text-stone-500 uppercase">
            <span>Omzet Bersih</span>
            <TrendingUp className="w-4 h-4 text-orange-600" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-stone-900 mt-2">
            {formatRupiah(summary.net_sales)}
          </div>
          <div className="text-[11px] text-stone-500 mt-1">
            Bruto {formatRupiah(summary.gross_sales)} • {summary.order_count} order • Avg {formatRupiah(summary.avg_order_value)}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold text-stone-500 uppercase">
            <span>Laba Kotor (Margin Menu)</span>
            <Percent className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-stone-900 mt-2">
            {formatRupiah(summary.gross_profit)}
          </div>
          <div className="text-[11px] text-stone-500 mt-1">
            Margin <strong className="text-emerald-700">{summary.margin_pct}%</strong> • HPP {formatRupiah(summary.total_cogs)}
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenExpenses}
          className="text-left bg-white rounded-2xl border border-amber-200 hover:border-amber-400 p-4 shadow-xs transition active:scale-[0.99]"
        >
          <div className="flex items-center justify-between text-xs font-bold text-amber-700 uppercase">
            <span>Biaya Operasional & Kemasan</span>
            <Receipt className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-amber-900 mt-2">
            {formatRupiah(operatingExpenses)}
          </div>
          <div className="text-[11px] text-stone-500 mt-1">
            {summary.operating_expense_count || 0} catatan di luar HPP {onOpenExpenses ? "• Kelola →" : ""}
          </div>
        </button>

        <div
          className={`rounded-2xl border p-4 shadow-xs ${
            netProfit >= 0
              ? "bg-emerald-50/70 border-emerald-300"
              : "bg-red-50 border-red-300"
          }`}
        >
          <div
            className={`flex items-center justify-between text-xs font-bold uppercase ${
              netProfit >= 0 ? "text-emerald-800" : "text-red-700"
            }`}
          >
            <span>Laba Bersih (Akrual)</span>
            <Wallet className={`w-4 h-4 ${netProfit >= 0 ? "text-emerald-600" : "text-red-600"}`} />
          </div>
          <div
            className={`text-xl sm:text-2xl font-black mt-2 ${
              netProfit >= 0 ? "text-emerald-800" : "text-red-700"
            }`}
          >
            {formatRupiah(netProfit)}
          </div>
          <div className="text-[11px] text-stone-600 mt-1">
            Margin bersih <strong>{netMarginPct}%</strong> • Laba Kotor − Operasional
          </div>
        </div>

        <div
          className={`rounded-2xl border p-4 shadow-xs ${
            cashFlowNet >= 0
              ? "bg-indigo-50/70 border-indigo-300"
              : "bg-red-50 border-red-300"
          }`}
        >
          <div
            className={`flex items-center justify-between text-xs font-bold uppercase ${
              cashFlowNet >= 0 ? "text-indigo-800" : "text-red-700"
            }`}
          >
            <span>Arus Kas Riil (Cash-Basis)</span>
            <Banknote className={`w-4 h-4 ${cashFlowNet >= 0 ? "text-indigo-600" : "text-red-600"}`} />
          </div>
          <div
            className={`text-xl sm:text-2xl font-black mt-2 ${
              cashFlowNet >= 0 ? "text-indigo-900" : "text-red-700"
            }`}
          >
            {formatRupiah(cashFlowNet)}
          </div>
          <div className="text-[11px] text-stone-600 mt-1">
            Belanja Bahan {formatRupiah(rawMaterialSpend)} • Ops {formatRupiah(operatingExpenses)}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold text-stone-500 uppercase">
            <span>Diskon & Refund</span>
            <RotateCcw className="w-4 h-4 text-red-500" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-red-600 mt-2">
            {formatRupiah(Number(summary.total_discounts || 0) + Number(summary.total_refunds || 0))}
          </div>
          <div className="text-[11px] text-stone-500 mt-1 flex items-center gap-1.5">
            <ShoppingBag className="w-3 h-3 text-stone-400" />
            {summary.void_count} batal • {summary.refund_count} refund
          </div>
        </div>
      </div>

      {/* Daily Trend Chart */}
      <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
          <h3 className="font-black text-sm text-stone-900">Tren Penjualan & Laba Harian</h3>
          <div className="flex gap-1 bg-stone-100 p-1 rounded-xl w-fit">
            <button
              type="button"
              onClick={() => setChartMode("accrual")}
              className={`px-3 py-1 rounded-lg text-[11px] font-bold transition ${
                chartMode === "accrual" ? "bg-emerald-600 text-white" : "text-stone-600"
              }`}
            >
              Laba Bersih (Akrual)
            </button>
            <button
              type="button"
              onClick={() => setChartMode("cashflow")}
              className={`px-3 py-1 rounded-lg text-[11px] font-bold transition ${
                chartMode === "cashflow" ? "bg-indigo-600 text-white" : "text-stone-600"
              }`}
            >
              Arus Kas Riil
            </button>
          </div>
        </div>
        {dailyFormatted.length === 0 ? (
          <div className="py-12 text-center text-sm text-stone-400">Belum ada data pada rentang tanggal ini.</div>
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dailyFormatted} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#ea580c" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#ea580c" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="profGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#059669" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#059669" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="cfGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.26} />
                    <stop offset="95%" stopColor="#4f46e5" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="#78716c" />
                <YAxis
                  tick={{ fontSize: 11 }}
                  stroke="#78716c"
                  tickFormatter={(v) => (v >= 1000000 || v <= -1000000 ? `${(v / 1000000).toFixed(1)}jt` : `${Math.round(v / 1000)}rb`)}
                />
                <Tooltip formatter={(value: number) => formatRupiah(value)} />
                <Area
                  type="monotone"
                  dataKey="revenue"
                  name="Omzet"
                  stroke="#ea580c"
                  strokeWidth={2.5}
                  fill="url(#revGrad)"
                />
                {chartMode === "accrual" ? (
                  <>
                    <Area
                      type="monotone"
                      dataKey="profit"
                      name="Laba Kotor"
                      stroke="#d97706"
                      strokeWidth={1.75}
                      strokeDasharray="4 4"
                      fill="none"
                    />
                    <Area
                      type="monotone"
                      dataKey="net_profit"
                      name="Laba Bersih"
                      stroke="#059669"
                      strokeWidth={2.5}
                      fill="url(#profGrad)"
                    />
                  </>
                ) : (
                  <Area
                    type="monotone"
                    dataKey="cash_flow"
                    name="Arus Kas Riil"
                    stroke="#4f46e5"
                    strokeWidth={2.5}
                    fill="url(#cfGrad)"
                  />
                )}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Expense Breakdown Card */}
      <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-black text-sm text-stone-900">Rincian Biaya & Pengeluaran</h3>
            <p className="text-[11px] text-stone-500">
              Total tercatat: <strong>{formatRupiah(totalExpenses)}</strong> (Operasional {formatRupiah(operatingExpenses)} • Bahan Baku {formatRupiah(rawMaterialSpend)})
            </p>
          </div>
          {onOpenExpenses && (
            <button
              type="button"
              onClick={onOpenExpenses}
              className="px-3 py-1.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold flex items-center gap-1 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Catat Biaya
            </button>
          )}
        </div>

        {expensesByCategory.length === 0 ? (
          <p className="text-xs text-stone-400 py-4 text-center">
            Belum ada biaya atau belanja stok tercatat pada periode ini.
          </p>
        ) : (
          <div className="space-y-2.5">
            {expensesByCategory.map((row) => {
              const meta = EXPENSE_CATEGORY_META[row.category] || EXPENSE_CATEGORY_META.lainnya;
              const pct = totalExpenses > 0 ? Math.round((Number(row.total) / totalExpenses) * 100) : 0;
              const isRaw = row.category === "bahan_baku";
              return (
                <div key={row.category} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                      <span className="font-bold text-stone-800">{meta.label}</span>
                      <span className="text-stone-400">({row.count}x)</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                          isRaw
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {isRaw ? "Arus Kas" : "Operasional"}
                      </span>
                    </div>
                    <span className="font-black text-stone-900 shrink-0">
                      {formatRupiah(row.total)} <span className="text-stone-400 font-normal">({pct}%)</span>
                    </span>
                  </div>
                  <div className="h-2 bg-stone-100 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.max(2, pct)}%`,
                        backgroundColor: meta.barColor,
                      }}
                    />
                  </div>
                  {isRaw && (
                    <p className="text-[10px] text-stone-400">
                      Tidak mengurangi Laba Bersih karena sudah dihitung dalam HPP menu terjual.
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Channel & Payment Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-xs space-y-3">
          <h3 className="font-black text-sm text-stone-900">Penjualan per Channel</h3>
          {by_channel.length === 0 ? (
            <p className="text-sm text-stone-400 py-8 text-center">Belum ada transaksi.</p>
          ) : (
            <div className="space-y-2.5">
              {by_channel.map((ch, idx) => {
                const pct = summary.net_sales > 0 ? Math.round((Number(ch.revenue) / summary.net_sales) * 100) : 0;
                return (
                  <div key={ch.channel} className="space-y-1">
                    <div className="flex justify-between text-xs font-bold">
                      <span className="text-stone-800">
                        {ch.channel} <span className="text-stone-400 font-normal">({ch.orders} order)</span>
                      </span>
                      <span className="text-stone-900">
                        {formatRupiah(ch.revenue)} <span className="text-stone-400">({pct}%)</span>
                      </span>
                    </div>
                    <div className="h-2.5 bg-stone-100 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${Math.max(2, pct)}%`,
                          backgroundColor: COLORS[idx % COLORS.length],
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-xs">
          <h3 className="font-black text-sm text-stone-900 mb-2">Metode Pembayaran</h3>
          {by_payment.length === 0 ? (
            <p className="text-sm text-stone-400 py-8 text-center">Belum ada transaksi.</p>
          ) : (
            <div className="flex flex-col sm:flex-row items-center gap-4">
              <div className="h-44 w-44 shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={by_payment}
                      dataKey="revenue"
                      nameKey="method"
                      innerRadius={42}
                      outerRadius={72}
                      paddingAngle={2}
                    >
                      {by_payment.map((entry, idx) => (
                        <Cell key={entry.method} fill={COLORS[idx % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(value: number) => formatRupiah(value)} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex-1 w-full space-y-2">
                {by_payment.map((p, idx) => (
                  <div key={p.method} className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: COLORS[idx % COLORS.length] }}
                      />
                      <span className="font-bold text-stone-700">{p.method}</span>
                    </div>
                    <div className="text-right">
                      <div className="font-black text-stone-900">{formatRupiah(p.revenue)}</div>
                      <div className="text-[10px] text-stone-400">{p.orders} transaksi</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Peak Hours */}
      <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-xs">
        <h3 className="font-black text-sm text-stone-900 mb-3">Jam Ramai Pelanggan (WIB)</h3>
        <div className="h-48 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={hourFormatted} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
              <XAxis dataKey="label" tick={{ fontSize: 10 }} stroke="#78716c" interval={1} />
              <YAxis tick={{ fontSize: 10 }} stroke="#78716c" allowDecimals={false} />
              <Tooltip
                formatter={(val: number, name: string) =>
                  name === "revenue" ? formatRupiah(val) : `${val} order`
                }
              />
              <Bar dataKey="orders" name="Jumlah Order" fill="#ea580c" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Dish Performance Table */}
      <div className="bg-white rounded-2xl border border-stone-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-stone-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Award className="w-5 h-5 text-orange-600" />
            <h3 className="font-black text-sm text-stone-900">Performa & Margin Menu</h3>
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <ArrowUpDown className="w-3.5 h-3.5 text-stone-400 shrink-0" />
            {[
              { id: "qty_sold", label: "Terlaris" },
              { id: "revenue", label: "Omzet" },
              { id: "profit", label: "Laba" },
              { id: "margin_pct", label: "Margin %" },
            ].map((s) => (
              <button
                key={s.id}
                onClick={() => setSortBy(s.id as typeof sortBy)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap ${
                  sortBy === s.id ? "bg-stone-900 text-white" : "bg-stone-100 text-stone-600"
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-stone-50 text-stone-500 uppercase text-[10px] font-bold border-b border-stone-200">
              <tr>
                <th className="py-2.5 px-4">Menu</th>
                <th className="py-2.5 px-3 text-right">Terjual</th>
                <th className="py-2.5 px-3 text-right">Omzet</th>
                <th className="py-2.5 px-3 text-right">Laba</th>
                <th className="py-2.5 px-4 text-right">Margin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {sortedDishes.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-stone-400">
                    Belum ada penjualan menu di periode ini.
                  </td>
                </tr>
              ) : (
                sortedDishes.slice(0, 40).map((d) => (
                  <tr key={`${d.id}-${d.branch_name}`} className="hover:bg-stone-50">
                    <td className="py-2.5 px-4">
                      <div className="font-bold text-stone-900">{d.name}</div>
                      <div className="text-[10px] text-stone-400">
                        {d.category} • {formatBranchName(d.branch_name)}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-black text-stone-800">{d.qty_sold}x</td>
                    <td className="py-2.5 px-3 text-right font-semibold">{formatRupiah(d.revenue)}</td>
                    <td className="py-2.5 px-3 text-right font-bold text-emerald-700">{formatRupiah(d.profit)}</td>
                    <td className="py-2.5 px-4 text-right">
                      <span
                        className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                          d.margin_pct >= 40
                            ? "bg-emerald-100 text-emerald-800"
                            : d.margin_pct >= 20
                            ? "bg-amber-100 text-amber-800"
                            : "bg-red-100 text-red-700"
                        }`}
                      >
                        {d.margin_pct}%
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
