import React, { useState } from "react";
import { Printer, Bluetooth, RefreshCw, X, Check, Smartphone, AlertCircle, ExternalLink } from "lucide-react";
import { usePrinter } from "../hooks/usePrinter";
import {
  connectPrinter,
  disconnectPrinter,
  printTestPage,
  trySilentReconnect,
  updatePrinterSettings,
  BleChunkSize,
  BleWriteMode,
} from "../services/printer";
import { useToast } from "./ToastProvider";
import { extractErrorMessage } from "../utils/stock";

interface PrinterStatusBarProps {
  showAutoKitchenToggle?: boolean;
  showAutoReceiptToggle?: boolean;
}

export default function PrinterStatusBar({
  showAutoKitchenToggle = false,
  showAutoReceiptToggle = false,
}: PrinterStatusBarProps) {
  const state = usePrinter();
  const { showToast } = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const isRawbt = state.settings.mode === "rawbt";
  const isConnected = isRawbt || state.status === "connected";

  const handleConnect = async () => {
    setBusy(true);
    try {
      await connectPrinter();
      showToast("Printer berhasil terhubung!", "success");
    } catch (err) {
      showToast(extractErrorMessage(err, "Gagal menghubungkan printer"), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleReconnect = async () => {
    setBusy(true);
    try {
      const ok = await trySilentReconnect();
      if (ok) showToast("Printer tersambung kembali!", "success");
      else await connectPrinter();
    } catch (err) {
      showToast(extractErrorMessage(err, "Gagal menyambung ulang"), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleTestPrint = async () => {
    setBusy(true);
    try {
      await printTestPage();
      showToast(
        isRawbt ? "Mengirim tes ke aplikasi RawBT..." : "Struk tes berhasil dikirim ke printer!",
        "success"
      );
    } catch (err) {
      showToast(extractErrorMessage(err, "Tes cetak gagal"), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold border transition active:scale-95 ${
          isConnected
            ? "bg-emerald-600/20 text-emerald-300 border-emerald-500/40"
            : state.status === "connecting"
            ? "bg-amber-600/20 text-amber-300 border-amber-500/40"
            : "bg-red-600/20 text-red-300 border-red-500/40"
        }`}
        title="Pengaturan Printer 58mm"
      >
        <Printer className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">
          {isRawbt
            ? "RawBT"
            : state.status === "connected"
            ? state.deviceName || "Terhubung"
            : state.status === "connecting"
            ? "Menyambung..."
            : "Printer Putus"}
        </span>
        <span
          className={`w-2 h-2 rounded-full ${
            isConnected
              ? "bg-emerald-400"
              : state.status === "connecting"
              ? "bg-amber-400 animate-pulse"
              : "bg-red-400"
          }`}
        />
      </button>

      {open && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden text-stone-900">
            <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200 bg-stone-50">
              <div className="flex items-center gap-2">
                <Printer className="w-5 h-5 text-orange-600" />
                <h2 className="font-black text-base">Printer MINIPOS 58mm</h2>
              </div>
              <button onClick={() => setOpen(false)} className="p-1.5 rounded-lg hover:bg-stone-200">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto pb-safe">
              {/* Mode Selector */}
              <div>
                <p className="text-xs font-bold text-stone-500 uppercase tracking-wider mb-2">
                  Metode Koneksi Printer
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => updatePrinterSettings({ mode: "ble" })}
                    className={`p-3 rounded-xl border-2 text-left transition ${
                      !isRawbt ? "border-orange-600 bg-orange-50" : "border-stone-200 hover:border-stone-300"
                    }`}
                  >
                    <Bluetooth className={`w-5 h-5 mb-1 ${!isRawbt ? "text-orange-600" : "text-stone-400"}`} />
                    <div className="font-bold text-sm">Bluetooth Langsung</div>
                    <div className="text-[11px] text-stone-500">Tanpa app tambahan</div>
                  </button>
                  <button
                    onClick={() => updatePrinterSettings({ mode: "rawbt" })}
                    className={`p-3 rounded-xl border-2 text-left transition ${
                      isRawbt ? "border-emerald-600 bg-emerald-50" : "border-stone-200 hover:border-stone-300"
                    }`}
                  >
                    <Smartphone className={`w-5 h-5 mb-1 ${isRawbt ? "text-emerald-600" : "text-stone-400"}`} />
                    <div className="font-bold text-sm">Aplikasi RawBT</div>
                    <div className="text-[11px] text-emerald-700 font-semibold">Rekomendasi anti-putus!</div>
                  </button>
                </div>
              </div>

              {isRawbt ? (
                <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 space-y-2">
                  <p className="font-bold flex items-center gap-1.5">
                    <Check className="w-4 h-4 text-emerald-600" />
                    Mode RawBT Aktif (Classic Bluetooth SPP)
                  </p>
                  <ol className="list-decimal pl-4 space-y-1 text-emerald-800 leading-relaxed">
                    <li>Pasang aplikasi gratis <strong>RawBT Print Service</strong> dari Play Store.</li>
                    <li>Buka RawBT → Pengaturan → pilih printer <strong>MINIPOS 58mm</strong> Anda & atur lebar kertas <strong>58mm</strong>.</li>
                    <li>Kembali ke aplikasi kasir ini dan tekan <strong>Tes Cetak</strong> di bawah.</li>
                  </ol>
                  <a
                    href="https://play.google.com/store/apps/details?id=ru.a402d.rawbtprinter"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-bold text-emerald-700 underline pt-1"
                  >
                    Buka RawBT di Play Store
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold text-stone-500 uppercase">Status Bluetooth</div>
                      <div className="text-sm font-bold truncate">
                        {state.status === "connected"
                          ? `Terhubung: ${state.deviceName || "Printer 58mm"}`
                          : state.status === "connecting"
                          ? "Sedang menyambungkan..."
                          : state.deviceName
                          ? `Terputus (${state.deviceName})`
                          : "Belum terhubung"}
                      </div>
                      {state.activeWriteMode && state.status === "connected" && (
                        <div className="text-[11px] text-emerald-700 font-semibold">
                          Protokol: {state.activeWriteMode} • {state.settings.chunkSize}B
                        </div>
                      )}
                      {state.lastError && (
                        <div className="text-[11px] text-red-600 flex items-start gap-1 mt-1 leading-snug">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>{state.lastError}</span>
                        </div>
                      )}
                    </div>
                    {state.status === "connected" && (
                      <button
                        onClick={disconnectPrinter}
                        className="px-3 py-1.5 text-xs font-bold bg-stone-200 hover:bg-stone-300 rounded-lg shrink-0"
                      >
                        Putus
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={handleConnect}
                      disabled={busy}
                      className="py-2.5 px-3 bg-orange-600 hover:bg-orange-700 disabled:opacity-60 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1.5"
                    >
                      <Bluetooth className="w-4 h-4" />
                      Pilih Printer
                    </button>
                    <button
                      onClick={handleReconnect}
                      disabled={busy}
                      className="py-2.5 px-3 bg-stone-900 hover:bg-stone-800 disabled:opacity-60 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1.5"
                    >
                      <RefreshCw className={`w-4 h-4 ${busy ? "animate-spin" : ""}`} />
                      Sambung Ulang
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <p className="text-[10px] font-bold text-stone-500 uppercase mb-1">Mode Kirim</p>
                      <div className="grid grid-cols-2 gap-1">
                        {([
                          { id: "safe", label: "Aman" },
                          { id: "fast", label: "Cepat" },
                        ] as { id: BleWriteMode; label: string }[]).map((m) => (
                          <button
                            key={m.id}
                            onClick={() => updatePrinterSettings({ writeMode: m.id })}
                            className={`py-1.5 rounded-lg text-[11px] font-bold border ${
                              state.settings.writeMode === m.id
                                ? "bg-stone-900 text-white border-stone-900"
                                : "bg-white text-stone-700 border-stone-300"
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold text-stone-500 uppercase mb-1">Ukuran Paket</p>
                      <div className="grid grid-cols-3 gap-1">
                        {([20, 64, 100] as BleChunkSize[]).map((sz) => (
                          <button
                            key={sz}
                            onClick={() => updatePrinterSettings({ chunkSize: sz })}
                            className={`py-1.5 rounded-lg text-[11px] font-bold border ${
                              state.settings.chunkSize === sz
                                ? "bg-stone-900 text-white border-stone-900"
                                : "bg-white text-stone-700 border-stone-300"
                            }`}
                          >
                            {sz}B
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <p className="text-[11px] text-stone-500 leading-snug">
                    Tips: Jika printer MINIPOS masih sering putus saat layar HP mati, ganti ke tab <strong>Aplikasi RawBT</strong> (paling stabil di Android).
                  </p>
                </div>
              )}

              {(showAutoKitchenToggle || showAutoReceiptToggle) && (
                <div className="space-y-2 pt-2 border-t border-stone-200">
                  <p className="text-xs font-bold text-stone-500 uppercase tracking-wider">
                    Cetak Otomatis
                  </p>
                  {showAutoKitchenToggle && (
                    <label className="flex items-center justify-between p-3 bg-stone-50 rounded-xl border border-stone-200 cursor-pointer">
                      <div>
                        <div className="text-sm font-bold">Auto-cetak Tiket Dapur</div>
                        <div className="text-[11px] text-stone-500">Cetak otomatis saat pesanan baru / tambahan masuk</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={state.settings.autoPrintKitchen}
                        onChange={(e) => updatePrinterSettings({ autoPrintKitchen: e.target.checked })}
                        className="w-5 h-5 accent-orange-600"
                      />
                    </label>
                  )}
                  {showAutoReceiptToggle && (
                    <label className="flex items-center justify-between p-3 bg-stone-50 rounded-xl border border-stone-200 cursor-pointer">
                      <div>
                        <div className="text-sm font-bold">Auto-cetak Struk Lunas</div>
                        <div className="text-[11px] text-stone-500">Cetak otomatis setelah pembayaran selesai</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={state.settings.autoPrintReceipt}
                        onChange={(e) => updatePrinterSettings({ autoPrintReceipt: e.target.checked })}
                        className="w-5 h-5 accent-orange-600"
                      />
                    </label>
                  )}
                </div>
              )}

              <button
                onClick={handleTestPrint}
                disabled={busy}
                className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-xl font-bold text-sm flex items-center justify-center gap-2"
              >
                <Printer className="w-4 h-4" />
                Tes Cetak Struk
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
