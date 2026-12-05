/**
 * Small view preferences kept on this phone, such as which sections and cards are
 * folded. Storage can be blocked (private mode): then nothing is remembered, and
 * nothing breaks.
 */
export function recall<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

export function remember(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Not remembered; the view still works.
  }
}
