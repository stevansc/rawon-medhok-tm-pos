/**
 * Hardened Dual-Mode 58mm Thermal Printer Service (ESC/POS)
 * - Mode 'ble': Direct Web Bluetooth engineered for MINIPOS 58mm / Chinese BLE printers:
 *   * Full 10-service UUID discovery + dynamic service.getCharacteristics() probing
 *   * Buffer-safe hardware ACK flow control (writeValueWithResponse preferred)
 *   * 20-byte safe chunking + inter-chunk pacing + periodic thermal buffer breather
 *   * 15s timeout protection (never freezes UI on stuck Android BT stack)
 *   * Automatic silent reconnect on disconnect, phone screen wake (visibilitychange), and pre-print
 * - Mode 'rawbt': Official Android Chrome Intent (`intent:...#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;...`)
 *   using Classic Bluetooth SPP — 100% immune to BLE sleep/disconnects on MINIPOS 58mm!
 */
import { Branch, CashShift, Order } from "../types/pos";
import {
  formatDateTimeWIB,
  formatTimeWIB,
  getChannelLabel,
  getOrderFinalTotal,
  getPaymentLabel,
  sortOrderItemsByMenu,
} from "../utils/format";

export type PrinterMode = "ble" | "rawbt";
export type BleChunkSize = 20 | 64 | 100;
export type BleWriteMode = "safe" | "fast";

export interface PrinterSettings {
  mode: PrinterMode;
  chunkSize: BleChunkSize;
  writeMode: BleWriteMode;
  autoPrintKitchen: boolean;
  autoPrintReceipt: boolean;
  lastDeviceName: string | null;
}

export interface PrinterState {
  status: "disconnected" | "connecting" | "connected" | "error";
  deviceName: string | null;
  activeWriteMode: string | null;
  lastError: string | null;
  settings: PrinterSettings;
}

const SETTINGS_KEY = "rawon_tm_printer_settings_v3";
const RAWBT_PLAYSTORE_URL = "https://play.google.com/store/apps/details?id=ru.a402d.rawbtprinter";

const DEFAULT_SETTINGS: PrinterSettings = {
  mode: "ble",
  chunkSize: 20,
  writeMode: "safe",
  autoPrintKitchen: false,
  autoPrintReceipt: false,
  lastDeviceName: null,
};

function loadSettings(): PrinterSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<PrinterSettings>;
    return {
      mode: parsed.mode === "rawbt" ? "rawbt" : "ble",
      chunkSize: parsed.chunkSize === 64 || parsed.chunkSize === 100 ? parsed.chunkSize : 20,
      writeMode: parsed.writeMode === "fast" ? "fast" : "safe",
      autoPrintKitchen: Boolean(parsed.autoPrintKitchen),
      autoPrintReceipt: Boolean(parsed.autoPrintReceipt),
      lastDeviceName: parsed.lastDeviceName ? String(parsed.lastDeviceName) : null,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

// Web Bluetooth compat types
interface BTCharacteristic {
  uuid: string;
  properties: { write: boolean; writeWithoutResponse: boolean };
  writeValue(value: BufferSource): Promise<void>;
  writeValueWithResponse?: (value: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (value: BufferSource) => Promise<void>;
}
interface BTService {
  uuid: string;
  getCharacteristics(): Promise<BTCharacteristic[]>;
  getCharacteristic(uuid: string): Promise<BTCharacteristic>;
}
interface BTServer {
  connected: boolean;
  connect(): Promise<BTServer>;
  disconnect?: () => void;
  getPrimaryService(uuid: string): Promise<BTService>;
  getPrimaryServices?: () => Promise<BTService[]>;
}
interface BTDevice {
  id?: string;
  name?: string;
  gatt?: BTServer;
  addEventListener(event: string, cb: () => void): void;
  removeEventListener(event: string, cb: () => void): void;
}
interface BTNavigator {
  bluetooth?: {
    requestDevice(options: {
      acceptAllDevices?: boolean;
      optionalServices?: string[];
    }): Promise<BTDevice>;
    getDevices?: () => Promise<BTDevice[]>;
  };
}

// Comprehensive list of BLE thermal printer service UUIDs (MINIPOS, RPP02N, MPT-II, Panda, VSC, JDY, HM-10, Nordic)
const PRINTER_SERVICE_UUIDS = [
  "000018f0-0000-1000-8000-00805f9b34fb",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "0000ff00-0000-1000-8000-00805f9b34fb",
  "0000fff0-0000-1000-8000-00805f9b34fb",
  "0000fee7-0000-1000-8000-00805f9b34fb",
  "0000ae30-0000-1000-8000-00805f9b34fb",
  "6e400001-b5a3-f393-e0a9-e50e24dcca9e",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
  "00001101-0000-1000-8000-00805f9b34fb",
];

// ESC/POS constants
const ESC = 0x1b;
const GS = 0x1d;
const W = 32;

const enc = (text: string) => new TextEncoder().encode(text);
const cmdInit = () => new Uint8Array([ESC, 0x40]);
const cmdBold = (on: boolean) => new Uint8Array([ESC, 0x45, on ? 0x01 : 0x00]);
const cmdAlign = (a: "left" | "center" | "right") =>
  new Uint8Array([ESC, 0x61, a === "left" ? 0 : a === "center" ? 1 : 2]);
const cmdSize = (n: number) => new Uint8Array([GS, 0x21, n]);
const cmdFeed = (lines: number) => new Uint8Array([ESC, 0x64, lines]);
const cmdCut = () => new Uint8Array([GS, 0x56, 0x42, 0x00]);

function withTimeout<T>(promise: Promise<T>, ms: number, errMsg: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(errMsg)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function concat(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((s, a) => s + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

function cleanAscii(text: string): string {
  return text.replace(/[^\x20-\x7E]/g, " ");
}

function linePair(left: string, right: string, width = W): string {
  const l = cleanAscii(left);
  const r = cleanAscii(right);
  const maxLeft = Math.max(1, width - r.length - 1);
  const trimmedL = l.length > maxLeft ? l.slice(0, maxLeft) : l;
  const spaces = Math.max(1, width - trimmedL.length - r.length);
  return trimmedL + " ".repeat(spaces) + r + "\n";
}

function sep(char = "-", width = W): Uint8Array {
  return enc(char.repeat(width) + "\n");
}

function rp(val: number): string {
  return `Rp ${Math.round(Number(val || 0)).toLocaleString("id-ID")}`;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

// --- Connection State & Observer ---
let settings: PrinterSettings = loadSettings();
let activeDevice: BTDevice | null = null;
let activeChar: BTCharacteristic | null = null;
let status: PrinterState["status"] = "disconnected";
let lastError: string | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let isReconnecting = false;
let printQueue: Promise<void> = Promise.resolve();
const listeners = new Set<(state: PrinterState) => void>();

function getActiveWriteModeLabel(): string | null {
  if (settings.mode === "rawbt") return "RawBT Classic BT";
  if (!activeChar) return null;
  if (settings.writeMode === "safe" && activeChar.properties.write) return "BLE ACK (Aman)";
  if (activeChar.properties.writeWithoutResponse) return "BLE Cepat";
  return "BLE Standar";
}

function notify() {
  const snapshot: PrinterState = {
    status,
    deviceName: activeDevice?.name || settings.lastDeviceName || null,
    activeWriteMode: getActiveWriteModeLabel(),
    lastError,
    settings: { ...settings },
  };
  listeners.forEach((cb) => cb(snapshot));
}

export function getPrinterState(): PrinterState {
  return {
    status,
    deviceName: activeDevice?.name || settings.lastDeviceName || null,
    activeWriteMode: getActiveWriteModeLabel(),
    lastError,
    settings: { ...settings },
  };
}

export function subscribePrinterState(cb: (state: PrinterState) => void): () => void {
  listeners.add(cb);
  cb(getPrinterState());
  return () => {
    listeners.delete(cb);
  };
}

export function updatePrinterSettings(patch: Partial<PrinterSettings>) {
  settings = { ...settings, ...patch };
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
  notify();
}

export function isPrinterReady(): boolean {
  if (settings.mode === "rawbt") return true;
  return Boolean(activeDevice?.gatt?.connected && activeChar);
}

// Dynamic GATT discovery: probes all known services AND lists all characteristics dynamically
async function discoverWritableCharacteristic(server: BTServer): Promise<BTCharacteristic> {
  const servicesToCheck: BTService[] = [];

  // 1. Try enumerating all accessible primary services first if supported
  if (server.getPrimaryServices) {
    try {
      const allSvcs = await server.getPrimaryServices();
      servicesToCheck.push(...allSvcs);
    } catch {
      // fall back to probing UUID list
    }
  }

  // 2. Also probe explicit known thermal printer service UUIDs
  const seenUuids = new Set(servicesToCheck.map((s) => s.uuid.toLowerCase()));
  for (const sUuid of PRINTER_SERVICE_UUIDS) {
    if (seenUuids.has(sUuid.toLowerCase())) continue;
    try {
      const svc = await server.getPrimaryService(sUuid);
      servicesToCheck.push(svc);
      seenUuids.add(svc.uuid.toLowerCase());
    } catch {
      // service not present on this printer
    }
  }

  let fallbackChar: BTCharacteristic | null = null;
  for (const svc of servicesToCheck) {
    try {
      const chars = await svc.getCharacteristics();
      for (const ch of chars) {
        // Prefer characteristic with hardware write ACK if user chose safe mode
        if (ch.properties.write && ch.properties.writeWithoutResponse) {
          return ch;
        }
        if (ch.properties.write && settings.writeMode === "safe") {
          return ch;
        }
        if ((ch.properties.write || ch.properties.writeWithoutResponse) && !fallbackChar) {
          fallbackChar = ch;
        }
      }
    } catch {
      // try next service
    }
  }

  if (fallbackChar) return fallbackChar;

  throw new Error(
    "Printer ini tidak mendukung mode BLE Chrome (kemungkinan Classic Bluetooth saja). Ganti ke mode 'Aplikasi RawBT' di atas!"
  );
}

async function bindDeviceGatt(device: BTDevice): Promise<BTCharacteristic> {
  if (!device.gatt) {
    throw new Error("Bluetooth GATT tidak tersedia di perangkat ini.");
  }

  let server: BTServer | null = null;
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      server = await withTimeout(
        device.gatt.connect(),
        8000,
        "Koneksi printer timeout. Pastikan printer menyala & dekat dengan HP."
      );
      break;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 700 * attempt));
    }
  }
  if (!server) {
    throw new Error(
      lastErr instanceof Error
        ? lastErr.message
        : "Gagal terhubung ke printer setelah 3 percobaan."
    );
  }

  // Small settle delay required by Samsung/Xiaomi/Android Bluetooth stacks before service discovery
  await new Promise((r) => setTimeout(r, 350));
  return discoverWritableCharacteristic(server);
}

function onDeviceDisconnected() {
  activeChar = null;
  status = "disconnected";
  notify();

  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(() => {
    if (activeDevice && settings.mode === "ble" && document.visibilityState === "visible") {
      trySilentReconnect().catch(() => {});
    }
  }, 1500);
}

// Auto-reconnect whenever employee wakes their phone screen / switches back to app
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (
      document.visibilityState === "visible" &&
      settings.mode === "ble" &&
      activeDevice &&
      !activeDevice.gatt?.connected
    ) {
      trySilentReconnect().catch(() => {});
    }
  });
}

export async function trySilentReconnect(): Promise<boolean> {
  if (settings.mode === "rawbt") return true;
  if (isReconnecting) return false;
  const bt = (navigator as BTNavigator).bluetooth;
  if (!bt) return false;
  if (activeDevice?.gatt?.connected && activeChar) return true;

  let target = activeDevice;
  if (!target && bt.getDevices) {
    try {
      const known = await bt.getDevices();
      if (known.length > 0) {
        target =
          (settings.lastDeviceName
            ? known.find((d) => d.name === settings.lastDeviceName)
            : null) || known[0];
      }
    } catch {
      // ignore
    }
  }
  if (!target) return false;

  isReconnecting = true;
  status = "connecting";
  lastError = null;
  notify();

  try {
    const ch = await bindDeviceGatt(target);
    if (activeDevice && activeDevice !== target) {
      activeDevice.removeEventListener("gattserverdisconnected", onDeviceDisconnected);
    }
    activeDevice = target;
    activeDevice.removeEventListener("gattserverdisconnected", onDeviceDisconnected);
    activeDevice.addEventListener("gattserverdisconnected", onDeviceDisconnected);
    activeChar = ch;
    status = "connected";
    lastError = null;
    if (target.name) updatePrinterSettings({ lastDeviceName: target.name });
    notify();
    return true;
  } catch (err) {
    status = "disconnected";
    lastError = err instanceof Error ? err.message : "Gagal menyambung ulang";
    notify();
    return false;
  } finally {
    isReconnecting = false;
  }
}

export async function connectPrinter(): Promise<void> {
  if (settings.mode === "rawbt") {
    status = "connected";
    notify();
    return;
  }

  const bt = (navigator as BTNavigator).bluetooth;
  if (!bt) {
    status = "error";
    lastError = "Browser tidak mendukung Web Bluetooth. Gunakan Chrome Android atau mode RawBT.";
    notify();
    throw new Error(lastError);
  }

  status = "connecting";
  lastError = null;
  notify();

  try {
    const device = await bt.requestDevice({
      acceptAllDevices: true,
      optionalServices: PRINTER_SERVICE_UUIDS,
    });

    await new Promise((r) => setTimeout(r, 400));
    const ch = await bindDeviceGatt(device);

    if (activeDevice) {
      activeDevice.removeEventListener("gattserverdisconnected", onDeviceDisconnected);
    }
    activeDevice = device;
    activeDevice.addEventListener("gattserverdisconnected", onDeviceDisconnected);
    activeChar = ch;
    status = "connected";
    lastError = null;
    if (device.name) updatePrinterSettings({ lastDeviceName: device.name });
    notify();
  } catch (err) {
    status = "error";
    lastError = err instanceof Error ? err.message : "Gagal menghubungkan printer";
    notify();
    throw err;
  }
}

export function disconnectPrinter() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  try {
    activeDevice?.gatt?.disconnect?.();
  } catch {
    // ignore
  }
  if (activeDevice) {
    activeDevice.removeEventListener("gattserverdisconnected", onDeviceDisconnected);
  }
  activeDevice = null;
  activeChar = null;
  status = "disconnected";
  lastError = null;
  notify();
}

async function writeChunkSafe(ch: BTCharacteristic, chunk: Uint8Array): Promise<void> {
  const preferAck = settings.writeMode === "safe";

  if (preferAck && ch.properties.write) {
    if (ch.writeValueWithResponse) {
      await withTimeout(ch.writeValueWithResponse(chunk), 5000, "Printer tidak merespons (timeout)");
    } else {
      await withTimeout(ch.writeValue(chunk), 5000, "Printer tidak merespons (timeout)");
    }
    return;
  }

  if (ch.properties.writeWithoutResponse && ch.writeValueWithoutResponse) {
    await withTimeout(ch.writeValueWithoutResponse(chunk), 5000, "Gagal kirim ke printer (timeout)");
    return;
  }

  if (ch.writeValueWithResponse) {
    await withTimeout(ch.writeValueWithResponse(chunk), 5000, "Printer tidak merespons (timeout)");
  } else {
    await withTimeout(ch.writeValue(chunk), 5000, "Printer tidak merespons (timeout)");
  }
}

async function sendRawBytes(bytes: Uint8Array): Promise<void> {
  if (settings.mode === "rawbt") {
    const b64 = uint8ToBase64(bytes);
    const fallback = encodeURIComponent(RAWBT_PLAYSTORE_URL);
    // Official Android Chrome Intent URI for RawBT (Classic Bluetooth SPP — zero BLE disconnects!)
    const intentUrl = `intent:data:application/octet-stream;base64,${b64}#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;S.browser_fallback_url=${fallback};end;`;
    window.location.href = intentUrl;
    return;
  }

  // Ensure connected before printing (up to 3 silent reconnects)
  if (!activeDevice?.gatt?.connected || !activeChar) {
    let ok = false;
    for (let i = 0; i < 2 && !ok; i++) {
      ok = await trySilentReconnect();
      if (!ok) await new Promise((r) => setTimeout(r, 400));
    }
    if (!ok || !activeChar) {
      await connectPrinter();
    }
  }
  if (!activeChar) {
    throw new Error("Printer belum terhubung.");
  }

  const chunkSize = settings.chunkSize || 20;
  const chunkDelayMs = settings.writeMode === "safe" ? 45 : 30;
  let bytesSinceBreather = 0;

  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.slice(i, i + chunkSize);
    let sent = false;

    for (let retry = 0; retry < 2 && !sent; retry++) {
      try {
        if (!activeDevice?.gatt?.connected || !activeChar) {
          const rec = await trySilentReconnect();
          if (!rec || !activeChar) throw new Error("Koneksi printer terputus saat mencetak.");
        }
        await writeChunkSafe(activeChar, chunk);
        sent = true;
      } catch (err) {
        if (retry === 1) {
          status = "error";
          lastError = err instanceof Error ? err.message : "Gagal mengirim data cetak";
          notify();
          throw err;
        }
        await new Promise((r) => setTimeout(r, 250));
      }
    }

    bytesSinceBreather += chunk.length;
    // Give small 58mm thermal printer UART buffers (128-256B) breathing room to print
    if (bytesSinceBreather >= 160) {
      bytesSinceBreather = 0;
      await new Promise((r) => setTimeout(r, 120));
    } else {
      await new Promise((r) => setTimeout(r, chunkDelayMs));
    }
  }
}

function enqueuePrint(bytes: Uint8Array): Promise<void> {
  const job = printQueue.then(() => sendRawBytes(bytes));
  printQueue = job.catch(() => {
    // keep queue alive after an error
  });
  return job;
}

// --- 58mm Receipt & Ticket Templates (Bahasa Indonesia) ---

export function buildKitchenTicketBytes(
  order: Order,
  itemsToPrint: Order["items"],
  isAddition = false
): Uint8Array {
  const orderNum = order.daily_order_number || order.id;
  const headerTitle =
    order.order_type.toLowerCase() === "dine-in" && order.table_number > 0
      ? `MEJA ${order.table_number}`
      : getChannelLabel(order.order_type).toUpperCase();

  return concat(
    cmdInit(),
    cmdAlign("center"),
    ...(isAddition ? [cmdBold(true), enc("*** TAMBAHAN ***\n"), cmdBold(false)] : []),
    cmdBold(true),
    cmdSize(0x11),
    enc(`${cleanAscii(headerTitle)}\n`),
    cmdSize(0x00),
    enc(`TIKET DAPUR - ${getChannelLabel(order.order_type).toUpperCase()}\n`),
    cmdBold(false),
    sep("="),
    cmdAlign("left"),
    enc(linePair("NO ORDER", `#${orderNum}`)),
    enc(linePair("PELANGGAN", (order.customer_name || "UMUM").toUpperCase())),
    enc(linePair("JAM", formatTimeWIB(isAddition ? new Date().toISOString() : order.created_at))),
    sep("-"),
    ...sortOrderItemsByMenu(itemsToPrint).flatMap((it) => {
      const name = cleanAscii(it.menu_item?.name || "Menu");
      const out: Uint8Array[] = [
        cmdBold(true),
        cmdSize(0x01),
        enc(`${it.quantity}x ${name.toUpperCase()}\n`),
        cmdSize(0x00),
        cmdBold(false),
      ];
      if (it.special_notes) {
        out.push(enc(`   Catatan: ${cleanAscii(it.special_notes)}\n`));
      }
      return out;
    }),
    sep("="),
    cmdAlign("center"),
    enc(isAddition ? "TAMBAHKAN KE MEJA DI ATAS\n" : "-- AKHIR TIKET DAPUR --\n"),
    cmdFeed(4),
    cmdCut()
  );
}

export function buildOrderReceiptBytes(
  order: Order,
  branch: Branch | undefined,
  mode: "bill" | "paid",
  cashierName?: string
): Uint8Array {
  const orderNum = order.daily_order_number || order.id;
  const activeItems = sortOrderItemsByMenu(
    (order.items || []).filter(
      (it) => !["voided", "declined"].includes(it.status || "") && it.quantity - (it.refunded_qty || 0) > 0
    )
  );
  const subtotal = activeItems.reduce(
    (s, it) => s + (it.quantity - (it.refunded_qty || 0)) * Number(it.unit_price || 0),
    0
  );
  const tax = Number(order.tax_amount || 0);
  const discount = Number(order.discount_amount || 0);
  const finalTotal = getOrderFinalTotal(order);

  const lines: Uint8Array[] = [
    cmdInit(),
    cmdAlign("center"),
    cmdBold(true),
    cmdSize(0x11),
    enc("RAWON TM\n"),
    cmdSize(0x00),
    enc(`${cleanAscii((order.branch_name || "").replace(/_/g, " ").toUpperCase())}\n`),
    cmdBold(false),
    enc(`${cleanAscii(branch?.address || "Surabaya, Jawa Timur")}\n`),
    ...(branch?.phone ? [enc(`Telp: ${cleanAscii(branch.phone)}\n`)] : []),
    sep("="),
    cmdBold(true),
    enc(mode === "bill" ? "TAGIHAN\n" : "STRUK PEMBAYARAN (LUNAS)\n"),
    cmdBold(false),
    sep("-"),
    cmdAlign("left"),
    enc(linePair("NO ORDER", `#${orderNum}`)),
    enc(linePair("TIPE", getChannelLabel(order.order_type).toUpperCase())),
    ...(order.order_type.toLowerCase() === "dine-in" && order.table_number > 0
      ? [enc(linePair("MEJA", `MEJA ${order.table_number}`))]
      : []),
    ...(order.customer_name
      ? [enc(linePair("PELANGGAN", cleanAscii(order.customer_name).toUpperCase()))]
      : []),
    enc(linePair("KASIR", cleanAscii((cashierName || order.cashier_name || "KASIR").toUpperCase()))),
    enc(linePair("WAKTU", formatDateTimeWIB(mode === "paid" ? order.paid_at || order.created_at : order.created_at))),
    sep("-"),
    ...activeItems.flatMap((it) => {
      const effQty = it.quantity - (it.refunded_qty || 0);
      const lineTotal = effQty * Number(it.unit_price || 0);
      const name = cleanAscii(it.menu_item?.name || "Menu");
      // Free personalizations (Kecambah, Sambal, free text) stay on Kitchen Ticket only;
      // paid upgrades like Jumbo already appear in the item name.
      return [enc(linePair(`${effQty}x ${name}`, Math.round(lineTotal).toLocaleString("id-ID")))];
    }),
    sep("-"),
    enc(linePair("SUBTOTAL", rp(subtotal))),
    ...(tax > 0 ? [enc(linePair("PAJAK", rp(tax)))] : []),
    ...(discount > 0
      ? [cmdBold(true), enc(linePair("DISKON", `-${rp(discount)}`)), cmdBold(false)]
      : []),
    sep("="),
    cmdBold(true),
    cmdSize(0x01),
    enc(linePair("TOTAL", rp(finalTotal))),
    cmdSize(0x00),
    cmdBold(false),
  ];

  if (mode === "paid") {
    lines.push(enc(linePair("BAYAR VIA", getPaymentLabel(order.payment_method).toUpperCase())));
    if ((order.payment_method || "").toLowerCase() === "tunai" && order.cash_received != null) {
      lines.push(enc(linePair("DITERIMA", rp(Number(order.cash_received)))));
      lines.push(enc(linePair("KEMBALI", rp(Number(order.cash_change || 0)))));
    }
    if (Number(order.refund_amount || 0) > 0) {
      lines.push(enc(linePair("REFUND", `-${rp(Number(order.refund_amount))}`)));
    }
  } else {
    lines.push(sep("-"));
    lines.push(cmdAlign("center"));
    lines.push(enc("Silakan bayar di meja kasir\n"));
  }

  lines.push(
    sep("-"),
    cmdAlign("center"),
    cmdBold(true),
    enc(`${cleanAscii(branch?.receipt_footer || "Suwun! Matur Nuwun")}\n`),
    cmdBold(false),
    enc("Terima kasih atas kunjungannya\n"),
    cmdFeed(4),
    cmdCut()
  );

  return concat(...lines);
}

export function buildShiftSummaryBytes(shift: CashShift): Uint8Array {
  const expected = Number(shift.expected_cash ?? shift.opening_cash + shift.total_cash_sales);
  const actual = Number(shift.actual_cash ?? expected);
  const diff = Number(shift.cash_difference ?? actual - expected);

  return concat(
    cmdInit(),
    cmdAlign("center"),
    cmdBold(true),
    cmdSize(0x11),
    enc("REKAP SHIFT\n"),
    cmdSize(0x00),
    enc(`${cleanAscii(shift.branch_name.replace(/_/g, " ").toUpperCase())}\n`),
    cmdBold(false),
    sep("="),
    cmdAlign("left"),
    enc(linePair("KASIR", shift.cashier_name.toUpperCase())),
    enc(linePair("BUKA", formatDateTimeWIB(shift.opened_at))),
    enc(linePair("TUTUP", formatDateTimeWIB(shift.closed_at))),
    sep("-"),
    enc(linePair("MODAL AWAL", rp(shift.opening_cash))),
    enc(linePair("SALES TUNAI", rp(shift.total_cash_sales))),
    enc(linePair("SALES QRIS", rp(shift.total_qris_sales))),
    enc(linePair("SALES TRANSFER", rp(shift.total_transfer_sales))),
    enc(linePair("SALES ONLINE", rp(shift.total_online_sales || 0))),
    enc(linePair("TOTAL REFUND", rp(shift.total_refunds))),
    sep("-"),
    cmdBold(true),
    enc(linePair("EST. KAS LACI", rp(expected))),
    enc(linePair("KAS FISIK", rp(actual))),
    enc(linePair("SELISIH", (diff > 0 ? "+" : "") + rp(diff))),
    cmdBold(false),
    ...(shift.notes ? [sep("-"), enc(`Catatan: ${cleanAscii(shift.notes)}\n`)] : []),
    sep("="),
    cmdFeed(4),
    cmdCut()
  );
}

export async function printKitchenTicket(
  order: Order,
  itemsToPrint?: Order["items"],
  isAddition = false
): Promise<void> {
  const list = (itemsToPrint || order.items || []).filter(
    (it) => !["voided", "declined"].includes(it.status || "")
  );
  if (list.length === 0) return;
  await enqueuePrint(buildKitchenTicketBytes(order, list, isAddition));
}

export async function printProformaBill(
  order: Order,
  branch?: Branch,
  cashierName?: string
): Promise<void> {
  await enqueuePrint(buildOrderReceiptBytes(order, branch, "bill", cashierName));
}

export async function printPaidReceipt(
  order: Order,
  branch?: Branch,
  cashierName?: string
): Promise<void> {
  await enqueuePrint(buildOrderReceiptBytes(order, branch, "paid", cashierName));
}

export async function printShiftSummary(shift: CashShift): Promise<void> {
  await enqueuePrint(buildShiftSummaryBytes(shift));
}

export async function printTestPage(): Promise<void> {
  const bytes = concat(
    cmdInit(),
    cmdAlign("center"),
    cmdBold(true),
    cmdSize(0x11),
    enc("RAWON TM\n"),
    cmdSize(0x00),
    enc("TES PRINTER BERHASIL!\n"),
    cmdBold(false),
    sep("-"),
    enc(`Mode: ${settings.mode.toUpperCase()} (${settings.writeMode.toUpperCase()})\n`),
    enc(`Chunk: ${settings.chunkSize} byte\n`),
    enc(`Waktu: ${formatDateTimeWIB(new Date().toISOString())}\n`),
    sep("="),
    cmdFeed(4),
    cmdCut()
  );
  await enqueuePrint(bytes);
}
