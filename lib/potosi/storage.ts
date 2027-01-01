/** Where a tab keeps what it must still know after a reload. */
export type KeyValueStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Used where the browser refuses sessionStorage: the visit then ends with a reload. */
export function memoryStore(): KeyValueStore {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
  };
}

export function tabStore(): KeyValueStore {
  try {
    window.sessionStorage.getItem("potosi");
    return window.sessionStorage;
  } catch {
    return memoryStore();
  }
}

/** localStorage: still there in another tab and after this one is closed. */
export function browserStore(fallback: () => KeyValueStore): KeyValueStore {
  try {
    window.localStorage.getItem("potosi");
    return window.localStorage;
  } catch {
    return fallback();
  }
}

/** The same store under names of its own, so that two networks never read each other's. */
export const prefixed = (prefix: string, store: KeyValueStore): KeyValueStore => ({
  getItem: (key) => store.getItem(prefix + key),
  setItem: (key, value) => store.setItem(prefix + key, value),
  removeItem: (key) => store.removeItem(prefix + key),
});
