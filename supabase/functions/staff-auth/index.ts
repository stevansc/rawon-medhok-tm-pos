import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function usernameToEmail(username: string): string {
  const clean = username.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "_");
  return `${clean}@pos.rawontm.local`;
}

function decodePasslibAb64(str: string): Uint8Array {
  let b64 = str.replace(/\./g, "+");
  while (b64.length % 4 !== 0) b64 += "=";
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function verifyPasslibPbkdf2Sha256(plainPassword: string, storedHash: string): Promise<boolean> {
  if (!storedHash || storedHash === "__MIGRATED__") return false;
  const parts = storedHash.split("$");
  if (parts.length !== 5 || parts[1] !== "pbkdf2-sha256") return false;
  const rounds = parseInt(parts[2], 10);
  if (!Number.isFinite(rounds) || rounds < 1) return false;

  const salt = decodePasslibAb64(parts[3]);
  const expectedHash = decodePasslibAb64(parts[4]);

  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey("raw", enc.encode(plainPassword), { name: "PBKDF2" }, false, ["deriveBits"]);
  const derivedBits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: rounds, hash: "SHA-256" }, keyMaterial, expectedHash.length * 8);
  return constantTimeEqual(new Uint8Array(derivedBits), expectedHash);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");

    // 1. One-time legacy password migration — NEVER runs for already-migrated users!
    if (action === "migrate_login") {
      const username = String(body.username || "").trim();
      const password = String(body.password || "");
      if (!username || !password) {
        return jsonResponse({ error: "Username dan password wajib diisi" }, 400);
      }

      // CRITICAL: If already in staff_profiles, do NOT fall back to legacy hash!
      const { data: alreadyMigrated } = await adminClient
        .from("staff_profiles")
        .select("id")
        .ilike("username", username)
        .maybeSingle();

      if (alreadyMigrated) {
        return jsonResponse({ error: "Username atau password salah" }, 401);
      }

      const { data: legacyUser, error: legacyErr } = await adminClient
        .from("users")
        .select("id, username, password_hash, role, branch_name")
        .ilike("username", username)
        .maybeSingle();

      if (legacyErr || !legacyUser || legacyUser.password_hash === "__MIGRATED__") {
        return jsonResponse({ error: "Username atau password salah" }, 401);
      }

      const isValid = await verifyPasslibPbkdf2Sha256(password, legacyUser.password_hash);
      if (!isValid) {
        return jsonResponse({ error: "Username atau password salah" }, 401);
      }

      const email = usernameToEmail(legacyUser.username);
      const appMetadata = {
        role: legacyUser.role,
        branch_name: legacyUser.branch_name,
        username: legacyUser.username,
        legacy_user_id: legacyUser.id,
      };

      const { data: listData } = await adminClient.auth.admin.listUsers({ perPage: 200 });
      const existingAuth = listData?.users?.find((u) => u.email?.toLowerCase() === email.toLowerCase());

      let authUserId: string;
      if (existingAuth) {
        const { data: updated, error: updErr } = await adminClient.auth.admin.updateUserById(existingAuth.id, {
          password,
          email_confirm: true,
          app_metadata: appMetadata,
        });
        if (updErr || !updated.user) return jsonResponse({ error: updErr?.message || "Gagal memperbarui akun" }, 500);
        authUserId = updated.user.id;
      } else {
        const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          app_metadata: appMetadata,
          user_metadata: { display_name: legacyUser.username },
        });
        if (createErr || !created.user) return jsonResponse({ error: createErr?.message || "Gagal memigrasi akun" }, 500);
        authUserId = created.user.id;
      }

      await adminClient.from("staff_profiles").upsert({
        id: authUserId,
        username: legacyUser.username,
        display_name: legacyUser.username,
        role: legacyUser.role,
        branch_name: legacyUser.branch_name,
        is_active: true,
        visible_password: password,
      });

      // Neutralize legacy hash immediately after migration
      await adminClient.from("users").update({ password_hash: "__MIGRATED__" }).eq("id", legacyUser.id);

      return jsonResponse({ ok: true, email, username: legacyUser.username });
    }

    // Admin-only actions below
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) return jsonResponse({ error: "Autentikasi diperlukan" }, 401);

    const { data: userData, error: userErr } = await adminClient.auth.getUser(token);
    if (userErr || !userData.user) return jsonResponse({ error: "Sesi tidak valid atau sudah berakhir" }, 401);
    if (userData.user.app_metadata?.role !== "admin") return jsonResponse({ error: "Akses khusus Admin" }, 403);

    // 2. List all staff including visible_password
    if (action === "list_users") {
      const [{ data: profiles }, { data: legacyUsers }] = await Promise.all([
        adminClient
          .from("staff_profiles")
          .select("id, username, display_name, role, branch_name, is_active, visible_password, created_at")
          .order("username", { ascending: true }),
        adminClient
          .from("users")
          .select("id, username, role, branch_name")
          .order("id", { ascending: true }),
      ]);

      const migratedSet = new Set((profiles || []).map((p) => p.username.toLowerCase()));
      const combined = [
        ...(profiles || []).map((p) => ({
          id: p.id,
          username: p.username,
          display_name: p.display_name,
          role: p.role,
          branch_name: p.branch_name,
          is_active: p.is_active,
          migrated: true,
          visible_password: p.visible_password || null,
        })),
        ...(legacyUsers || [])
          .filter((u) => !migratedSet.has(String(u.username || "").toLowerCase()))
          .map((u) => ({
            id: `legacy:${u.id}`,
            legacy_id: u.id,
            username: u.username,
            display_name: u.username,
            role: u.role,
            branch_name: u.branch_name,
            is_active: true,
            migrated: false,
            visible_password: null,
          })),
      ];

      return jsonResponse({ users: combined });
    }

    // 3. Create new staff user
    if (action === "create_user") {
      const username = String(body.username || "").trim();
      const displayName = String(body.display_name || username).trim();
      const password = String(body.password || "");
      const role = String(body.role || "employee");
      const branchName = role === "admin" ? null : String(body.branch_name || "").trim() || null;

      if (!username || username.length < 3) return jsonResponse({ error: "Username minimal 3 karakter" }, 400);
      if (password.length < 6) return jsonResponse({ error: "Password minimal 6 karakter" }, 400);
      if (!["admin", "cashier", "employee"].includes(role)) return jsonResponse({ error: "Role tidak valid" }, 400);
      if (role !== "admin" && !branchName) return jsonResponse({ error: "Pilih cabang untuk kasir/karyawan" }, 400);

      const email = usernameToEmail(username);
      const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        app_metadata: { role, branch_name: branchName, username },
        user_metadata: { display_name: displayName },
      });

      if (createErr || !created.user) return jsonResponse({ error: createErr?.message || "Username sudah digunakan" }, 400);

      const { error: profErr } = await adminClient.from("staff_profiles").insert({
        id: created.user.id,
        username,
        display_name: displayName,
        role,
        branch_name: branchName,
        is_active: true,
        visible_password: password,
      });

      if (profErr) {
        await adminClient.auth.admin.deleteUser(created.user.id);
        return jsonResponse({ error: profErr.message }, 400);
      }

      return jsonResponse({
        ok: true,
        user: { id: created.user.id, username, display_name: displayName, role, branch_name: branchName, migrated: true, visible_password: password },
      });
    }

    // 4. Update staff/admin password cleanly & neutralize any legacy hash
    if (action === "update_password") {
      const userId = String(body.user_id || "");
      const newPassword = String(body.new_password || "");
      if (newPassword.length < 6) return jsonResponse({ error: "Password baru minimal 6 karakter" }, 400);

      if (userId.startsWith("legacy:")) {
        const legacyId = parseInt(userId.replace("legacy:", ""), 10);
        const { data: legacyUser } = await adminClient
          .from("users")
          .select("id, username, role, branch_name")
          .eq("id", legacyId)
          .maybeSingle();

        if (!legacyUser) return jsonResponse({ error: "Pengguna tidak ditemukan" }, 404);

        const email = usernameToEmail(legacyUser.username);
        const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
          email,
          password: newPassword,
          email_confirm: true,
          app_metadata: {
            role: legacyUser.role,
            branch_name: legacyUser.branch_name,
            username: legacyUser.username,
            legacy_user_id: legacyUser.id,
          },
          user_metadata: { display_name: legacyUser.username },
        });
        if (createErr || !created.user) return jsonResponse({ error: createErr?.message || "Gagal memperbarui password" }, 400);
        await adminClient.from("staff_profiles").upsert({
          id: created.user.id,
          username: legacyUser.username,
          display_name: legacyUser.username,
          role: legacyUser.role,
          branch_name: legacyUser.branch_name,
          is_active: true,
          visible_password: newPassword,
        });
        await adminClient.from("users").update({ password_hash: "__MIGRATED__" }).eq("id", legacyUser.id);
        return jsonResponse({ ok: true });
      }

      const { error: updErr } = await adminClient.auth.admin.updateUserById(userId, { password: newPassword });
      if (updErr) return jsonResponse({ error: updErr.message }, 400);

      const { data: prof } = await adminClient
        .from("staff_profiles")
        .update({ visible_password: newPassword })
        .eq("id", userId)
        .select("username")
        .maybeSingle();

      if (prof?.username) {
        await adminClient.from("users").update({ password_hash: "__MIGRATED__" }).ilike("username", prof.username);
      }

      return jsonResponse({ ok: true, is_self: userId === userData.user.id });
    }

    // 5. Delete staff user
    if (action === "delete_user") {
      const userId = String(body.user_id || "");
      if (userId === userData.user.id) return jsonResponse({ error: "Tidak bisa menghapus akun Anda sendiri" }, 400);

      if (userId.startsWith("legacy:")) {
        const legacyId = parseInt(userId.replace("legacy:", ""), 10);
        const { data: legacyUser } = await adminClient.from("users").select("role").eq("id", legacyId).maybeSingle();
        if (legacyUser?.role === "admin") return jsonResponse({ error: "Tidak dapat menghapus akun admin" }, 400);
        await adminClient.from("users").delete().eq("id", legacyId);
        return jsonResponse({ ok: true });
      }

      const { data: prof } = await adminClient.from("staff_profiles").select("username, role").eq("id", userId).maybeSingle();
      if (prof?.role === "admin") return jsonResponse({ error: "Tidak dapat menghapus akun admin" }, 400);
      if (prof?.username) await adminClient.from("users").delete().ilike("username", prof.username);
      await adminClient.auth.admin.deleteUser(userId);
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ error: `Action tidak dikenal: ${action}` }, 400);
  } catch (err) {
    console.error("staff-auth error:", err);
    return jsonResponse({ error: err instanceof Error ? err.message : "Terjadi kesalahan server" }, 500);
  }
});
