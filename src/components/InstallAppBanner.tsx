import React, { useEffect, useState } from "react";
import { Download, Smartphone, X } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface InstallAppBannerProps {
  appName?: string;
}

export default function InstallAppBanner({ appName = "Rawon TM" }: InstallAppBannerProps) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(standalone);

    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    window.addEventListener("appinstalled", () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    });
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  if (isInstalled || dismissed) return null;

  const handleInstall = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setIsInstalled(true);
      }
      setDeferredPrompt(null);
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      <div className="bg-orange-50 border border-orange-200 rounded-2xl p-3 flex items-center gap-2.5">
        <div className="w-9 h-9 bg-orange-600 text-white rounded-xl flex items-center justify-center shrink-0">
          <Smartphone className="w-4 h-4" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-xs font-bold text-stone-900 leading-tight truncate">
            Pasang {appName} di Layar Utama
          </p>
          <p className="text-[10px] text-stone-600 leading-tight mt-0.5">
            Buka langsung seperti aplikasi Android
          </p>
        </div>
        <button
          type="button"
          onClick={handleInstall}
          className="px-2.5 py-1.5 bg-orange-600 hover:bg-orange-700 text-white rounded-lg text-[11px] font-bold flex items-center gap-1 shrink-0 active:scale-95 transition"
        >
          <Download className="w-3.5 h-3.5" />
          Pasang
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="text-stone-400 hover:text-stone-700 p-0.5"
          aria-label="Tutup"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {showGuide && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-black text-base">Pasang {appName}</h3>
              <button onClick={() => setShowGuide(false)} className="p-1 rounded-lg hover:bg-stone-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <ol className="text-sm text-stone-700 space-y-2 list-decimal pl-5 leading-relaxed">
              <li>Buka link ini di <strong>Google Chrome</strong> Android.</li>
              <li>Tekan menu titik tiga (<strong>⋮</strong>) di pojok kanan atas.</li>
              <li>Pilih <strong>&quot;Tambahkan ke layar utama&quot;</strong> / <strong>&quot;Instal aplikasi&quot;</strong>.</li>
              <li>Tekan <strong>Instal</strong> — ikon <strong>{appName}</strong> langsung terpasang!</li>
            </ol>
            <button
              onClick={() => setShowGuide(false)}
              className="w-full py-2.5 bg-stone-900 text-white rounded-xl font-bold text-sm"
            >
              Mengerti
            </button>
          </div>
        </div>
      )}
    </>
  );
}
