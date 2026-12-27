import { CartEntry, MenuItem } from "../types/pos";

/**
 * Extracts a human-readable error message from standard Errors OR plain
 * Supabase PostgREST RPC error objects ({ message, details, hint }).
 */
export function extractErrorMessage(err: unknown, fallback = "Terjadi kesalahan"): string {
  if (!err) return fallback;
  if (typeof err === "string") return err.trim() || fallback;
  if (err instanceof Error) return err.message || fallback;
  if (typeof err === "object") {
    const obj = err as { message?: unknown; details?: unknown; hint?: unknown; error_description?: unknown };
    if (typeof obj.message === "string" && obj.message.trim()) return obj.message.trim();
    if (typeof obj.error_description === "string" && obj.error_description.trim()) {
      return obj.error_description.trim();
    }
    if (typeof obj.details === "string" && obj.details.trim()) return obj.details.trim();
  }
  return fallback;
}

/**
 * Separates base menu items from linked variants (e.g. Jumbo).
 * If a variant's parent is missing/deleted, the variant stays visible as primary.
 */
export function groupMenuWithVariants(items: MenuItem[]): {
  primaryItems: MenuItem[];
  variantsByParent: Map<number, MenuItem[]>;
  parentByVariantId: Map<number, MenuItem>;
} {
  const byId = new Map<number, MenuItem>();
  items.forEach((m) => byId.set(m.id, m));

  const variantsByParent = new Map<number, MenuItem[]>();
  const parentByVariantId = new Map<number, MenuItem>();
  const primaryItems: MenuItem[] = [];

  for (const item of items) {
    const pid = item.parent_menu_id ?? null;
    if (pid !== null && pid !== item.id && byId.has(pid)) {
      const parent = byId.get(pid)!;
      parentByVariantId.set(item.id, parent);
      const list = variantsByParent.get(pid) || [];
      list.push(item);
      variantsByParent.set(pid, list);
    } else {
      primaryItems.push(item);
    }
  }

  return { primaryItems, variantsByParent, parentByVariantId };
}

/**
 * Builds remaining stock per ingredient_id after subtracting all cart items
 * (excluding excludeCartEntryId when editing an existing cart entry).
 */
export function getRemainingIngredients(
  menuItems: MenuItem[],
  cart: CartEntry[],
  excludeCartEntryId?: string
): Map<number, number> {
  const remaining = new Map<number, number>();

  for (const m of menuItems) {
    if (!Array.isArray(m.ingredients)) continue;
    for (const req of m.ingredients) {
      if (!req.ingredient_id || req.stock_qty === undefined || req.stock_qty === null) continue;
      if (!remaining.has(req.ingredient_id)) {
        remaining.set(req.ingredient_id, Number(req.stock_qty));
      }
    }
  }

  for (const entry of cart) {
    if (excludeCartEntryId && entry.id === excludeCartEntryId) continue;
    const reqs = Array.isArray(entry.item.ingredients) ? entry.item.ingredients : [];
    for (const req of reqs) {
      const qtyReq = Number(req.required_qty || 0);
      if (!req.ingredient_id || qtyReq <= 0) continue;
      const cur = remaining.get(req.ingredient_id);
      if (cur !== undefined) {
        remaining.set(req.ingredient_id, cur - entry.quantity * qtyReq);
      }
    }
  }

  return remaining;
}

/**
 * Maximum ADDITIONAL portions of `item` that can still be added to `cart`,
 * accounting for shared ingredients already consumed by other items in the cart.
 */
export function getMaxAdditionalQty(
  item: MenuItem,
  menuItems: MenuItem[],
  cart: CartEntry[],
  excludeCartEntryId?: string
): number {
  if (!item.is_available) return 0;

  const reqs = (Array.isArray(item.ingredients) ? item.ingredients : []).filter(
    (r) => r.ingredient_id > 0 && Number(r.required_qty || 0) > 0
  );

  if (reqs.length > 0) {
    const remaining = getRemainingIngredients(menuItems, cart, excludeCartEntryId);
    let minPortions = Infinity;
    for (const req of reqs) {
      const avail = remaining.get(req.ingredient_id);
      if (avail === undefined) continue;
      const portions = Math.floor(avail / Number(req.required_qty));
      if (portions < minPortions) minPortions = portions;
    }
    if (minPortions !== Infinity) {
      return Math.max(0, minPortions);
    }
  }

  if (item.stock_count !== null && item.stock_count !== undefined) {
    const inCartSameItem = cart
      .filter((c) => c.id !== excludeCartEntryId && c.item.id === item.id)
      .reduce((s, c) => s + c.quantity, 0);
    return Math.max(0, item.stock_count - inCartSameItem);
  }

  return 999;
}

/**
 * Maximum TOTAL portions of `item` allowed in the cart given what OTHER cart
 * items already consume (used for exact "Maksimal X porsi dapat dipesan" text).
 */
export function getMaxTotalQtyForItem(
  item: MenuItem,
  menuItems: MenuItem[],
  cart: CartEntry[],
  excludeCartEntryId?: string
): number {
  const existingQty = cart
    .filter((c) => c.id !== excludeCartEntryId && c.item.id === item.id)
    .reduce((s, c) => s + c.quantity, 0);
  const addable = getMaxAdditionalQty(item, menuItems, cart, excludeCartEntryId);
  if (addable >= 999) return 999;
  return Math.max(0, existingQty + addable);
}

/**
 * Checks the entire cart sequentially against live ingredient stock so oversold
 * items (including shared ingredients across two different dishes) are flagged
 * with exact Indonesian guidance instead of wiping the cart.
 */
export function getCartStockIssues(
  menuItems: MenuItem[],
  cart: CartEntry[]
): Map<string, string> {
  const issues = new Map<string, string>();
  if (cart.length === 0) return issues;

  // Build live ingredient stock map from latest menuItems (by id)
  const freshById = new Map<number, MenuItem>();
  menuItems.forEach((m) => freshById.set(m.id, m));

  const remaining = new Map<number, number>();
  for (const m of menuItems) {
    if (!Array.isArray(m.ingredients)) continue;
    for (const req of m.ingredients) {
      if (!req.ingredient_id || req.stock_qty === undefined || req.stock_qty === null) continue;
      if (!remaining.has(req.ingredient_id)) {
        remaining.set(req.ingredient_id, Number(req.stock_qty));
      }
    }
  }

  for (const entry of cart) {
    const fresh = freshById.get(entry.item.id) || entry.item;
    if (!fresh.is_available) {
      issues.set(entry.id, "Menu sedang habis");
      continue;
    }
    const reqs = (Array.isArray(fresh.ingredients) ? fresh.ingredients : []).filter(
      (r) => r.ingredient_id > 0 && Number(r.required_qty || 0) > 0
    );

    if (reqs.length > 0) {
      let maxForThisLine = Infinity;
      for (const req of reqs) {
        const avail = remaining.get(req.ingredient_id);
        if (avail === undefined) continue;
        const portions = Math.max(0, Math.floor(avail / Number(req.required_qty)));
        if (portions < maxForThisLine) maxForThisLine = portions;
      }
      if (maxForThisLine !== Infinity && entry.quantity > maxForThisLine) {
        issues.set(
          entry.id,
          maxForThisLine <= 0
            ? "Stok habis / terpakai menu lain di keranjang"
            : `Maksimal ${maxForThisLine} porsi dapat dipesan`
        );
      }
      // Subtract demand so subsequent items sharing ingredients reflect true remainder
      for (const req of reqs) {
        const cur = remaining.get(req.ingredient_id);
        if (cur !== undefined) {
          remaining.set(req.ingredient_id, cur - entry.quantity * Number(req.required_qty));
        }
      }
    } else if (fresh.stock_count !== null && fresh.stock_count !== undefined) {
      if (entry.quantity > fresh.stock_count) {
        issues.set(
          entry.id,
          fresh.stock_count <= 0
            ? "Stok habis"
            : `Maksimal ${fresh.stock_count} porsi dapat dipesan`
        );
      }
    }
  }

  return issues;
}
