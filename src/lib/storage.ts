// Device preferences and drafts are optional. A blocked or full store
// shouldn't stop navigation, form submissions or actions on the server.
export function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function store(key: string, value: string | null): boolean {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

// Skip one-time actions if there's no way to remember doing them.
export const firstVisit = (key: string) => !stored(key) && store(key, "1");

export function storedJson<T>(key: string): T | null {
  const raw = stored(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function storeJson(key: string, value: object | null) {
  return store(key, value === null ? null : JSON.stringify(value));
}
