import { useEffect, useRef } from "react";

interface StackEntry {
  id: string;
  onClose: () => void;
}

const modalStack: StackEntry[] = [];
const closedByBackIds = new Set<string>();
let modalCounter = 0;
let ignoreNextPopCount = 0;
let listenerAttached = false;

// Root back-guard state
let guardActive = false;
let guardWarnCb: (() => void) | null = null;
let guardDisarmTimer: ReturnType<typeof setTimeout> | null = null;
let guardArmedWindow = false; // true for 2s after first warning press

function handleGlobalPopState() {
  if (ignoreNextPopCount > 0) {
    ignoreNextPopCount--;
    return;
  }

  // 1. If any modal/overlay is open, close ONLY the topmost one (LIFO)
  if (modalStack.length > 0) {
    const top = modalStack.pop()!;
    closedByBackIds.add(top.id);
    top.onClose();
    return;
  }

  // 2. Otherwise check root exit guard (e.g. Customer App has items in cart)
  if (guardActive && guardWarnCb) {
    if (guardArmedWindow) {
      // User pressed Back twice within 2s -> allow leaving the app
      guardArmedWindow = false;
      guardActive = false;
      if (guardDisarmTimer) clearTimeout(guardDisarmTimer);
      window.history.back();
      return;
    }
    guardArmedWindow = true;
    guardWarnCb();
    // Re-push sentinel so the second Back press can either exit cleanly or stay safe
    window.history.pushState({ rtmGuard: true }, "");
    if (guardDisarmTimer) clearTimeout(guardDisarmTimer);
    guardDisarmTimer = setTimeout(() => {
      guardArmedWindow = false;
    }, 2000);
  }
}

function ensureGlobalListener() {
  if (listenerAttached || typeof window === "undefined") return;
  window.addEventListener("popstate", handleGlobalPopState);
  listenerAttached = true;
}

/**
 * Stack-aware mobile hardware/gesture back-button handler for modals & drawers.
 * Nested overlays (e.g. Cart -> Edit Item) close strictly one layer at a time.
 */
export function useModalBackButton(isOpen: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen || typeof window === "undefined") return;
    ensureGlobalListener();

    const id = `m_${++modalCounter}`;
    const entry: StackEntry = {
      id,
      onClose: () => onCloseRef.current(),
    };
    modalStack.push(entry);
    window.history.pushState({ rtmModalId: id }, "");

    return () => {
      // Remove from stack if still present (UI X-button close)
      const idx = modalStack.findIndex((e) => e.id === id);
      if (idx !== -1) {
        modalStack.splice(idx, 1);
      }

      if (closedByBackIds.has(id)) {
        // Already popped by the phone Back button — do not call history.back() again
        closedByBackIds.delete(id);
      } else if (window.history.state?.rtmModalId === id) {
        // Closed via UI button — pop the synthetic entry cleanly without triggering onClose
        ignoreNextPopCount++;
        window.history.back();
      }
    };
  }, [isOpen]);
}

/**
 * Prevents accidental app exit on the root view when important unsaved state exists
 * (e.g., Customer App cart is non-empty). First Back warns via toast; second Back within 2s exits.
 */
export function useRootBackGuard(enabled: boolean, onWarn: () => void) {
  const onWarnRef = useRef(onWarn);
  useEffect(() => {
    onWarnRef.current = onWarn;
  }, [onWarn]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!enabled) {
      if (guardActive) {
        guardActive = false;
        guardWarnCb = null;
        guardArmedWindow = false;
        if (guardDisarmTimer) clearTimeout(guardDisarmTimer);
        if (modalStack.length === 0 && window.history.state?.rtmGuard) {
          ignoreNextPopCount++;
          window.history.back();
        }
      }
      return;
    }

    ensureGlobalListener();
    guardWarnCb = () => onWarnRef.current();
    if (!guardActive && modalStack.length === 0) {
      guardActive = true;
      guardArmedWindow = false;
      window.history.pushState({ rtmGuard: true }, "");
    }

    return () => {
      if (guardActive && !enabled) {
        guardActive = false;
        guardWarnCb = null;
        guardArmedWindow = false;
        if (guardDisarmTimer) clearTimeout(guardDisarmTimer);
      }
    };
  }, [enabled]);
}
