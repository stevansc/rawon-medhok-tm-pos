import React, { useState, useEffect, useMemo, useCallback } from "react";
import { Search, Plus, Edit3, Trash2, X, Utensils, ArrowUp, ArrowDown, Check } from "lucide-react";
import { supabase } from "../../../lib/supabase";
import { getAdminCache, setAdminCache } from "../../../lib/adminCache";
import { Branch, Ingredient, MenuItem, RecipeIngredientRow, FALLBACK_IMAGE_URL } from "../../../types/pos";
import { formatBranchName, formatRupiah } from "../../../utils/format";
import { groupMenuWithVariants } from "../../../utils/stock";
import { useToast } from "../../../components/ToastProvider";

interface MenuManagerTabProps {
  branches: Branch[];
  branchFilter: string;
}

interface MenuDraft {
  id?: number;
  name: string;
  description: string;
  category: string;
  branch_name: string;
  cost: string;
  price_normal: string;
  price_gofood: string;
  price_grabfood: string;
  price_shopee: string;
  image_url: string;
  is_available: boolean;
  is_bestseller: boolean;
  parent_menu_id: number | null;
  variant_label: string | null;
  addons: string[];
  ingredients: RecipeIngredientRow[];
}

export default function MenuManagerTab({ branches, branchFilter }: MenuManagerTabProps) {
  const { showToast } = useToast();
  const [items, setItems] = useState<MenuItem[]>(
    () => getAdminCache<MenuItem[]>(`menu:${branchFilter}`) || []
  );
  const [categories, setCategories] = useState<string[]>(
    () => getAdminCache<string[]>("categories") || []
  );
  const [allIngredients, setAllIngredients] = useState<Ingredient[]>(
    () => getAdminCache<Ingredient[]>(`ingredients:${branchFilter}`) || []
  );
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState("all");
  const [loading, setLoading] = useState(false);

  const [draft, setDraft] = useState<MenuDraft | null>(null);
  const [addonInput, setAddonInput] = useState("");
  const [newCategory, setNewCategory] = useState("");
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    const cachedMenu = getAdminCache<MenuItem[]>(`menu:${branchFilter}`);
    if (cachedMenu) setItems(cachedMenu);
    else setLoading(true);

    const [menuRes, catRes, ingRes] = await Promise.all([
      supabase.rpc("get_branch_menu_staff", {
        p_branch_name: branchFilter === "all" ? "" : branchFilter,
      }),
      supabase.from("menu_categories").select("name").order("name", { ascending: true }),
      supabase.from("ingredients").select("*").order("name", { ascending: true }),
    ]);

    if (menuRes.error) showToast(menuRes.error.message, "error");
    if (menuRes.data) {
      setItems(menuRes.data as MenuItem[]);
      setAdminCache(`menu:${branchFilter}`, menuRes.data);
    }
    if (catRes.data) {
      const cats = catRes.data.map((c) => c.name as string).filter((c) => c !== "Deleted");
      setCategories(cats);
      setAdminCache("categories", cats);
    }
    if (ingRes.data) {
      setAllIngredients(ingRes.data as Ingredient[]);
    }
    setLoading(false);
  }, [branchFilter, showToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Always show real categories in logical Indonesian order
  const displayCategories = useMemo(() => {
    const order = ["Makanan", "Makanan Pelengkap", "Minuman", "Konsumsi Staf"];
    const set = new Set<string>([...categories, ...items.map((i) => i.category).filter(Boolean)]);
    return Array.from(set)
      .filter((c) => c !== "Deleted")
      .sort((a, b) => {
        const ia = order.indexOf(a);
        const ib = order.indexOf(b);
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return a.localeCompare(b);
      });
  }, [categories, items]);

  const { primaryItems, variantsByParent, parentByVariantId } = useMemo(
    () => groupMenuWithVariants(items),
    [items]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    // Show linked Jumbo rows directly when user explicitly searches "jumbo"
    const source = q.includes("jumbo") ? items : primaryItems;
    return source.filter((m) => {
      if (catFilter === "bestseller" && !m.is_bestseller) return false;
      if (catFilter !== "all" && catFilter !== "bestseller" && m.category !== catFilter) return false;
      if (q) {
        const matchBase = m.name.toLowerCase().includes(q);
        const matchVar = (variantsByParent.get(m.id) || []).some((v) =>
          v.name.toLowerCase().includes(q)
        );
        if (!matchBase && !matchVar) return false;
      }
      return true;
    });
  }, [items, primaryItems, variantsByParent, search, catFilter]);

  const bestsellerCount = useMemo(
    () => items.filter((m) => Boolean(m.is_bestseller)).length,
    [items]
  );

  const handleToggleAvailable = async (item: MenuItem) => {
    const next = !item.is_available;
    setItems((prev) => prev.map((m) => (m.id === item.id ? { ...m, is_available: next } : m)));
    const { error } = await supabase.from("menu_items").update({ is_available: next }).eq("id", item.id);
    if (error) {
      showToast(error.message, "error");
      loadData();
    } else {
      showToast(`${item.name} ditandai ${next ? "Tersedia" : "Habis"}`, "success");
    }
  };

  const handleToggleBestseller = async (item: MenuItem) => {
    const next = !item.is_bestseller;
    setItems((prev) => prev.map((m) => (m.id === item.id ? { ...m, is_bestseller: next } : m)));
    const { error } = await supabase.from("menu_items").update({ is_bestseller: next }).eq("id", item.id);
    if (error) {
      showToast(error.message, "error");
      loadData();
    } else {
      showToast(
        next ? `${item.name} ditandai Terlaris` : `${item.name} dihapus dari Terlaris`,
        "success"
      );
    }
  };

  const handleMove = async (item: MenuItem, dir: -1 | 1) => {
    const idx = filtered.findIndex((x) => x.id === item.id);
    const swap = filtered[idx + dir];
    if (!swap) return;
    await Promise.all([
      supabase.from("menu_items").update({ sort_order: swap.sort_order }).eq("id", item.id),
      supabase.from("menu_items").update({ sort_order: item.sort_order }).eq("id", swap.id),
    ]);
    loadData();
  };

  const openEditor = (item?: MenuItem) => {
    if (item) {
      setDraft({
        id: item.id,
        name: item.name,
        description: item.description || "",
        category: item.category || categories[0] || "Makanan",
        branch_name: item.branch_name,
        cost: String(item.cost ?? 0),
        price_normal: String(item.price_normal ?? 0),
        price_gofood: item.price_gofood != null ? String(item.price_gofood) : "",
        price_grabfood: item.price_grabfood != null ? String(item.price_grabfood) : "",
        price_shopee: item.price_shopee != null ? String(item.price_shopee) : "",
        image_url: item.image_url || "",
        is_available: item.is_available,
        is_bestseller: Boolean(item.is_bestseller),
        parent_menu_id: item.parent_menu_id ?? null,
        variant_label: item.variant_label ?? null,
        addons: Array.isArray(item.addons) ? [...item.addons] : [],
        ingredients: Array.isArray(item.ingredients) ? item.ingredients.map((r) => ({ ...r })) : [],
      });
    } else {
      setDraft({
        name: "",
        description: "",
        category: categories[0] || "Makanan",
        branch_name: branchFilter !== "all" ? branchFilter : branches[0]?.name || "GAYUNG_SARI",
        cost: "0",
        price_normal: "",
        price_gofood: "",
        price_grabfood: "",
        price_shopee: "",
        image_url: "",
        is_available: true,
        is_bestseller: false,
        parent_menu_id: null,
        variant_label: null,
        addons: [],
        ingredients: [],
      });
    }
    setAddonInput("");
  };

  const handleAddCategory = async () => {
    const clean = newCategory.trim();
    if (!clean) return;
    const { error } = await supabase.from("menu_categories").upsert({ name: clean });
    if (error) {
      showToast(error.message, "error");
      return;
    }
    setNewCategory("");
    setCategories((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
    if (draft) setDraft({ ...draft, category: clean });
    showToast(`Kategori "${clean}" ditambahkan`, "success");
  };

  const handleSave = async () => {
    if (!draft?.name.trim()) {
      showToast("Nama menu wajib diisi", "warning");
      return;
    }
    const priceNormal = parseFloat(draft.price_normal);
    if (Number.isNaN(priceNormal) || priceNormal < 0) {
      showToast("Harga normal tidak valid", "warning");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: draft.name.trim(),
        description: draft.description.trim() || null,
        category: draft.category,
        branch_name: draft.branch_name,
        cost: Math.max(0, parseFloat(draft.cost) || 0),
        price_normal: priceNormal,
        price_gofood: draft.price_gofood.trim() ? parseFloat(draft.price_gofood) : null,
        price_grabfood: draft.price_grabfood.trim() ? parseFloat(draft.price_grabfood) : null,
        price_shopee: draft.price_shopee.trim() ? parseFloat(draft.price_shopee) : null,
        image_url: draft.image_url.trim() || null,
        is_available: draft.is_available,
        is_bestseller: draft.is_bestseller,
        parent_menu_id: draft.parent_menu_id,
        variant_label: draft.parent_menu_id ? (draft.variant_label || "Jumbo") : null,
        addons: draft.addons,
      };

      let menuId = draft.id;
      if (menuId) {
        const { error } = await supabase.from("menu_items").update(payload).eq("id", menuId);
        if (error) throw error;
      } else {
        const minSort = items.reduce((min, m) => Math.min(min, m.sort_order || 0), 0);
        const { data, error } = await supabase
          .from("menu_items")
          .insert({ ...payload, sort_order: minSort - 1 })
          .select("id")
          .single();
        if (error) throw error;
        menuId = data.id;
      }

      // Sync recipe ingredients
      await supabase.from("menu_item_ingredients").delete().eq("menu_item_id", menuId);
      const validRecipes = draft.ingredients.filter((r) => r.ingredient_id > 0 && r.required_qty > 0);
      if (validRecipes.length > 0) {
        const { error: recErr } = await supabase.from("menu_item_ingredients").insert(
          validRecipes.map((r) => ({
            menu_item_id: menuId,
            ingredient_id: r.ingredient_id,
            required_qty: r.required_qty,
          }))
        );
        if (recErr) throw recErr;
      }

      showToast(draft.id ? "Menu berhasil diperbarui!" : "Menu baru berhasil ditambahkan!", "success");
      setDraft(null);
      loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal menyimpan menu", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: MenuItem) => {
    if (!confirm(`Hapus menu "${item.name}"?`)) return;
    const { error } = await supabase
      .from("menu_items")
      .update({ category: "Deleted", is_available: false })
      .eq("id", item.id);
    if (error) {
      showToast(error.message, "error");
      return;
    }
    showToast("Menu dihapus", "success");
    loadData();
  };

  const branchIngredients = useMemo(
    () => (draft ? allIngredients.filter((i) => i.branch_name === draft.branch_name) : []),
    [allIngredients, draft]
  );

  const estMarginPct = useMemo(() => {
    if (!draft) return 0;
    const p = parseFloat(draft.price_normal) || 0;
    const c = parseFloat(draft.cost) || 0;
    if (p <= 0) return 0;
    return Math.round(((p - c) / p) * 100);
  }, [draft]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-2 sm:items-center justify-between">
        <div className="flex-1 relative">
          <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari menu..."
            className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white border border-stone-200 text-sm outline-none focus:border-orange-500"
          />
        </div>
        <button
          onClick={() => openEditor()}
          className="px-4 py-2.5 bg-orange-600 hover:bg-orange-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shrink-0"
        >
          <Plus className="w-4 h-4" />
          Tambah Menu Baru
        </button>
      </div>

      <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
        <button
          onClick={() => setCatFilter("all")}
          className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border ${
            catFilter === "all" ? "bg-stone-900 text-white border-stone-900" : "bg-white text-stone-600 border-stone-200"
          }`}
        >
          Semua ({items.length})
        </button>
        <button
          onClick={() => setCatFilter("bestseller")}
          className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border ${
            catFilter === "bestseller"
              ? "bg-emerald-600 text-white border-emerald-600"
              : "bg-white text-emerald-700 border-emerald-200"
          }`}
        >
          Terlaris ({bestsellerCount})
        </button>
        {displayCategories.map((cat) => (
          <button
            key={cat}
            onClick={() => setCatFilter(cat)}
            className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border ${
              catFilter === cat ? "bg-stone-900 text-white border-stone-900" : "bg-white text-stone-600 border-stone-200"
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-stone-400">Memuat daftar menu...</div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-stone-200 py-12 text-center text-sm text-stone-400">
          <Utensils className="w-8 h-8 mx-auto mb-2 opacity-40" />
          Menu tidak ditemukan.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {filtered.map((item) => {
            const margin =
              item.price_normal > 0
                ? Math.round(((item.price_normal - Number(item.cost || 0)) / item.price_normal) * 100)
                : 0;
            return (
              <div
                key={item.id}
                className="bg-white rounded-2xl border border-stone-200 p-3 shadow-xs flex gap-3"
              >
                <div className="relative w-16 h-16 shrink-0">
                  <img
                    src={item.image_url || FALLBACK_IMAGE_URL}
                    alt={item.name}
                    loading="lazy"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = FALLBACK_IMAGE_URL;
                    }}
                    className="w-16 h-16 rounded-xl object-cover bg-stone-100"
                  />
                  {item.is_bestseller && (
                    <span className="absolute top-1 left-1 px-1.5 py-0.5 bg-white/95 text-emerald-700 border border-emerald-200 text-[8px] font-extrabold rounded leading-none shadow-xs">
                      Terlaris
                    </span>
                  )}
                </div>
                <div className="flex-1 min-w-0 flex flex-col justify-between">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="font-bold text-sm text-stone-900 truncate">{item.name}</h4>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleBestseller(item)}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black border flex items-center gap-0.5 transition ${
                            item.is_bestseller
                              ? "bg-emerald-50 text-emerald-700 border-emerald-300"
                              : "bg-white text-stone-400 border-stone-200 hover:border-emerald-300 hover:text-emerald-700"
                          }`}
                          title="Tandai menu Terlaris di Customer App"
                        >
                          {item.is_bestseller && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                          Terlaris
                        </button>
                        <button
                          onClick={() => handleToggleAvailable(item)}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black border transition ${
                            item.is_available
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : "bg-red-50 text-red-700 border-red-200"
                          }`}
                        >
                          {item.is_available ? "Tersedia" : "Habis"}
                        </button>
                      </div>
                    </div>
                    <p className="text-[11px] text-stone-500">
                      {item.category} • {formatBranchName(item.branch_name)}
                      {item.stock_count !== null ? ` • Stok ${item.stock_count}` : ""}
                    </p>
                    {(variantsByParent.get(item.id) || []).length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1">
                        {(variantsByParent.get(item.id) || []).map((v) => (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => openEditor(v)}
                            className="px-2 py-0.5 rounded-md bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-[10px] font-bold transition"
                            title={`Edit varian ${v.variant_label || "Jumbo"}`}
                          >
                            Varian: {v.variant_label || "Jumbo"} ({formatRupiah(v.price_normal)})
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between mt-1.5">
                    <div>
                      <span className="font-black text-xs text-orange-600">
                        {formatRupiah(item.price_normal)}
                      </span>
                      <span className="text-[10px] text-stone-400 ml-1.5">
                        Margin {margin}%
                      </span>
                    </div>
                    <div className="flex items-center gap-0.5">
                      <button onClick={() => handleMove(item, -1)} className="p-1 text-stone-400 hover:text-stone-700" title="Naikkan urutan">
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button onClick={() => handleMove(item, 1)} className="p-1 text-stone-400 hover:text-stone-700" title="Turunkan urutan">
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button onClick={() => openEditor(item)} className="p-1.5 text-stone-600 hover:bg-stone-100 rounded-lg" title="Edit">
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button onClick={() => handleDelete(item)} className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg" title="Hapus">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Clean Menu Editor Modal */}
      {draft && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center">
          <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between bg-stone-50">
              <h3 className="font-black text-base">
                {draft.id ? "Edit Menu" : "Tambah Menu Baru"}
              </h3>
              <button onClick={() => setDraft(null)} className="p-1.5 rounded-lg hover:bg-stone-200">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Linked Variant Banner */}
              {draft.parent_menu_id && (() => {
                const parent = items.find((m) => m.id === draft.parent_menu_id);
                return (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-amber-900">
                      Varian {draft.variant_label || "Jumbo"} dari:{" "}
                      <strong>{parent?.name || `#${draft.parent_menu_id}`}</strong>
                    </span>
                    {parent && (
                      <button
                        type="button"
                        onClick={() => openEditor(parent)}
                        className="font-bold text-orange-700 underline shrink-0"
                      >
                        ← Menu Utama
                      </button>
                    )}
                  </div>
                );
              })()}

              {/* Basic Info */}
              <div className="space-y-3">
                <p className="text-[11px] font-black text-stone-400 uppercase tracking-wider">1. Info Dasar</p>
                <input
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder="Nama menu (mis. Rawon Daging Sapi)"
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-bold outline-none focus:border-orange-500"
                />
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-bold text-stone-500 uppercase">Cabang</label>
                    <select
                      value={draft.branch_name}
                      onChange={(e) => setDraft({ ...draft, branch_name: e.target.value, ingredients: [] })}
                      className="w-full mt-0.5 rounded-xl border border-stone-300 px-3 py-2 text-sm bg-stone-50"
                    >
                      {branches.map((b) => (
                        <option key={b.name} value={b.name}>
                          {formatBranchName(b.name)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-stone-500 uppercase">Kategori</label>
                    <select
                      value={draft.category}
                      onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                      className="w-full mt-0.5 rounded-xl border border-stone-300 px-3 py-2 text-sm bg-stone-50"
                    >
                      {categories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    placeholder="Kategori baru..."
                    className="flex-1 rounded-xl border border-stone-200 px-3 py-1.5 text-xs outline-none focus:border-orange-500"
                  />
                  <button
                    type="button"
                    onClick={handleAddCategory}
                    className="px-3 py-1.5 bg-stone-800 text-white rounded-xl text-xs font-bold"
                  >
                    + Kategori
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                  placeholder="Deskripsi singkat (opsional)"
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-xs outline-none focus:border-orange-500"
                />
                <input
                  type="url"
                  value={draft.image_url}
                  onChange={(e) => setDraft({ ...draft, image_url: e.target.value })}
                  placeholder="Link URL foto menu (opsional)"
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-xs outline-none focus:border-orange-500"
                />
              </div>

              {/* Pricing */}
              <div className="space-y-3 pt-3 border-t border-stone-200">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-black text-stone-400 uppercase tracking-wider">2. Harga & HPP</p>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                      estMarginPct >= 40
                        ? "bg-emerald-100 text-emerald-800"
                        : estMarginPct >= 20
                        ? "bg-amber-100 text-amber-800"
                        : "bg-red-100 text-red-700"
                    }`}
                  >
                    Est. Margin: {estMarginPct}%
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-bold text-stone-500 uppercase">Harga Dine-in / Normal</label>
                    <input
                      type="number"
                      min={0}
                      value={draft.price_normal}
                      onChange={(e) => setDraft({ ...draft, price_normal: e.target.value })}
                      className="w-full mt-0.5 rounded-xl border border-stone-300 px-3 py-2 text-sm font-black"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-stone-500 uppercase">Modal / HPP</label>
                    <input
                      type="number"
                      min={0}
                      value={draft.cost}
                      onChange={(e) => setDraft({ ...draft, cost: e.target.value })}
                      className="w-full mt-0.5 rounded-xl border border-stone-300 px-3 py-2 text-sm font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-emerald-700 uppercase">Harga GoFood</label>
                    <input
                      type="number"
                      min={0}
                      value={draft.price_gofood}
                      onChange={(e) => setDraft({ ...draft, price_gofood: e.target.value })}
                      placeholder="Sama dgn normal"
                      className="w-full mt-0.5 rounded-xl border border-stone-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-green-700 uppercase">Harga GrabFood</label>
                    <input
                      type="number"
                      min={0}
                      value={draft.price_grabfood}
                      onChange={(e) => setDraft({ ...draft, price_grabfood: e.target.value })}
                      placeholder="Sama dgn normal"
                      className="w-full mt-0.5 rounded-xl border border-stone-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="text-[10px] font-bold text-orange-700 uppercase">Harga ShopeeFood</label>
                    <input
                      type="number"
                      min={0}
                      value={draft.price_shopee}
                      onChange={(e) => setDraft({ ...draft, price_shopee: e.target.value })}
                      placeholder="Sama dgn normal"
                      className="w-full mt-0.5 rounded-xl border border-stone-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              </div>

              {/* Addons */}
              <div className="space-y-2 pt-3 border-t border-stone-200">
                <p className="text-[11px] font-black text-stone-400 uppercase tracking-wider">3. Pilihan / Pelengkap</p>
                <div className="flex flex-wrap gap-1.5">
                  {draft.addons.map((a) => (
                    <span
                      key={a}
                      className="px-2.5 py-1 bg-orange-50 text-orange-800 border border-orange-200 rounded-full text-xs font-bold flex items-center gap-1"
                    >
                      {a}
                      <button
                        type="button"
                        onClick={() => setDraft({ ...draft, addons: draft.addons.filter((x) => x !== a) })}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={addonInput}
                    onChange={(e) => setAddonInput(e.target.value)}
                    placeholder="Contoh: sambal, kecambah, dingin"
                    className="flex-1 rounded-xl border border-stone-300 px-3 py-2 text-xs outline-none focus:border-orange-500"
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && addonInput.trim()) {
                        e.preventDefault();
                        const val = addonInput.trim();
                        if (!draft.addons.includes(val)) {
                          setDraft({ ...draft, addons: [...draft.addons, val] });
                        }
                        setAddonInput("");
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = addonInput.trim();
                      if (val && !draft.addons.includes(val)) {
                        setDraft({ ...draft, addons: [...draft.addons, val] });
                      }
                      setAddonInput("");
                    }}
                    className="px-3 py-2 bg-stone-900 text-white rounded-xl text-xs font-bold"
                  >
                    + Tambah
                  </button>
                </div>
              </div>

              {/* Recipe Ingredients */}
              <div className="space-y-2 pt-3 border-t border-stone-200">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-black text-stone-400 uppercase tracking-wider">4. Resep / Potong Stok Otomatis</p>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        ingredients: [
                          ...draft.ingredients,
                          { ingredient_id: branchIngredients[0]?.id || 0, required_qty: 1 },
                        ],
                      })
                    }
                    disabled={branchIngredients.length === 0}
                    className="text-xs font-bold text-orange-600 disabled:opacity-40"
                  >
                    + Tambah Bahan
                  </button>
                </div>
                {draft.ingredients.length === 0 ? (
                  <p className="text-xs text-stone-400 italic">Tidak ada bahan terhubung (stok bebas).</p>
                ) : (
                  <div className="space-y-2">
                    {draft.ingredients.map((row, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <select
                          value={row.ingredient_id}
                          onChange={(e) => {
                            const next = [...draft.ingredients];
                            next[idx] = { ...next[idx], ingredient_id: Number(e.target.value) };
                            setDraft({ ...draft, ingredients: next });
                          }}
                          className="flex-1 rounded-xl border border-stone-300 px-2.5 py-2 text-xs bg-stone-50"
                        >
                          {branchIngredients.map((bi) => (
                            <option key={bi.id} value={bi.id}>
                              {bi.name} ({bi.unit})
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          step="any"
                          min={0}
                          value={row.required_qty}
                          onChange={(e) => {
                            const next = [...draft.ingredients];
                            next[idx] = { ...next[idx], required_qty: Number(e.target.value) };
                            setDraft({ ...draft, ingredients: next });
                          }}
                          className="w-20 rounded-xl border border-stone-300 px-2.5 py-2 text-xs font-bold text-center"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              ingredients: draft.ingredients.filter((_, i) => i !== idx),
                            })
                          }
                          className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 5. Linked Variants (Jumbo) */}
              {draft.id && !draft.parent_menu_id && (() => {
                const linkedVariants = variantsByParent.get(draft.id) || [];
                const parentItem = items.find((m) => m.id === draft.id);
                return (
                  <div className="space-y-2 pt-3 border-t border-stone-200">
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] font-black text-stone-400 uppercase tracking-wider">
                        5. Varian Upgrade (Jumbo)
                      </p>
                      {linkedVariants.length === 0 && parentItem && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraft({
                              name: `${parentItem.name} Jumbo`,
                              description: parentItem.description || "",
                              category: parentItem.category,
                              branch_name: parentItem.branch_name,
                              cost: String(parentItem.cost ?? 0),
                              price_normal: String(parentItem.price_normal ?? 0),
                              price_gofood: parentItem.price_gofood != null ? String(parentItem.price_gofood) : "",
                              price_grabfood: parentItem.price_grabfood != null ? String(parentItem.price_grabfood) : "",
                              price_shopee: parentItem.price_shopee != null ? String(parentItem.price_shopee) : "",
                              image_url: parentItem.image_url || "",
                              is_available: true,
                              is_bestseller: false,
                              parent_menu_id: parentItem.id,
                              variant_label: "Jumbo",
                              addons: Array.isArray(parentItem.addons) ? [...parentItem.addons] : [],
                              ingredients: Array.isArray(parentItem.ingredients)
                                ? parentItem.ingredients.map((r) => ({ ...r }))
                                : [],
                            })
                          }
                          className="text-xs font-bold text-orange-600"
                        >
                          + Tambah Varian Jumbo
                        </button>
                      )}
                    </div>
                    {linkedVariants.length === 0 ? (
                      <p className="text-xs text-stone-400 italic">
                        Belum ada varian Jumbo. Klik "+ Tambah Varian Jumbo" untuk menggabungkan ukuran Jumbo ke menu ini.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {linkedVariants.map((v) => (
                          <div
                            key={v.id}
                            className="p-2.5 rounded-xl bg-amber-50/60 border border-amber-200 flex items-center gap-3"
                          >
                            <img
                              src={v.image_url || FALLBACK_IMAGE_URL}
                              alt={v.name}
                              className="w-12 h-12 rounded-lg object-cover bg-stone-100 shrink-0"
                            />
                            <div className="flex-1 min-w-0">
                              <div className="font-bold text-xs text-stone-900 truncate">
                                {v.variant_label || "Jumbo"} • {v.name}
                              </div>
                              <div className="text-[11px] text-stone-600">
                                {formatRupiah(v.price_normal)} • HPP {formatRupiah(v.cost || 0)}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => openEditor(v)}
                              className="px-3 py-1.5 bg-stone-900 text-white rounded-lg text-[11px] font-bold shrink-0"
                            >
                              Edit {v.variant_label || "Jumbo"}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            <div className="p-4 border-t border-stone-200 bg-stone-50 flex items-center gap-3 pb-safe">
              <div className="flex items-center gap-3 shrink-0">
                <label className="flex items-center gap-1.5 text-xs font-bold text-stone-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.is_available}
                    onChange={(e) => setDraft({ ...draft, is_available: e.target.checked })}
                    className="w-4 h-4 accent-emerald-600"
                  />
                  Tersedia
                </label>
                <label className="flex items-center gap-1.5 text-xs font-bold text-emerald-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.is_bestseller}
                    onChange={(e) => setDraft({ ...draft, is_bestseller: e.target.checked })}
                    className="w-4 h-4 accent-emerald-600"
                  />
                  Terlaris
                </label>
              </div>
              <button
                disabled={saving}
                onClick={handleSave}
                className="flex-1 py-3 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white rounded-xl font-bold text-sm"
              >
                {saving ? "Menyimpan..." : "Simpan Menu"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
