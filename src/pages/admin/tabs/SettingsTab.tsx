import React, { useState, useEffect, useCallback } from "react";
import { Store, Users, QrCode, Plus, KeyRound, Trash2, Copy, X, Eye, EyeOff } from "lucide-react";
import { supabase, invokeStaffAuth } from "../../../lib/supabase";
import { Branch, ManagedStaffUser, UserRole } from "../../../types/pos";
import { formatBranchName, getRoleLabel } from "../../../utils/format";
import { useToast } from "../../../components/ToastProvider";
import { extractErrorMessage } from "../../../utils/stock";

interface SettingsTabProps {
  branches: Branch[];
  onBranchesChanged: () => void;
}

export default function SettingsTab({ branches, onBranchesChanged }: SettingsTabProps) {
  const { showToast } = useToast();
  const [sub, setSub] = useState<"branches" | "staff" | "links">("branches");
  const [users, setUsers] = useState<ManagedStaffUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});

  // Branch editor
  const [branchDraft, setBranchDraft] = useState<Partial<Branch> | null>(null);

  // Reset password modal (replaces window.prompt which gets blocked on mobile/PWA)
  const [resetTarget, setResetTarget] = useState<ManagedStaffUser | null>(null);
  const [resetPwInput, setResetPwInput] = useState("");
  const [showResetPw, setShowResetPw] = useState(false);
  const [resettingPw, setResettingPw] = useState(false);

  // Staff modal
  const [showAddUser, setShowAddUser] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [newDisplay, setNewDisplay] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<UserRole>("employee");
  const [newBranch, setNewBranch] = useState(branches[0]?.name || "GAYUNG_SARI");

  // QR link helper
  const [qrBranch, setQrBranch] = useState(branches[0]?.name || "GAYUNG_SARI");
  const [qrTable, setQrTable] = useState("1");

  const loadUsers = useCallback(async () => {
    setLoadingUsers(true);
    try {
      const res = await invokeStaffAuth<{ users: ManagedStaffUser[] }>({ action: "list_users" });
      setUsers(res.users || []);
    } catch (err) {
      showToast(extractErrorMessage(err, "Gagal memuat daftar staf"), "error");
    } finally {
      setLoadingUsers(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (sub === "staff") loadUsers();
  }, [sub, loadUsers]);

  const handleSaveBranch = async () => {
    if (!branchDraft?.name?.trim()) {
      showToast("Nama cabang wajib diisi", "warning");
      return;
    }
    const payload = {
      name: branchDraft.name.trim(),
      tax_rate: Math.max(0, Number(branchDraft.tax_rate || 0)),
      color_theme: branchDraft.color_theme || "orange",
      address: branchDraft.address || "Surabaya, Jawa Timur",
      phone: branchDraft.phone || null,
      receipt_footer: branchDraft.receipt_footer || "Suwun! Matur Nuwun",
    };

    const exists = branches.some((b) => b.name === payload.name);
    const { error } = exists
      ? await supabase.from("branches").update(payload).eq("name", payload.name)
      : await supabase.from("branches").insert(payload);

    if (error) {
      showToast(error.message, "error");
      return;
    }
    showToast("Cabang berhasil disimpan!", "success");
    setBranchDraft(null);
    onBranchesChanged();
  };

  const handleCreateUser = async () => {
    try {
      await invokeStaffAuth({
        action: "create_user",
        username: newUsername.trim(),
        display_name: newDisplay.trim() || newUsername.trim(),
        password: newPassword,
        role: newRole,
        branch_name: newRole === "admin" ? null : newBranch,
      });
      showToast("Akun staf berhasil dibuat!", "success");
      setShowAddUser(false);
      setNewUsername("");
      setNewDisplay("");
      setNewPassword("");
      loadUsers();
    } catch (err) {
      showToast(extractErrorMessage(err, "Gagal membuat akun"), "error");
    }
  };

  const openResetPasswordModal = (u: ManagedStaffUser) => {
    setResetTarget(u);
    setResetPwInput("");
    setShowResetPw(false);
  };

  const handleConfirmResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (resetPwInput.length < 6) {
      showToast("Password baru minimal 6 karakter", "warning");
      return;
    }
    setResettingPw(true);
    try {
      const res = await invokeStaffAuth<{ ok: boolean; is_self?: boolean }>({
        action: "update_password",
        user_id: resetTarget.id,
        new_password: resetPwInput,
      });
      // If admin changed their own password, immediately re-authenticate session with new password
      if (res.is_self) {
        const email = `${resetTarget.username.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "_")}@pos.rawontm.local`;
        await supabase.auth.signInWithPassword({ email, password: resetPwInput });
      }
      showToast(`Password "${resetTarget.username}" berhasil diubah!`, "success");
      setResetTarget(null);
      setResetPwInput("");
      loadUsers();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal mengganti password", "error");
    } finally {
      setResettingPw(false);
    }
  };

  const handleDeleteUser = async (u: ManagedStaffUser) => {
    if (!confirm(`Hapus akun "${u.username}"?`)) return;
    try {
      await invokeStaffAuth({ action: "delete_user", user_id: u.id });
      showToast("Akun dihapus", "success");
      loadUsers();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal menghapus akun", "error");
    }
  };

  const copyText = async (text: string, label = "Link") => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label} berhasil disalin!`, "success");
    } catch {
      prompt(`Salin ${label}:`, text);
    }
  };

  const toggleReveal = (id: string) => {
    setRevealedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="space-y-4">
      <div className="flex gap-2 overflow-x-auto no-scrollbar">
        {[
          { id: "branches", label: "Cabang & Struk", icon: Store },
          { id: "staff", label: "Akun Karyawan", icon: Users },
          { id: "links", label: "Install App & QR Meja", icon: QrCode },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setSub(t.id as typeof sub)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 whitespace-nowrap ${
                sub === t.id ? "bg-stone-900 text-white border-stone-900" : "bg-white text-stone-600 border-stone-200"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {sub === "branches" && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              onClick={() =>
                setBranchDraft({
                  name: "",
                  tax_rate: 0,
                  color_theme: "orange",
                  address: "Surabaya, Jawa Timur",
                  phone: "",
                  receipt_footer: "Suwun! Matur Nuwun",
                })
              }
              className="px-4 py-2 bg-orange-600 text-white rounded-xl text-xs font-bold flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              Tambah Cabang
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {branches.map((b) => (
              <div key={b.name} className="bg-white rounded-2xl border border-stone-200 p-4 shadow-xs space-y-2">
                <div className="flex items-start justify-between">
                  <div>
                    <h4 className="font-black text-base text-stone-900">{formatBranchName(b.name)}</h4>
                    <p className="text-xs text-stone-500">{b.address || "Surabaya, Jawa Timur"}</p>
                  </div>
                  <span className="px-2 py-0.5 bg-stone-100 rounded-lg text-[10px] font-bold text-stone-600">
                    Pajak {Math.round(Number(b.tax_rate || 0) * 100)}%
                  </span>
                </div>
                <p className="text-[11px] text-stone-500">
                  Footer struk: <em>{b.receipt_footer || "Suwun! Matur Nuwun"}</em>
                </p>
                <button
                  onClick={() => setBranchDraft(b)}
                  className="w-full py-2 bg-stone-100 hover:bg-stone-200 rounded-xl text-xs font-bold text-stone-800"
                >
                  Edit Pengaturan Cabang
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {sub === "staff" && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              onClick={() => setShowAddUser(true)}
              className="px-4 py-2 bg-orange-600 text-white rounded-xl text-xs font-bold flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              Tambah Akun Staf
            </button>
          </div>

          {loadingUsers ? (
            <div className="py-10 text-center text-sm text-stone-400">Memuat daftar staf...</div>
          ) : (
            <div className="bg-white rounded-2xl border border-stone-200 divide-y divide-stone-100 shadow-xs overflow-hidden">
              {users.map((u) => {
                const isShown = Boolean(revealedIds[u.id]);
                const hasPw = Boolean(u.visible_password);
                return (
                  <div key={u.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-black text-sm text-stone-900">{u.username}</span>
                        <span className="px-2 py-0.5 bg-stone-100 rounded text-[10px] font-bold text-stone-600">
                          {getRoleLabel(u.role)}
                        </span>
                        {!u.migrated && (
                          <span className="px-2 py-0.5 bg-amber-100 text-amber-800 rounded text-[10px] font-bold">
                            Belum login ulang
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-stone-500 mt-0.5">
                        {u.role === "admin" ? "Semua Cabang" : formatBranchName(u.branch_name)}
                      </p>
                      <div className="flex items-center gap-1.5 mt-1.5 text-xs">
                        <span className="text-stone-400 font-semibold">Password:</span>
                        {hasPw ? (
                          <>
                            <code className="px-2 py-0.5 bg-stone-100 border border-stone-200 rounded font-mono font-bold text-stone-800">
                              {isShown ? u.visible_password : "••••••••"}
                            </code>
                            <button
                              type="button"
                              onClick={() => toggleReveal(u.id)}
                              className="p-1 text-stone-500 hover:text-stone-800 rounded"
                              title={isShown ? "Sembunyikan" : "Lihat password"}
                            >
                              {isShown ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => copyText(u.visible_password || "", "Password")}
                              className="p-1 text-stone-500 hover:text-stone-800 rounded"
                              title="Salin password"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          </>
                        ) : (
                          <span className="text-[11px] text-amber-700 italic">
                            Akan tercatat otomatis setelah login 1x atau reset password
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                      <button
                        onClick={() => openResetPasswordModal(u)}
                        className="px-2.5 py-2 bg-stone-100 hover:bg-stone-200 rounded-lg text-stone-700 text-xs font-bold flex items-center gap-1"
                        title="Ganti password"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        Reset
                      </button>
                      {u.role !== "admin" && (
                        <button
                          onClick={() => handleDeleteUser(u)}
                          className="p-2 bg-red-50 hover:bg-red-100 rounded-lg text-red-600"
                          title="Hapus akun"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {sub === "links" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white rounded-2xl border border-stone-200 p-4 space-y-2.5 shadow-xs">
            <h4 className="font-black text-sm text-stone-900">
              Aplikasi Terpisah per Cabang (Pasang di HP)
            </h4>
            <p className="text-[11px] text-stone-500">
              Buka link di Chrome Android masing-masing HP → tekan <strong>Pasang</strong> agar menjadi ikon aplikasi khusus yang terkunci ke cabang & perannya.
            </p>
            <div className="space-y-2">
              {[
                { label: "Admin Rawon TM", path: "/admin", badge: "Indigo", color: "bg-indigo-100 text-indigo-800" },
                ...branches.flatMap((b) => [
                  { label: `Kasir ${formatBranchName(b.name)}`, path: `/cashier/${b.name}`, badge: "Kasir", color: "bg-emerald-100 text-emerald-800" },
                  { label: `Dapur ${formatBranchName(b.name)}`, path: `/employee/${b.name}`, badge: "Dapur", color: "bg-orange-100 text-orange-800" },
                ]),
              ].map((l) => (
                <div key={l.path} className="flex items-center justify-between gap-2 p-2.5 bg-stone-50 rounded-xl border border-stone-200">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-xs text-stone-900">{l.label}</span>
                      <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${l.color}`}>{l.badge}</span>
                    </div>
                    <div className="text-[10px] text-stone-500 truncate">{window.location.origin}{l.path}</div>
                  </div>
                  <button
                    onClick={() => copyText(`${window.location.origin}${l.path}`, `Link ${l.label}`)}
                    className="px-3 py-1.5 bg-stone-900 text-white rounded-lg text-[11px] font-bold shrink-0"
                  >
                    Salin
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-stone-200 p-4 space-y-3 shadow-xs h-fit">
            <h4 className="font-black text-sm text-stone-900">Link Menu Pelanggan (QR Meja)</h4>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={qrBranch}
                onChange={(e) => setQrBranch(e.target.value)}
                className="rounded-xl border border-stone-300 px-3 py-2 text-xs font-bold bg-stone-50"
              >
                {branches.map((b) => (
                  <option key={b.name} value={b.name}>
                    {formatBranchName(b.name)}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                value={qrTable}
                onChange={(e) => setQrTable(e.target.value)}
                placeholder="No. Meja"
                className="rounded-xl border border-stone-300 px-3 py-2 text-xs font-bold"
              />
            </div>
            <div className="p-3 bg-stone-50 rounded-xl text-xs font-mono break-all text-stone-700 border border-stone-200">
              {`${window.location.origin}/customer/${qrBranch}/${qrTable}`}
            </div>
            <button
              onClick={() => copyText(`${window.location.origin}/customer/${qrBranch}/${qrTable}`, `Link Meja ${qrTable}`)}
              className="w-full py-2.5 bg-orange-600 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5" />
              Salin Link Meja {qrTable}
            </button>
          </div>
        </div>
      )}

      {/* Branch Modal */}
      {branchDraft && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center">
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl p-5 space-y-3 pb-safe">
            <div className="flex items-center justify-between">
              <h3 className="font-black text-base">Pengaturan Cabang</h3>
              <button onClick={() => setBranchDraft(null)} className="p-1 rounded-lg hover:bg-stone-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <input
              type="text"
              value={branchDraft.name || ""}
              onChange={(e) => setBranchDraft({ ...branchDraft, name: e.target.value })}
              placeholder="Nama cabang"
              className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm font-bold"
            />
            <input
              type="text"
              value={branchDraft.address || ""}
              onChange={(e) => setBranchDraft({ ...branchDraft, address: e.target.value })}
              placeholder="Alamat di struk"
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            <input
              type="text"
              value={branchDraft.phone || ""}
              onChange={(e) => setBranchDraft({ ...branchDraft, phone: e.target.value })}
              placeholder="Nomor telepon cabang"
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            <div>
              <label className="text-[10px] font-bold text-stone-500 uppercase">Pajak (mis. 0.10 untuk 10%)</label>
              <input
                type="number"
                step="0.01"
                min={0}
                max={1}
                value={branchDraft.tax_rate ?? 0}
                onChange={(e) => setBranchDraft({ ...branchDraft, tax_rate: Number(e.target.value) })}
                className="w-full mt-0.5 rounded-xl border border-stone-300 px-3 py-2 text-sm font-bold"
              />
            </div>
            <input
              type="text"
              value={branchDraft.receipt_footer || ""}
              onChange={(e) => setBranchDraft({ ...branchDraft, receipt_footer: e.target.value })}
              placeholder="Pesan penutup struk"
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            <button onClick={handleSaveBranch} className="w-full py-3 bg-orange-600 text-white rounded-xl font-bold text-sm">
              Simpan Cabang
            </button>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center">
          <form
            onSubmit={handleConfirmResetPassword}
            className="bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl p-5 space-y-4 pb-safe"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-black text-base">Ganti Password: {resetTarget.username}</h3>
              <button type="button" onClick={() => setResetTarget(null)} className="p-1 rounded-lg hover:bg-stone-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-bold text-stone-500 uppercase mb-1">
                Password Baru (minimal 6 karakter)
              </label>
              <div className="relative">
                <input
                  type={showResetPw ? "text" : "password"}
                  value={resetPwInput}
                  onChange={(e) => setResetPwInput(e.target.value)}
                  placeholder="Ketik password baru..."
                  minLength={6}
                  required
                  autoFocus
                  className="w-full rounded-xl border border-stone-300 pl-3.5 pr-10 py-2.5 text-sm font-bold outline-none focus:border-orange-500"
                />
                <button
                  type="button"
                  onClick={() => setShowResetPw((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 p-1"
                >
                  {showResetPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {resetPwInput.length > 0 && resetPwInput.length < 6 && (
                <p className="text-[11px] text-red-600 font-semibold mt-1">
                  Kurang {6 - resetPwInput.length} karakter lagi
                </p>
              )}
            </div>
            <button
              type="submit"
              disabled={resettingPw || resetPwInput.length < 6}
              className="w-full py-3 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white rounded-xl font-bold text-sm"
            >
              {resettingPw ? "Menyimpan..." : "Simpan Password Baru"}
            </button>
          </form>
        </div>
      )}

      {/* Add User Modal */}
      {showAddUser && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center">
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl p-5 space-y-3 pb-safe">
            <div className="flex items-center justify-between">
              <h3 className="font-black text-base">Tambah Akun Staf</h3>
              <button onClick={() => setShowAddUser(false)} className="p-1 rounded-lg hover:bg-stone-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <input
              type="text"
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              placeholder="Username (tanpa spasi)"
              className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm font-bold"
            />
            <input
              type="text"
              value={newDisplay}
              onChange={(e) => setNewDisplay(e.target.value)}
              placeholder="Nama lengkap / panggilan"
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Password (minimal 6 karakter)"
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as UserRole)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm bg-stone-50 font-bold"
            >
              <option value="employee">Karyawan / Dapur</option>
              <option value="cashier">Kasir</option>
              <option value="admin">Admin / Owner</option>
            </select>
            {newRole !== "admin" && (
              <select
                value={newBranch}
                onChange={(e) => setNewBranch(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm bg-stone-50"
              >
                {branches.map((b) => (
                  <option key={b.name} value={b.name}>
                    {formatBranchName(b.name)}
                  </option>
                ))}
              </select>
            )}
            <button onClick={handleCreateUser} className="w-full py-3 bg-orange-600 text-white rounded-xl font-bold text-sm">
              Buat Akun
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
