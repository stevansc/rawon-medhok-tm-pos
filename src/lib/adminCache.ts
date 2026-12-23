const memoryCache = new Map<string, { data: unknown; ts: number }>();

export function getAdminCache<T>(key: string, maxAgeMs = 1000 * 60 * 10): T | null {
  const mem = memoryCache.get(key);
  if (mem && Date.now() - mem.ts < maxAgeMs) {
    return mem.data as T;
  }
  try {
    const raw = sessionStorage.getItem(`rtm_cache_${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { data: T; ts: number };
    if (Date.now() - parsed.ts < maxAgeMs) {
      memoryCache.set(key, parsed);
      return parsed.data;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function setAdminCache<T>(key: string, data: T): void {
  const entry = { data, ts: Date.now() };
  memoryCache.set(key, entry);
  try {
    sessionStorage.setItem(`rtm_cache_${key}`, JSON.stringify(entry));
  } catch {
    // ignore quota errors
  }
}

export function invalidateAdminCache(prefix?: string): void {
  if (!prefix) {
    memoryCache.clear();
    try {
      Object.keys(sessionStorage)
        .filter((k) => k.startsWith("rtm_cache_"))
        .forEach((k) => sessionStorage.removeItem(k));
    } catch {
      // ignore
    }
    return;
  }
  for (const k of Array.from(memoryCache.keys())) {
    if (k.startsWith(prefix)) memoryCache.delete(k);
  }
  try {
    Object.keys(sessionStorage)
      .filter((k) => k.startsWith(`rtm_cache_${prefix}`))
      .forEach((k) => sessionStorage.removeItem(k));
  } catch {
    // ignore
  }
}
