import { useState, useEffect, useCallback } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase, usernameToEmail, invokeStaffAuth } from "../lib/supabase";
import { StaffUser, UserRole } from "../types/pos";
import { formatBranchName } from "../utils/format";
import { extractErrorMessage } from "../utils/stock";

const LAST_PORTAL_KEY = "rawon_tm_last_portal";

function sessionToStaffUser(session: Session | null): StaffUser | null {
  if (!session?.user) return null;
  const meta = session.user.app_metadata || {};
  const role = meta.role as UserRole | undefined;
  if (!role || !["admin", "cashier", "employee"].includes(role)) {
    return null;
  }
  return {
    id: session.user.id,
    username: String(meta.username || session.user.email?.split("@")[0] || "staff"),
    display_name: String(session.user.user_metadata?.display_name || meta.username || "Staff"),
    role,
    branch_name: meta.branch_name ? String(meta.branch_name) : null,
    email: session.user.email,
  };
}

export function saveLastPortal(path: string) {
  try {
    localStorage.setItem(LAST_PORTAL_KEY, path);
  } catch {
    // ignore
  }
}

export function getLastPortal(): string | null {
  try {
    return localStorage.getItem(LAST_PORTAL_KEY);
  } catch {
    return null;
  }
}

export function useAuth(allowedRoles?: UserRole[], requiredBranch?: string) {
  const [user, setUser] = useState<StaffUser | null>(null);
  const [isInitializing, setIsInitializing] = useState(true);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setUser(sessionToStaffUser(data.session));
      setIsInitializing(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      setUser(sessionToStaffUser(session));
      setIsInitializing(false);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const login = useCallback(async (username: string, password: string): Promise<StaffUser> => {
    const cleanUser = username.trim();
    if (!cleanUser || !password) {
      const msg = "Username dan password wajib diisi.";
      setLoginError(msg);
      throw new Error(msg);
    }

    setIsLoggingIn(true);
    setLoginError(null);
    const email = usernameToEmail(cleanUser);

    try {
      const direct = await supabase.auth.signInWithPassword({ email, password });
      let session = direct.data.session;

      if (direct.error || !session) {
        const res = await invokeStaffAuth<{ ok: boolean; email: string }>(
          { action: "migrate_login", username: cleanUser, password },
          false
        );
        const afterMigrate = await supabase.auth.signInWithPassword({
          email: res.email || email,
          password,
        });
        if (afterMigrate.error || !afterMigrate.data.session) {
          throw new Error("Username atau password salah.");
        }
        session = afterMigrate.data.session;
      }

      const staff = sessionToStaffUser(session);
      if (!staff) {
        await supabase.auth.signOut();
        throw new Error("Akun ini belum memiliki izin akses POS.");
      }

      if (allowedRoles && !allowedRoles.includes(staff.role)) {
        await supabase.auth.signOut();
        throw new Error("Akun Anda tidak memiliki akses ke aplikasi ini.");
      }

      if (
        requiredBranch &&
        staff.role !== "admin" &&
        staff.branch_name &&
        staff.branch_name !== requiredBranch
      ) {
        await supabase.auth.signOut();
        throw new Error(
          `Akun ini khusus cabang ${formatBranchName(staff.branch_name)}, bukan ${formatBranchName(requiredBranch)}.`
        );
      }

      setUser(staff);
      return staff;
    } catch (err) {
      const msg = extractErrorMessage(err, "Gagal masuk. Periksa username & password.");
      setLoginError(msg);
      throw new Error(msg);
    } finally {
      setIsLoggingIn(false);
    }
  }, [allowedRoles, requiredBranch]);

  const logout = useCallback(async () => {
    await supabase.auth.signOut();
    setUser(null);
  }, []);

  const wrongBranch = Boolean(
    user &&
      requiredBranch &&
      user.role !== "admin" &&
      user.branch_name &&
      user.branch_name !== requiredBranch
  );

  const wrongRole = Boolean(user && allowedRoles && !allowedRoles.includes(user.role));

  return {
    user,
    isAuthenticated: Boolean(user && !wrongRole && !wrongBranch),
    isWrongRole: wrongRole,
    isWrongBranch: wrongBranch,
    wrongBranchMessage: wrongBranch
      ? `Akun "${user?.username}" khusus cabang ${formatBranchName(user?.branch_name)}, bukan ${formatBranchName(requiredBranch)}.`
      : null,
    isInitializing,
    isLoggingIn,
    loginError,
    setLoginError,
    login,
    logout,
  };
}
