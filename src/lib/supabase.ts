import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;

if (!supabaseUrl || !supabaseKey) {
  console.error("Konfigurasi Supabase (VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY) belum diatur!");
}

export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
});

export function usernameToEmail(username: string): string {
  const clean = username.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "_");
  return `${clean}@pos.rawontm.local`;
}

export async function invokeStaffAuth<T = unknown>(
  payload: Record<string, unknown>,
  requireSession = true
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    apikey: supabaseKey,
  };

  if (requireSession) {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } else {
    headers.Authorization = `Bearer ${supabaseKey}`;
  }

  const res = await fetch(`${supabaseUrl}/functions/v1/staff-auth`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || "Gagal menghubungi layanan akun");
  }
  return data as T;
}
