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
import { TrendingUp, ShoppingBag, Percent, RotateCcw, ArrowUpDown, Award } from "lucide-react";
import { AdminAnalytics } from "../../../types/pos";
import { formatBranchName, formatRupiah } from "../../../utils/format";

const COLORS = ["#ea580c", "#059669", "#2563eb", "#7c3aed", "#d97706", "#57534e"];

interface AnalyticsTabProps {
  analytics: AdminAnalytics;
  isLoading: boolean;
}

export default function AnalyticsTab({ analytics, isLoading }: AnalyticsTabProps) {
  const [sortBy, setSortBy] = useState<"qty_sold" | "revenue" | "profit" | "margin_pct">("qty_sold");
  const { summary, daily_trend, by_channel, by_payment, by_hour, dish_performance } = analytics;

  const sortedDishes = useMemo(() => {
    return [...(dish_performance || [])].sort((a, b) => Number(b[sortBy] || 0) - Number(a[sortBy] || 0));
  }, [dish_performance, sortBy]);

  const dailyFormatted = useMemo(
    () =>
      (daily_trend || []).map((d) => ({
        ...d,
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
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 animate-pulse">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-28 bg-white rounded-2xl border border-stone-200" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold text-stone-500 uppercase">
            <span>Omzet Bersih</span>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-stone-900 mt-2">
            {formatRupiah(summary.net_sales)}
          </div>
          <div className="text-[11px] text-stone-500 mt-1">
            Bruto {formatRupiah(summary.gross_sales)}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold text-stone-500 uppercase">
            <span>Laba Kotor</span>
            <Percent className="w-4 h-4 text-orange-600" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-emerald-700 mt-2">
            {formatRupiah(summary.gross_profit)}
          </div>
          <div className="text-[11px] text-stone-500 mt-1">
            Margin <strong className="text-emerald-700">{summary.margin_pct}%</strong> • HPP {formatRupiah(summary.total_cogs)}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold text-stone-500 uppercase">
            <span>Transaksi</span>
            <ShoppingBag className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-stone-900 mt-2">
            {summary.order_count} order
          </div>
          <div className="text-[11px] text-stone-500 mt-1">
            Rata-rata {formatRupiah(summary.avg_order_value)}/order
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
          <div className="text-[11px] text-stone-500 mt-1">
            {summary.void_count} batal • {summary.refund_count} refund
          </div>
        </div>
      </div>

      {/* Daily Trend Chart */}
      <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-xs">
        <h3 className="font-black text-sm text-stone-900 mb-3">Tren Penjualan & Laba Harian</h3>
        {dailyFormatted.length === 0 ? (
          <div className="py-12 text-center text-sm text-stone-400">Belum ada data pada rentang tanggal ini.</div>
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dailyFormatted} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#ea580c" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#ea580c" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="profGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#059669" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#059669" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="#78716c" />
                <YAxis
                  tick={{ fontSize: 11 }}
                  stroke="#78716c"
                  tickFormatter={(v) => (v >= 1000000 ? `${(v / 1000000).toFixed(1)}jt` : `${Math.round(v / 1000)}rb`)}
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
                <Area
                  type="monotone"
                  dataKey="profit"
                  name="Laba"
                  stroke="#059669"
                  strokeWidth={2.5}
                  fill="url(#profGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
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
