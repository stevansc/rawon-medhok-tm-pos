import React, { useState } from "react";
import { Lock, User, Eye, EyeOff } from "lucide-react";
import InstallAppBanner from "./InstallAppBanner";

interface LoginScreenProps {
  title: string;
  subtitle: string;
  installAppName?: string;
  icon: React.ReactNode;
  accentClass?: string;
  isLoggingIn: boolean;
  error: string | null;
  onLogin: (username: string, password: string) => Promise<unknown>;
  wrongRoleMessage?: string | null;
  onLogoutWrongRole?: () => void;
}

export default function LoginScreen({
  title,
  subtitle,
  installAppName,
  icon,
  accentClass = "bg-orange-600",
  isLoggingIn,
  error,
  onLogin,
  wrongRoleMessage,
  onLogoutWrongRole,
}: LoginScreenProps) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await onLogin(username, password);
    } catch {
      // handled by hook
    }
  };

  return (
    <div className="min-h-screen bg-stone-100 flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-3">
        <div className="bg-white rounded-2xl shadow-xl border border-stone-200 overflow-hidden">
          <div className="bg-stone-900 px-6 py-7 text-center text-white">
            <div className={`w-16 h-16 ${accentClass} rounded-2xl flex items-center justify-center mx-auto mb-3 shadow-lg`}>
              {icon}
            </div>
            <h1 className="text-xl font-black tracking-tight">{title}</h1>
            <p className="text-xs text-stone-400 mt-1">{subtitle}</p>
          </div>

          <div className="p-6">
            {wrongRoleMessage ? (
              <div className="text-center space-y-4">
                <div className="p-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl text-sm font-medium">
                  {wrongRoleMessage}
                </div>
                {onLogoutWrongRole && (
                  <button
                    onClick={onLogoutWrongRole}
                    className="w-full py-3 bg-stone-900 text-white rounded-xl font-bold text-sm active:scale-[0.98] transition"
                  >
                    Keluar & Ganti Akun
                  </button>
                )}
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                {error && (
                  <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl text-xs font-semibold">
                    {error}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-stone-600 uppercase tracking-wider mb-1.5">
                    Username
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      autoComplete="username"
                      autoCapitalize="none"
                      placeholder="Masukkan username"
                      required
                      className="w-full pl-10 pr-4 py-3 rounded-xl border border-stone-300 bg-stone-50 focus:bg-white focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 outline-none text-sm font-medium"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-stone-600 uppercase tracking-wider mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPass ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete="current-password"
                      placeholder="Masukkan password"
                      required
                      className="w-full pl-10 pr-11 py-3 rounded-xl border border-stone-300 bg-stone-50 focus:bg-white focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 outline-none text-sm font-medium"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 p-1"
                    >
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isLoggingIn}
                  className="w-full py-3.5 bg-orange-600 hover:bg-orange-700 disabled:opacity-60 text-white rounded-xl font-bold text-sm shadow-md active:scale-[0.98] transition"
                >
                  {isLoggingIn ? "Memeriksa akun..." : "Masuk"}
                </button>
              </form>
            )}
          </div>
        </div>

        <InstallAppBanner appName={installAppName || title} />
      </div>
    </div>
  );
}
