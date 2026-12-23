import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  Search,
  Plus,
  AlertTriangle,
  Edit3,
  Trash2,
  X,
  History,
  Package,
} from "lucide-react";
import { supabase } from "../../../lib/supabase";
import { getAdminCache, setAdminCache } from "../../../lib/adminCache";
import { Branch, Ingredient, StockAdjustment } from "../../../types/pos";
import { formatBranchName, formatDateTimeWIB } from "../../../utils/format";
import { useToast } from "../../../components/ToastProvider";

interface InventoryTabProps {
  branches: Branch[];
  branchFilter: string;
  onRefreshAnalytics: () => void;
}

export default function InventoryTab({
  branches,
  branchFilter,
  onRefreshAnalytics,
}: InventoryTabProps) {
  const { showToast } = useToast();
  const [ingredients, setIngredients] = useState<Ingredient[]>(
    () => getAdminCache<Ingredient[]>(`ingredients:${branchFilter}`) || []
  );
  const [history, setHistory] = useState<StockAdjustment[]>([]);
  const [view, setView] = useState<"stock" | "history">("stock");
  const [search, setSearch] = useState("");
  const [onlyLow, setOnlyLow] = useState(false);
  const [loading, setLoading] = useState(false);

  // Add/Edit modal
  const [editModal, setEditModal] = useState<Partial<Ingredient> | null>(null);
  const [saving, setSaving] = useState(false);

  // Stock opname modal
  const [opnameItem, setOpnameItem] = useState<Ingredient | null>(null);
  const [opnameQty, setOpnameQty] = useState("");
  const [opnameReason, setOpnameReason] = useState("restock");
  const [opnameNote, setOpnameNote] = useState("");

  const loadIngredients = useCallback(async () => {
    const cached = getAdminCache<Ingredient[]>(`ingredients:${branchFilter}`);
    if (cached) setIngredients(cached);
    else setLoading(true);

    let q = supabase
      .from("ingredients")
      .select("*")
      .order("branch_name", { ascending: true })
      .order("name", { ascending: true });
    if (branchFilter !== "all") {
      q = q.eq("branch_name", branchFilter);
    }
    const { data, error } = await q;
    if (error) showToast(error.message, "error");
    if (data) {
      setIngredients(data as Ingredient[]);
      setAdminCache(`ingredients:${branchFilter}`, data);
    }
    setLoading(false);
  }, [branchFilter, showToast]);

  const loadHistory = useCallback(async () => {
    let q = supabase
      .from("stock_adjustments")
      .select("*, ingredients(name, unit)")
      .order("created_at", { ascending: false })
      .limit(80);
    if (branchFilter !== "all") {
      q = q.eq("branch_name", branchFilter);
    }
    const { data } = await q;
    setHistory((data || []) as StockAdjustment[]);
  }, [branchFilter]);

  useEffect(() => {
    loadIngredients();
  }, [loadIngredients]);

  useEffect(() => {
    if (view === "history") loadHistory();
  }, [view, loadHistory]);

  const lowStockItems = useMemo(
    () => ingredients.filter((i) => Number(i.stock_qty || 0) <= Number(i.min_stock_threshold ?? 10)),
    [ingredients]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ingredients.filter((i) => {
      if (onlyLow && Number(i.stock_qty || 0) > Number(i.min_stock_threshold ?? 10)) return false;
      if (q && !i.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [ingredients, search, onlyLow]);

  const handleQuickAdjust = async (ing: Ingredient, delta: number) => {
    const { error } = await supabase.rpc("adjust_ingredient_stock", {
      p_ingredient_id: ing.id,
      p_delta_qty: delta,
      p_reason: delta > 0 ? "restock" : "koreksi",
      p_note: `Penyesuaian cepat ${delta > 0 ? `+${delta}` : delta}`,
    });
    if (error) {
      showToast(error.message, "error");
      return;
    }
    setIngredients((prev) =>
      prev.map((x) =>
        x.id === ing.id ? { ...x, stock_qty: Math.max(0, Number(x.stock_qty || 0) + delta) } : x
      )
    );
    onRefreshAnalytics();
  };

  const handleSaveOpname = async () => {
    if (!opnameItem) return;
    const val = parseFloat(opnameQty);
    if (Number.isNaN(val) || val < 0) {
      showToast("Masukkan angka stok yang valid", "warning");
      return;
    }
    setSaving(true);
    const { error } = await supabase.rpc("adjust_ingredient_stock", {
      p_ingredient_id: opnameItem.id,
      p_new_qty: val,
      p_reason: opnameReason,
      p_note: opnameNote.trim() || null,
    });
    setSaving(false);
    if (error) {
      showToast(error.message, "error");
      return;
    }
    showToast(`Stok ${opnameItem.name} diperbarui ke ${val} ${opnameItem.unit}`, "success");
    setOpnameItem(null);
    loadIngredients();
    onRefreshAnalytics();
  };

  const handleSaveModal = async () => {
    if (!editModal?.name?.trim()) {
      showToast("Nama bahan wajib diisi", "warning");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: editModal.name.trim(),
        branch_name: editModal.branch_name || (branchFilter !== "all" ? branchFilter : branches[0]?.name || "GAYUNG_SARI"),
        unit: (editModal.unit || "pcs").trim(),
        stock_qty: Math.max(0, Number(editModal.stock_qty || 0)),
        min_stock_threshold: Math.max(0, Number(editModal.min_stock_threshold ?? 10)),
        updated_at: new Date().toISOString(),
      };

      if (editModal.id) {
        const { error } = await supabase.from("ingredients").update(payload).eq("id", editModal.id);
        if (error) throw error;
        showToast("Bahan baku diperbarui!", "success");
      } else {
        const { error } = await supabase.from("ingredients").insert(payload);
        if (error) throw error;
        showToast("Bahan baku baru ditambahkan!", "success");
      }
      setEditModal(null);
      loadIngredients();
      onRefreshAnalytics();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal menyimpan bahan", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (ing: Ingredient) => {
    if (!confirm(`Hapus bahan "${ing.name}" dari ${formatBranchName(ing.branch_name)}?`)) return;
    const { error } = await supabase.from("ingredients").delete().eq("id", ing.id);
    if (error) {
      showToast(error.message, "error");
      return;
    }
    showToast("Bahan dihapus", "success");
    loadIngredients();
    onRefreshAnalytics();
  };

  return (
    <div className="space-y-4">
      {/* Low stock highlight */}
      {lowStockItems.length > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-red-800">
            <AlertTriangle className="w-5 h-5 shrink-0 text-red-600" />
            <div className="text-xs">
              <strong className="text-sm">{lowStockItems.length} bahan menipis / habis!</strong>
              <p className="text-red-700">Stok sudah menyentuh batas peringatan minimum.</p>
            </div>
          </div>
          <button
            onClick={() => {
              setView("stock");
              setOnlyLow((v) => !v);
            }}
            className="px-3 py-1.5 bg-red-600 text-white rounded-xl text-xs font-bold shrink-0"
          >
            {onlyLow ? "Tampilkan Semua" : "Filter Menipis"}
          </button>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row gap-2 sm:items-center justify-between">
        <div className="flex gap-2">
          <button
            onClick={() => setView("stock")}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 ${
              view === "stock" ? "bg-stone-900 text-white border-stone-900" : "bg-white text-stone-600 border-stone-200"
            }`}
          >
            <Package className="w-3.5 h-3.5" />
            Stok Bahan ({ingredients.length})
          </button>
          <button
            onClick={() => setView("history")}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 ${
              view === "history" ? "bg-stone-900 text-white border-stone-900" : "bg-white text-stone-600 border-stone-200"
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Riwayat Stok
          </button>
        </div>

        <button
          onClick={() =>
            setEditModal({
              name: "",
              unit: "pcs",
              stock_qty: 0,
              min_stock_threshold: 10,
              branch_name: branchFilter !== "all" ? branchFilter : branches[0]?.name || "GAYUNG_SARI",
            })
          }
          className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          Tambah Bahan Baru
        </button>
      </div>

      {view === "stock" ? (
        <>
          <div className="relative">
            <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama bahan baku..."
              className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white border border-stone-200 text-sm outline-none focus:border-orange-500"
            />
          </div>

          {loading ? (
            <div className="py-12 text-center text-sm text-stone-400">Memuat stok bahan...</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {filtered.map((ing) => {
                const isLow = Number(ing.stock_qty || 0) <= Number(ing.min_stock_threshold ?? 10);
                const isEmpty = Number(ing.stock_qty || 0) <= 0;
                return (
                  <div
                    key={ing.id}
                    className={`bg-white rounded-2xl border p-3.5 shadow-xs space-y-2.5 ${
                      isEmpty
                        ? "border-red-400 ring-1 ring-red-200"
                        : isLow
                        ? "border-amber-400"
                        : "border-stone-200"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-black text-sm text-stone-900 truncate">{ing.name}</span>
                          {isLow && (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                                isEmpty ? "bg-red-600 text-white" : "bg-amber-100 text-amber-800"
                              }`}
                            >
                              {isEmpty ? "Habis" : "Menipis"}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-stone-500 mt-0.5">
                          {formatBranchName(ing.branch_name)} • Batas min: <strong>{ing.min_stock_threshold}</strong> {ing.unit}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => setEditModal(ing)}
                          className="p-1.5 rounded-lg hover:bg-stone-100 text-stone-500"
                          title="Edit bahan & batas minimum"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDelete(ing)}
                          className="p-1.5 rounded-lg hover:bg-red-50 text-red-500"
                          title="Hapus"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <button
                      onClick={() => {
                        setOpnameItem(ing);
                        setOpnameQty(String(ing.stock_qty));
                        setOpnameReason("restock");
                        setOpnameNote("");
                      }}
                      className={`w-full py-2 px-3 rounded-xl border text-center transition hover:border-orange-400 ${
                        isEmpty
                          ? "bg-red-50 border-red-200 text-red-700"
                          : isLow
                          ? "bg-amber-50 border-amber-200 text-amber-900"
                          : "bg-stone-50 border-stone-200 text-stone-900"
                      }`}
                      title="Ketuk untuk atur stok opname"
                    >
                      <span className="text-xl font-black">{ing.stock_qty}</span>
                      <span className="text-xs font-bold ml-1.5 opacity-70">{ing.unit}</span>
                      <span className="block text-[10px] opacity-60">Ketuk untuk opname / atur langsung</span>
                    </button>

                    <div className="grid grid-cols-5 gap-1">
                      {[-5, -1, 1, 5, 10].map((d) => (
                        <button
                          key={d}
                          onClick={() => handleQuickAdjust(ing, d)}
                          className={`py-1.5 rounded-lg text-xs font-black border active:scale-95 transition ${
                            d < 0
                              ? "bg-white border-stone-200 text-red-600 hover:bg-red-50"
                              : "bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100"
                          }`}
                        >
                          {d > 0 ? `+${d}` : d}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-xs">
          {history.length === 0 ? (
            <div className="py-12 text-center text-sm text-stone-400">Belum ada riwayat perubahan stok.</div>
          ) : (
            <div className="divide-y divide-stone-100">
              {history.map((h) => (
                <div key={h.id} className="p-3.5 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-bold text-stone-900">
                      {h.ingredients?.name || `Bahan #${h.ingredient_id}`}{" "}
                      <span className="text-stone-400 font-normal">({formatBranchName(h.branch_name)})</span>
                    </div>
                    <div className="text-[11px] text-stone-500 mt-0.5">
                      {h.before_qty} → <strong>{h.after_qty}</strong> {h.ingredients?.unit || ""} • {h.reason}
                      {h.note ? ` (${h.note})` : ""}
                    </div>
                    <div className="text-[10px] text-stone-400">
                      Oleh {h.actor_username} • {formatDateTimeWIB(h.created_at)}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-1 rounded-lg font-black ${
                      h.delta_qty >= 0 ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-700"
                    }`}
                  >
                    {h.delta_qty >= 0 ? `+${h.delta_qty}` : h.delta_qty}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Stock Opname Modal */}
      {opnameItem && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center">
          <div className="bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl p-5 space-y-4 pb-safe">
            <div className="flex items-center justify-between">
              <h3 className="font-black text-base">Opname: {opnameItem.name}</h3>
              <button onClick={() => setOpnameItem(null)} className="p-1 rounded-lg hover:bg-stone-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="text-xs font-bold text-stone-500 uppercase">
                Stok Fisik Saat Ini ({opnameItem.unit})
              </label>
              <input
                type="number"
                step="any"
                min={0}
                value={opnameQty}
                onChange={(e) => setOpnameQty(e.target.value)}
                className="w-full mt-1 rounded-xl border-2 border-stone-300 px-4 py-3 text-xl font-black outline-none focus:border-orange-500"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-stone-500 uppercase">Alasan Perubahan</label>
              <select
                value={opnameReason}
                onChange={(e) => setOpnameReason(e.target.value)}
                className="w-full mt-1 rounded-xl border border-stone-300 px-3 py-2.5 text-sm font-semibold bg-stone-50"
              >
                <option value="restock">Belanja / Restock</option>
                <option value="opname">Stok Opname</option>
                <option value="terbuang">Rusak / Terbuang</option>
                <option value="koreksi">Koreksi Input</option>
              </select>
            </div>
            <input
              type="text"
              value={opnameNote}
              onChange={(e) => setOpnameNote(e.target.value)}
              placeholder="Catatan tambahan (opsional)"
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-orange-500"
            />
            <button
              disabled={saving}
              onClick={handleSaveOpname}
              className="w-full py-3 bg-orange-600 text-white rounded-xl font-bold text-sm"
            >
              {saving ? "Menyimpan..." : "Simpan Stok Baru"}
            </button>
          </div>
        </div>
      )}

      {/* Add/Edit Ingredient Modal */}
      {editModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center">
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl p-5 space-y-3.5 pb-safe">
            <div className="flex items-center justify-between">
              <h3 className="font-black text-base">
                {editModal.id ? "Edit Bahan Baku" : "Tambah Bahan Baku"}
              </h3>
              <button onClick={() => setEditModal(null)} className="p-1 rounded-lg hover:bg-stone-100">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="text-xs font-bold text-stone-500 uppercase">Cabang</label>
              <select
                value={editModal.branch_name || ""}
                onChange={(e) => setEditModal({ ...editModal, branch_name: e.target.value })}
                className="w-full mt-1 rounded-xl border border-stone-300 px-3 py-2.5 text-sm bg-stone-50"
              >
                {branches.map((b) => (
                  <option key={b.name} value={b.name}>
                    {formatBranchName(b.name)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-stone-500 uppercase">Nama Bahan</label>
              <input
                type="text"
                value={editModal.name || ""}
                onChange={(e) => setEditModal({ ...editModal, name: e.target.value })}
                placeholder="Contoh: Daging Rawon"
                className="w-full mt-1 rounded-xl border border-stone-300 px-3 py-2.5 text-sm outline-none focus:border-orange-500"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-xs font-bold text-stone-500 uppercase">Stok</label>
                <input
                  type="number"
                  step="any"
                  min={0}
                  value={editModal.stock_qty ?? 0}
                  onChange={(e) => setEditModal({ ...editModal, stock_qty: Number(e.target.value) })}
                  className="w-full mt-1 rounded-xl border border-stone-300 px-3 py-2 text-sm font-bold"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-stone-500 uppercase">Satuan</label>
                <input
                  type="text"
                  value={editModal.unit || ""}
                  onChange={(e) => setEditModal({ ...editModal, unit: e.target.value })}
                  placeholder="bj / gr / ml"
                  className="w-full mt-1 rounded-xl border border-stone-300 px-3 py-2 text-sm font-bold"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-red-600 uppercase">Batas Min</label>
                <input
                  type="number"
                  step="any"
                  min={0}
                  value={editModal.min_stock_threshold ?? 10}
                  onChange={(e) =>
                    setEditModal({ ...editModal, min_stock_threshold: Number(e.target.value) })
                  }
                  className="w-full mt-1 rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-sm font-bold text-red-800"
                />
              </div>
            </div>
            <p className="text-[11px] text-stone-500">
              Admin akan otomatis mendapat peringatan jika stok kurang dari atau sama dengan <strong>Batas Min</strong>.
            </p>

            <button
              disabled={saving}
              onClick={handleSaveModal}
              className="w-full py-3 bg-orange-600 text-white rounded-xl font-bold text-sm"
            >
              {saving ? "Menyimpan..." : "Simpan Bahan Baku"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
