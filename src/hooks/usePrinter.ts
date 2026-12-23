import { useState, useEffect } from "react";
import {
  PrinterState,
  getPrinterState,
  subscribePrinterState,
  trySilentReconnect,
} from "../services/printer";

export function usePrinter() {
  const [state, setState] = useState<PrinterState>(() => getPrinterState());

  useEffect(() => {
    const unsub = subscribePrinterState(setState);
    // Attempt silent reconnect on mount for returning BLE devices
    if (getPrinterState().settings.mode === "ble") {
      trySilentReconnect().catch(() => {});
    }
    return unsub;
  }, []);

  return state;
}
