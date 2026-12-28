import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  Plus,
  Search,
  Edit3,
  Trash2,
  X,
  Wallet,
  ListChecks,
  Package,
  Calendar,
} from "lucide-react";
import { supabase } from "../../../lib/supabase";
import { getAdminCache, setAdminCache } from "../../../lib/adminCache";
import {
  Branch,
  ExpenseCategory,
  ExpensePreset,
  ExpenseRecord,
} from "../../../types/pos";
import {
  formatBranchName,
  formatRupiah,
  getTodayWIBIsoDate,
} from "../../../utils/format";
import { extractErrorMessage } from "../../../utils/stock";
import { useModalBackButton } from "../../../hooks/useModalBackButton";
import { useToast } from "../../../components/ToastProvider";

export const EXPENSE_CATEGORY_META: Record<
  ExpenseCategory,
  { label: string; shortLabel: string; badgeClass: string; barColor: string }
> = {
  kemasan: {
    label: "Kemasan & Habis Pakai",
    shortLabel: "Kemasan",
    badgeClass: "bg-amber-100 text-amber-800 border-amber-200",
    barColor: "#d97706",
  },
  gaji: {
    label: "Gaji Karyawan",
    shortLabel: "Gaji",
    badgeClass: "bg-indigo-100 text-indigo-800 border-indigo-200",
    barColor: "#4f46e5",
  },
  utilitas: {
    label: "Utilitas & Iuran",
    shortLabel: "Utilitas",
    badgeClass: "bg-sky-100 text-sky-800 border-sky-200",
    barColor: "#0284c7",
  },
  peralatan: {
    label: "Perawatan & Peralatan",
    shortLabel: "Peralatan",
    badgeClass: "bg-purple-100 text-purple-800 border-purple-200",
    barColor: "#7c3aed",
  },
  bahan_baku: {
    label: "Bahan Baku (Arus Kas)",
    shortLabel: "Bahan Baku",
    badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200",
    barColor: "#059669",
  },
  operasional: {
    label: "Operasional Lain",
    shortLabel: "Operasional",
    badgeClass: "bg-stone-200 text-stone-800 border-stone-300",
    barColor: "#57534e",
  },
  lainnya: {
    label: "Lainnya",
    shortLabel: "Lainnya",
    badgeClass: "bg-stone-100 text-stone-700 border-stone-200",
    barColor: "#78716c",
  },
};

const ALL_CATEGORIES: ExpenseCategory[] = [
  "kemasan",
  "gaji",
  "utilitas",
  "peralatan",
  "bahan_baku",
  "operasional",
  "lainnya",
];

const PRESET_CATEGORIES: Array<Exclude<ExpenseCategory, "bahan_baku">> = [
  "kemasan",
  "gaji",
  "utilitas",
  "peralatan",
  "operasional",
  "lainnya",
];

function formatDateID(isoDate: string): string {
  if (!isoDate) return "-";
  const d = new Date(`${isoDate}T00:00:00+07:00`);
  return d.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

interface ExpensesTabProps {
  branches: Branch[];
  branchFilter: string;
  startDate: string;
  endDate: string;
  actorUsername: string;
  onRefreshAnalytics: () => void;
}

export default function ExpensesTab({
  branches,
  branchFilter,
  startDate,
  endDate,
  actorUsername,
  onRefreshAnalytics,
}: ExpensesTabProps) {
  const { showToast } = useToast();
  const [view, setView] = useState<"list" | "presets">("list");

  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [presets, setPresets] = useState<ExpensePreset[]>(
    () => getAdminCache<ExpensePreset[]>("expense_presets") || []
  );
  const [loading, setLoading] = useState(false);

  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState<"all" | ExpenseCategory>("all");

  const [presetSearch, setPresetSearch] = useState("");
  const [presetCatFilter, setPresetCatFilter] = useState<
    "all" | Exclude<ExpenseCategory, "bahan_baku">
  >("all");

  // Add/Edit Expense Modal
  const [expenseModal, setExpenseModal] = useState<{
    id?: number;
    branch_name: string;
    expense_date: string;
    category: ExpenseCategory;
    item_name: string;
    amount: string;
    note: string;
    selectedPresetId?: number;
    selectedPresetDefault?: number;
    saveAsPresetDefault: boolean;
    stock_adjustment_id?: number | null;
  } | null>(null);
  const [modalPresetSearch, setModalPresetSearch] = useState("");
  const [modalPresetCat, setModalPresetCat] = useState<
    "all" | Exclude<ExpenseCategory, "bahan_baku">
  >("all");
  const [saving, setSaving] = useState(false);

  // Add/Edit Preset Modal
  const [presetModal, setPresetModal] = useState<{
    id?: number;
    name: string;
    category: Exclude<ExpenseCategory, "bahan_baku">;
    default_amount: string;
    sort_order: string;
  } | null>(null);

  useModalBackButton(Boolean(expenseModal), () => setExpenseModal(null));
  useModalBackButton(Boolean(presetModal), () => setPresetModal(null));

  const loadExpenses = useCallback(async () => {
    setLoading(true);
    let q = supabase
      .from("expenses")
      .select("*")
      .gte("expense_date", startDate)
      .lte("expense_date", endDate)
      .order("expense_date", { ascending: false })
      .order("created_at", { ascending: false });
    if (branchFilter !== "all") {
      q = q.eq("branch_name", branchFilter);
    }
    const { data, error } = await q;
    if (error) showToast(extractErrorMessage(error, "Gagal memuat catatan biaya"), "error");
    else setExpenses((data || []) as ExpenseRecord[]);
    setLoading(false);
  }, [branchFilter, startDate, endDate, showToast]);

  const loadPresets = useCallback(async () => {
    const { data, error } = await supabase
      .from("expense_presets")
      .select("*")
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true });
    if (error) showToast(extractErrorMessage(error, "Gagal memuat preset biaya"), "error");
    else if (data) {
      setPresets(data as ExpensePreset[]);
      setAdminCache("expense_presets", data);
    }
  }, [showToast]);

  useEffect(() => {
    loadExpenses();
  }, [loadExpenses]);

  useEffect(() => {
    loadPresets();
  }, [loadPresets]);

  const totals = useMemo(() => {
    let operating = 0;
    let rawMaterial = 0;
    for (const e of expenses) {
      const amt = Number(e.amount || 0);
      if (e.category === "bahan_baku") rawMaterial += amt;
      else operating += amt;
    }
    return {
      operating,
      rawMaterial,
      total: operating + rawMaterial,
    };
  }, [expenses]);

  const filteredExpenses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return expenses.filter((e) => {
      if (catFilter !== "all" && e.category !== catFilter) return false;
      if (
        q &&
        !e.item_name.toLowerCase().includes(q) &&
        !(e.note || "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [expenses, search, catFilter]);

  const filteredPresets = useMemo(() => {
    const q = presetSearch.trim().toLowerCase();
    return presets.filter((p) => {
      if (presetCatFilter !== "all" && p.category !== presetCatFilter) return false;
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [presets, presetSearch, presetCatFilter]);

  const modalFilteredPresets = useMemo(() => {
    const q = modalPresetSearch.trim().toLowerCase();
    return presets.filter((p) => {
      if (!p.is_active) return false;
      if (modalPresetCat !== "all" && p.category !== modalPresetCat) return false;
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [presets, modalPresetSearch, modalPresetCat]);

  const openNewExpense = () => {
    const defaultBranch =
      branchFilter !== "all"
        ? branchFilter
        : branches[0]?.name || "GAYUNG_SARI";
    setModalPresetSearch("");
    setModalPresetCat("all");
    setExpenseModal({
      branch_name: defaultBranch,
      expense_date: getTodayWIBIsoDate(0),
      category: "kemasan",
      item_name: "",
      amount: "",
      note: "",
      saveAsPresetDefault: false,
    });
  };

  const openEditExpense = (rec: ExpenseRecord) => {
    setExpenseModal({
      id: rec.id,
      branch_name: rec.branch_name,
      expense_date: rec.expense_date,
      category: rec.category,
      item_name: rec.item_name,
      amount: String(Number(rec.amount || 0)),
      note: rec.note || "",
      saveAsPresetDefault: false,
      stock_adjustment_id: rec.stock_adjustment_id,
    });
  };

  const selectPresetInModal = (p: ExpensePreset) => {
    setExpenseModal((prev) =>
      prev
        ? {
            ...prev,
            item_name: p.name,
            category: p.category,
            amount: Number(p.default_amount || 0) > 0 ? String(Number(p.default_amount)) : "",
            selectedPresetId: p.id,
            selectedPresetDefault: Number(p.default_amount || 0),
            saveAsPresetDefault: false,
          }
        : prev
    );
  };

  const handleSaveExpense = async () => {
    if (!expenseModal) return;
    const name = expenseModal.item_name.trim();
    const amt = Number(expenseModal.amount);
    if (!name) {
      showToast("Nama biaya / item wajib diisi", "warning");
      return;
    }
    if (expenseModal.category === "bahan_baku") {
      if (Number.isNaN(amt) || amt === 0) {
        showToast("Masukkan nominal yang valid (tidak boleh 0)", "warning");
        return;
      }
    } else if (Number.isNaN(amt) || amt <= 0) {
      showToast("Masukkan nominal biaya yang lebih dari 0", "warning");
      return;
    }
    if (!expenseModal.expense_date) {
      showToast("Pilih tanggal pengeluaran", "warning");
      return;
    }

    setSaving(true);
    try {
      if (expenseModal.id) {
        const { error } = await supabase
          .from("expenses")
          .update({
            branch_name: expenseModal.branch_name,
            expense_date: expenseModal.expense_date,
            category: expenseModal.category,
            item_name: name,
            amount: amt,
            note: expenseModal.note.trim() || null,
          })
          .eq("id", expenseModal.id);
        if (error) throw error;
        showToast("Catatan biaya diperbarui!", "success");
      } else {
        const { error } = await supabase.from("expenses").insert({
          branch_name: expenseModal.branch_name,
          expense_date: expenseModal.expense_date,
          category: expenseModal.category,
          item_name: name,
          amount: amt,
          note: expenseModal.note.trim() || null,
          actor_username: actorUsername,
        });
        if (error) throw error;

        if (expenseModal.saveAsPresetDefault && expenseModal.selectedPresetId) {
          await supabase
            .from("expense_presets")
            .update({ default_amount: amt })
            .eq("id", expenseModal.selectedPresetId);
          loadPresets();
        }
        showToast(`Biaya "${name}" (${formatRupiah(amt)}) dicatat!`, "success");
      }
      setExpenseModal(null);
      loadExpenses();
      onRefreshAnalytics();
    } catch (err) {
      showToast(extractErrorMessage(err, "Gagal menyimpan biaya"), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteExpense = async (rec: ExpenseRecord) => {
    const extra = rec.stock_adjustment_id
      ? "\n\nCatatan: Ini hanya menghapus catatan biaya di Pengeluaran (tidak mengubah stok fisik bahan baku)."
      : "";
    if (
      !confirm(
        `Hapus biaya "${rec.item_name}" (${formatRupiah(rec.amount)}) tanggal ${formatDateID(rec.expense_date)}?${extra}`
      )
    ) {
      return;
    }
    const { error } = await supabase.from("expenses").delete().eq("id", rec.id);
    if (error) {
      showToast(extractErrorMessage(error, "Gagal menghapus biaya"), "error");
      return;
    }
    showToast("Catatan biaya dihapus", "success");
    loadExpenses();
    onRefreshAnalytics();
  };

  const handleSavePreset = async () => {
    if (!presetModal) return;
    const name = presetModal.name.trim();
    const defAmt = Math.max(0, Number(presetModal.default_amount || 0));
    const sortOrder = Math.max(1, Number(presetModal.sort_order || 100));
    if (!name) {
      showToast("Nama preset wajib diisi", "warning");
      return;
    }
    setSaving(true);
    try {
      if (presetModal.id) {
        const { error } = await supabase
          .from("expense_presets")
          .update({
            name,
            category: presetModal.category,
            default_amount: defAmt,
            sort_order: sortOrder,
          })
          .eq("id", presetModal.id);
        if (error) throw error;
        showToast("Preset biaya diperbarui!", "success");
      } else {
        const { error } = await supabase.from("expense_presets").insert({
          name,
          category: presetModal.category,
          default_amount: defAmt,
          sort_order: sortOrder,
        });
        if (error) throw error;
        showToast("Preset biaya baru ditambahkan!", "success");
      }
      setPresetModal(null);
      loadPresets();
    } catch (err) {
      showToast(extractErrorMessage(err, "Gagal menyimpan preset"), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePreset = async (p: ExpensePreset) => {
    if (!confirm(`Hapus preset "${p.name}"?`)) return;
    const { error } = await supabase
      .from("expense_presets")
      .delete()
      .eq("id", p.id);
    if (error) {
      showToast(extractErrorMessage(error, "Gagal menghapus preset"), "error");
      return;
    }
    showToast("Preset dihapus", "success");
    loadPresets();
  };

  const showSaveDefaultCheckbox =
    expenseModal &&
    !expenseModal.id &&
    expenseModal.selectedPresetId &&
    Number(expenseModal.amount || 0) > 0 &&
    Number(expenseModal.amount) !== Number(expenseModal.selectedPresetDefault || 0);

  return (
    <div className="space-y-4">
      {/* Top Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white rounded-2xl border border-amber-200 p-4 shadow-xs">
          <div className="text-[11px] font-bold text-amber-700 uppercase">
            Biaya Operasional & Kemasan
          </div>
          <div className="text-xl font-black text-stone-900 mt-1">
            {formatRupiah(totals.operating)}
          </div>
          <div className="text-[11px] text-stone-500 mt-0.5">
            Mengurangi Laba Bersih & Arus Kas
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-emerald-200 p-4 shadow-xs">
          <div className="text-[11px] font-bold text-emerald-700 uppercase">
            Belanja Bahan Baku
          </div>
          <div className="text-xl font-black text-stone-900 mt-1">
            {formatRupiah(totals.rawMaterial)}
          </div>
          <div className="text-[11px] text-stone-500 mt-0.5">
            Hanya dihitung di Arus Kas Riil (anti dobel HPP)
          </div>
        </div>

        <div className="bg-stone-900 text-white rounded-2xl p-4 shadow-xs">
          <div className="text-[11px] font-bold text-stone-300 uppercase">
            Total Pengeluaran Periode
          </div>
          <div className="text-xl font-black mt-1">
            {formatRupiah(totals.total)}
          </div>
          <div className="text-[11px] text-stone-400 mt-0.5">
            {expenses.length} catatan • {formatDateID(startDate)}
            {startDate !== endDate ? ` s/d ${formatDateID(endDate)}` : ""}
          </div>
        </div>
      </div>

      {/* Sub-view Toolbar */}
      <div className="flex flex-col sm:flex-row gap-2 sm:items-center justify-between">
        <div className="flex gap-2">
          <button
            onClick={() => setView("list")}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 ${
              view === "list"
                ? "bg-stone-900 text-white border-stone-900"
                : "bg-white text-stone-600 border-stone-200"
            }`}
          >
            <Wallet className="w-3.5 h-3.5" />
            Daftar Pengeluaran ({expenses.length})
          </button>
          <button
            onClick={() => setView("presets")}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 ${
              view === "presets"
                ? "bg-stone-900 text-white border-stone-900"
                : "bg-white text-stone-600 border-stone-200"
            }`}
          >
            <ListChecks className="w-3.5 h-3.5" />
            Preset Biaya ({presets.length})
          </button>
        </div>

        {view === "list" ? (
          <button
            onClick={openNewExpense}
            className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Catat Biaya
          </button>
        ) : (
          <button
            onClick={() =>
              setPresetModal({
                name: "",
                category: "kemasan",
                default_amount: "0",
                sort_order: String(presets.length + 1),
              })
            }
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Tambah Preset Baru
          </button>
        )}
      </div>

      {view === "list" ? (
        <>
          {/* Filter bar */}
          <div className="space-y-2">
            <div className="relative">
              <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama biaya atau catatan..."
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white border border-stone-200 text-sm outline-none focus:border-orange-500"
              />
            </div>
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              <button
                onClick={() => setCatFilter("all")}
                className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border ${
                  catFilter === "all"
                    ? "bg-stone-900 text-white border-stone-900"
                    : "bg-white text-stone-600 border-stone-200"
                }`}
              >
                Semua ({expenses.length})
              </button>
              {ALL_CATEGORIES.map((cat) => {
                const count = expenses.filter((e) => e.category === cat).length;
                if (count === 0 && catFilter !== cat) return null;
                return (
                  <button
                    key={cat}
                    onClick={() => setCatFilter(cat)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border ${
                      catFilter === cat
                        ? "bg-stone-900 text-white border-stone-900"
                        : "bg-white text-stone-600 border-stone-200"
                    }`}
                  >
                    {EXPENSE_CATEGORY_META[cat].shortLabel} ({count})
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-xs">
            {loading ? (
              <div className="py-12 text-center text-sm text-stone-400">
                Memuat catatan biaya...
              </div>
            ) : filteredExpenses.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-2">
                <p className="text-sm font-bold text-stone-500">
                  Belum ada catatan biaya pada periode ini.
                </p>
                <p className="text-xs text-stone-400">
                  Catat gaji karyawan, listrik, kemasan, atau belanja bahan baku agar Laba Bersih & Arus Kas lebih akurat.
                </p>
                <button
                  onClick={openNewExpense}
                  className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 bg-orange-600 text-white rounded-xl text-xs font-bold"
                >
                  <Plus className="w-4 h-4" />
                  Catat Biaya Pertama
                </button>
              </div>
            ) : (
              <div className="divide-y divide-stone-100">
                {filteredExpenses.map((rec) => {
                  const meta = EXPENSE_CATEGORY_META[rec.category];
                  const isReduction = Number(rec.amount || 0) < 0;
                  return (
                    <div
                      key={rec.id}
                      className="p-3.5 flex items-center justify-between gap-3 hover:bg-stone-50"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-black text-sm text-stone-900">
                            {rec.item_name}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${meta.badgeClass}`}
                          >
                            {meta.shortLabel}
                          </span>
                          {isReduction && (
                            <span className="px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-[10px] font-bold text-sky-700">
                              Koreksi (-)
                            </span>
                          )}
                          {rec.stock_adjustment_id && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-700">
                              <Package className="w-2.5 h-2.5" />
                              dari Stok Bahan
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-stone-500 flex items-center gap-1.5 flex-wrap">
                          <span className="inline-flex items-center gap-1 font-semibold text-stone-600">
                            <Calendar className="w-3 h-3" />
                            {formatDateID(rec.expense_date)}
                          </span>
                          <span>•</span>
                          <span>{formatBranchName(rec.branch_name)}</span>
                          {rec.unit && rec.quantity && (
                            <>
                              <span>•</span>
                              <span>
                                {Number(rec.quantity) > 0
                                  ? `+${Number(rec.quantity)}`
                                  : Number(rec.quantity)}{" "}
                                {rec.unit}
                                {rec.unit_cost
                                  ? ` (@${formatRupiah(rec.unit_cost)})`
                                  : ""}
                              </span>
                            </>
                          )}
                          {rec.note && (
                            <>
                              <span>•</span>
                              <span className="italic">{rec.note}</span>
                            </>
                          )}
                        </div>
                        {rec.actor_username && (
                          <div className="text-[10px] text-stone-400">
                            Oleh {rec.actor_username}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                          <div
                            className={`font-black text-sm ${
                              isReduction ? "text-emerald-700" : "text-stone-900"
                            }`}
                          >
                            {formatRupiah(rec.amount)}
                          </div>
                        </div>
                        <div className="flex items-center gap-0.5">
                          <button
                            onClick={() => openEditExpense(rec)}
                            className="p-1.5 rounded-lg hover:bg-stone-200 text-stone-500"
                            title="Edit biaya"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeleteExpense(rec)}
                            className="p-1.5 rounded-lg hover:bg-red-50 text-red-500"
                            title="Hapus biaya"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      ) : (
        /* Presets Management View */
        <div className="space-y-3">
          <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-3 text-xs text-indigo-900">
            Atur <strong>nominal default</strong> pada preset (misal Rice Bowl 650, Aqua 19L, Listrik, atau Gaji Karyawan) agar pencatatan biaya harian cukup 1 ketuk dan tetap bisa diubah manual kapan saja.
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={presetSearch}
              onChange={(e) => setPresetSearch(e.target.value)}
              placeholder="Cari preset biaya..."
              className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white border border-stone-200 text-sm outline-none focus:border-indigo-500"
            />
          </div>
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            <button
              onClick={() => setPresetCatFilter("all")}
              className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border ${
                presetCatFilter === "all"
                  ? "bg-indigo-600 text-white border-indigo-600"
                  : "bg-white text-stone-600 border-stone-200"
              }`}
            >
              Semua ({presets.length})
            </button>
            {PRESET_CATEGORIES.map((cat) => {
              const count = presets.filter((p) => p.category === cat).length;
              return (
                <button
                  key={cat}
                  onClick={() => setPresetCatFilter(cat)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border ${
                    presetCatFilter === cat
                      ? "bg-indigo-600 text-white border-indigo-600"
                      : "bg-white text-stone-600 border-stone-200"
                  }`}
                >
                  {EXPENSE_CATEGORY_META[cat].shortLabel} ({count})
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {filteredPresets.map((p) => {
              const meta = EXPENSE_CATEGORY_META[p.category];
              return (
                <div
                  key={p.id}
                  className="bg-white rounded-2xl border border-stone-200 p-3.5 flex items-center justify-between gap-2 shadow-xs"
                >
                  <div className="min-w-0">
                    <div className="font-black text-sm text-stone-900 truncate">
                      {p.name}
                    </div>
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${meta.badgeClass}`}
                      >
                        {meta.shortLabel}
                      </span>
                      <span className="text-[11px] font-semibold text-stone-500">
                        {Number(p.default_amount || 0) > 0
                          ? `Default: ${formatRupiah(p.default_amount)}`
                          : "Nominal belum diatur"}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      onClick={() =>
                        setPresetModal({
                          id: p.id,
                          name: p.name,
                          category: p.category,
                          default_amount: String(Number(p.default_amount || 0)),
                          sort_order: String(p.sort_order || 100),
                        })
                      }
                      className="p-1.5 rounded-lg hover:bg-stone-100 text-stone-500"
                      title="Edit preset"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDeletePreset(p)}
                      className="p-1.5 rounded-lg hover:bg-red-50 text-red-500"
                      title="Hapus preset"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Add/Edit Expense Modal */}
      {expenseModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl max-h-[92vh] overflow-y-auto p-5 space-y-4 pb-safe">
            <div className="flex items-center justify-between">
              <h3 className="font-black text-base">
                {expenseModal.id ? "Edit Catatan Biaya" : "Catat Biaya / Pengeluaran"}
              </h3>
              <button
                onClick={() => setExpenseModal(null)}
                className="p-1 rounded-lg hover:bg-stone-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Quick Preset Picker (only for new entries) */}
            {!expenseModal.id && presets.length > 0 && (
              <div className="bg-stone-50 border border-stone-200 rounded-2xl p-3 space-y-2">
                <div className="text-[11px] font-bold text-stone-600 uppercase">
                  Pilih Cepat dari Preset (Opsional)
                </div>
                <input
                  type="text"
                  value={modalPresetSearch}
                  onChange={(e) => setModalPresetSearch(e.target.value)}
                  placeholder="Cari: Gaji, Listrik, Rice Bowl, Aqua..."
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs outline-none focus:border-orange-500"
                />
                <div className="flex gap-1 overflow-x-auto no-scrollbar">
                  <button
                    type="button"
                    onClick={() => setModalPresetCat("all")}
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${
                      modalPresetCat === "all"
                        ? "bg-stone-900 text-white"
                        : "bg-white border border-stone-200 text-stone-600"
                    }`}
                  >
                    Semua
                  </button>
                  {PRESET_CATEGORIES.map((c) => (
                    <button
                      type="button"
                      key={c}
                      onClick={() => setModalPresetCat(c)}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${
                        modalPresetCat === c
                          ? "bg-stone-900 text-white"
                          : "bg-white border border-stone-200 text-stone-600"
                      }`}
                    >
                      {EXPENSE_CATEGORY_META[c].shortLabel}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pt-1">
                  {modalFilteredPresets.map((p) => {
                    const selected = expenseModal.selectedPresetId === p.id;
                    return (
                      <button
                        type="button"
                        key={p.id}
                        onClick={() => selectPresetInModal(p)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                          selected
                            ? "bg-orange-600 text-white border-orange-600"
                            : "bg-white text-stone-700 border-stone-200 hover:border-orange-400"
                        }`}
                      >
                        {p.name}
                        {Number(p.default_amount || 0) > 0 && (
                          <span className="opacity-70 ml-1">
                            ({formatRupiah(p.default_amount)})
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-xs font-bold text-stone-500 uppercase">
                  Cabang
                </label>
                <select
                  value={expenseModal.branch_name}
                  onChange={(e) =>
                    setExpenseModal({
                      ...expenseModal,
                      branch_name: e.target.value,
                    })
                  }
                  className="w-full mt-1 rounded-xl border border-stone-300 px-3 py-2 text-sm bg-stone-50"
                >
                  {branches.map((b) => (
                    <option key={b.name} value={b.name}>
                      {formatBranchName(b.name)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-stone-500 uppercase">
                  Tanggal Catat
                </label>
                <input
                  type="date"
                  value={expenseModal.expense_date}
                  onChange={(e) =>
                    setExpenseModal({
                      ...expenseModal,
                      expense_date: e.target.value,
                    })
                  }
                  className="w-full mt-1 rounded-xl border border-stone-300 px-3 py-2 text-sm font-semibold"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-stone-500 uppercase">
                Nama Biaya / Item
              </label>
              <input
                type="text"
                value={expenseModal.item_name}
                onChange={(e) =>
                  setExpenseModal({
                    ...expenseModal,
                    item_name: e.target.value,
                  })
                }
                placeholder="Contoh: Gaji Karyawan / Rice Bowl 650 / Sambal"
                className="w-full mt-1 rounded-xl border border-stone-300 px-3 py-2.5 text-sm font-semibold outline-none focus:border-orange-500"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-stone-500 uppercase">
                Kategori
              </label>
              <select
                value={expenseModal.category}
                onChange={(e) =>
                  setExpenseModal({
                    ...expenseModal,
                    category: e.target.value as ExpenseCategory,
                  })
                }
                className="w-full mt-1 rounded-xl border border-stone-300 px-3 py-2.5 text-sm font-semibold bg-stone-50"
              >
                {ALL_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {EXPENSE_CATEGORY_META[c].label}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-stone-500 mt-1">
                {expenseModal.category === "bahan_baku"
                  ? "Bahan Baku dihitung di Arus Kas Riil (tidak mengurangi Laba Bersih agar tidak dobel dengan HPP menu)."
                  : "Kategori ini mengurangi Laba Bersih & Arus Kas Riil tepat pada tanggal yang dicatat."}
              </p>
            </div>

            <div>
              <label className="text-xs font-bold text-stone-500 uppercase">
                Nominal (Rp)
              </label>
              <input
                type="number"
                min={expenseModal.category === "bahan_baku" ? undefined : 0}
                step={100}
                value={expenseModal.amount}
                onChange={(e) =>
                  setExpenseModal({
                    ...expenseModal,
                    amount: e.target.value,
                  })
                }
                placeholder="0"
                className="w-full mt-1 rounded-xl border-2 border-stone-300 px-4 py-3 text-xl font-black outline-none focus:border-orange-500"
              />
              {expenseModal.category === "bahan_baku" &&
                Number(expenseModal.amount) < 0 && (
                  <p className="text-[11px] text-emerald-700 font-semibold mt-1">
                    Nilai negatif mengurangi total Belanja Bahan Baku pada tanggal tersebut.
                  </p>
                )}
              {showSaveDefaultCheckbox && (
                <label className="flex items-center gap-2 mt-2 text-xs text-indigo-700 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={expenseModal.saveAsPresetDefault}
                    onChange={(e) =>
                      setExpenseModal({
                        ...expenseModal,
                        saveAsPresetDefault: e.target.checked,
                      })
                    }
                    className="rounded border-indigo-300 text-indigo-600"
                  />
                  Simpan {formatRupiah(Number(expenseModal.amount))} sebagai default preset ini
                </label>
              )}
            </div>

            <div>
              <label className="text-xs font-bold text-stone-500 uppercase">
                Catatan (Opsional)
              </label>
              <input
                type="text"
                value={expenseModal.note}
                onChange={(e) =>
                  setExpenseModal({ ...expenseModal, note: e.target.value })
                }
                placeholder="Supplier, bulan gaji, dll."
                className="w-full mt-1 rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-orange-500"
              />
            </div>

            <button
              disabled={saving}
              onClick={handleSaveExpense}
              className="w-full py-3 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-bold text-sm"
            >
              {saving
                ? "Menyimpan..."
                : expenseModal.id
                ? "Simpan Perubahan"
                : "Simpan Pengeluaran"}
            </button>
          </div>
        </div>
      )}

      {/* Add/Edit Preset Modal */}
      {presetModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl p-5 space-y-3.5 pb-safe">
            <div className="flex items-center justify-between">
              <h3 className="font-black text-base">
                {presetModal.id ? "Edit Preset Biaya" : "Tambah Preset Biaya"}
              </h3>
              <button
                onClick={() => setPresetModal(null)}
                className="p-1 rounded-lg hover:bg-stone-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="text-xs font-bold text-stone-500 uppercase">
                Nama Item
              </label>
              <input
                type="text"
                value={presetModal.name}
                onChange={(e) =>
                  setPresetModal({ ...presetModal, name: e.target.value })
                }
                placeholder="Contoh: Rice Bowl 650"
                className="w-full mt-1 rounded-xl border border-stone-300 px-3 py-2.5 text-sm font-semibold outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-stone-500 uppercase">
                Kategori
              </label>
              <select
                value={presetModal.category}
                onChange={(e) =>
                  setPresetModal({
                    ...presetModal,
                    category: e.target.value as Exclude<
                      ExpenseCategory,
                      "bahan_baku"
                    >,
                  })
                }
                className="w-full mt-1 rounded-xl border border-stone-300 px-3 py-2.5 text-sm font-semibold bg-stone-50"
              >
                {PRESET_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {EXPENSE_CATEGORY_META[c].label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="text-xs font-bold text-stone-500 uppercase">
                  Nominal Default (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  step={100}
                  value={presetModal.default_amount}
                  onChange={(e) =>
                    setPresetModal({
                      ...presetModal,
                      default_amount: e.target.value,
                    })
                  }
                  className="w-full mt-1 rounded-xl border border-stone-300 px-3 py-2 text-sm font-bold"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-stone-500 uppercase">
                  Urutan
                </label>
                <input
                  type="number"
                  min={1}
                  value={presetModal.sort_order}
                  onChange={(e) =>
                    setPresetModal({
                      ...presetModal,
                      sort_order: e.target.value,
                    })
                  }
                  className="w-full mt-1 rounded-xl border border-stone-300 px-3 py-2 text-sm font-bold"
                />
              </div>
            </div>

            <button
              disabled={saving}
              onClick={handleSavePreset}
              className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-sm"
            >
              {saving ? "Menyimpan..." : "Simpan Preset"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
