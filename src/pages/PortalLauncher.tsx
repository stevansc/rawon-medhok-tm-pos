import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Banknote, ChefHat, ShieldCheck, Smartphone, UtensilsCrossed } from "lucide-react";
import { supabase } from "../lib/supabase";
import { Branch } from "../types/pos";
import { useAuth, getLastPortal } from "../hooks/useAuth";
import InstallAppBanner from "../components/InstallAppBanner";

export default function PortalLauncher({ autoRedirect = false }: { autoRedirect?: boolean }) {
  const auth = useAuth();
  const navigate = useNavigate();
  const [defaultBranch, setDefaultBranch] = useState("GAYUNG_SARI");

  useEffect(() => {
    supabase
      .from("branches")
      .select("name, tax_rate, color_theme")
      .order("name", { ascending: true })
      .then(({ data }) => {
        const list = (data || []) as Branch[];
        if (list.length > 0) {
          const preferred = list.find((b) => b.name === "GAYUNG_SARI") || list[0];
          setDefaultBranch(preferred.name);
        }
      });
  }, []);

  useEffect(() => {
    if (!autoRedirect || auth.isInitializing || !auth.user) return;
    const saved = getLastPortal();
    if (saved && saved !== "/" && saved !== "/portal") {
      navigate(saved, { replace: true });
      return;
    }
    if (auth.user.role === "cashier") {
      navigate(`/cashier/${auth.user.branch_name || defaultBranch}`, { replace: true });
    } else if (auth.user.role === "employee") {
      navigate(`/employee/${auth.user.branch_name || defaultBranch}`, { replace: true });
    } else if (auth.user.role === "admin") {
      navigate("/admin", { replace: true });
    }
  }, [autoRedirect, auth.isInitializing, auth.user, defaultBranch, navigate]);

  const portals = [
    {
      to: `/cashier/${auth.user?.branch_name || defaultBranch}`,
      title: "Kasir",
      desc: "Tagihan meja, pembayaran & cetak struk 58mm",
      icon: Banknote,
      color: "bg-emerald-600",
    },
    {
      to: `/employee/${auth.user?.branch_name || defaultBranch}`,
      title: "Dapur & Karyawan",
      desc: "Antrean masak realtime, catat pesanan & tiket dapur",
      icon: ChefHat,
      color: "bg-orange-600",
    },
    {
      to: "/admin",
      title: "Admin & Laporan",
      desc: "Analisis penjualan, menu, stok bahan & audit",
      icon: ShieldCheck,
      color: "bg-indigo-600",
    },
    {
      to: `/customer/${defaultBranch}/1`,
      title: "Menu Pelanggan (QR)",
      desc: "Tampilan pemesanan mandiri pelanggan di meja",
      icon: Smartphone,
      color: "bg-stone-800",
    },
  ];

  return (
    <div className="min-h-screen bg-stone-100 flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-2xl space-y-5">
        <div className="text-center space-y-2">
          <div className="w-16 h-16 bg-stone-900 text-orange-500 rounded-2xl flex items-center justify-center mx-auto shadow-lg border-2 border-orange-500">
            <UtensilsCrossed className="w-8 h-8" />
          </div>
          <h1 className="text-3xl font-black tracking-tight text-stone-900">Rawon TM POS</h1>
          <p className="text-sm text-stone-500">Pilih halaman kerja untuk memulai</p>
        </div>

        <InstallAppBanner />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {portals.map((p) => {
            const Icon = p.icon;
            return (
              <Link
                key={p.to}
                to={p.to}
                className="bg-white rounded-2xl border border-stone-200 p-5 shadow-xs hover:shadow-md hover:border-orange-300 transition flex items-center gap-4 active:scale-[0.98]"
              >
                <div className={`w-14 h-14 ${p.color} text-white rounded-2xl flex items-center justify-center shrink-0 shadow-sm`}>
                  <Icon className="w-7 h-7" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-lg font-black text-stone-900 leading-tight">{p.title}</h2>
                  <p className="text-xs text-stone-500 mt-1 leading-snug">{p.desc}</p>
                </div>
              </Link>
            );
          })}
        </div>

        <p className="text-center text-[11px] text-stone-400">
          Rawon TM POS v2 • Cepat, Realtime & Siap Cetak Bluetooth 58mm
        </p>
      </div>
    </div>
  );
}
