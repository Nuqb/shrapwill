import { currentIdentifier } from './importedIdentifiers';

const storageKey = 'shrapwill-asset-favorites-v1';
const listeners = new Set<() => void>();

/** A `scope:id` key with the asset's current identifier. */
function currentKey(key: string) {
  const split = key.indexOf(':') + 1;
  return key.slice(0, split) + currentIdentifier(key.slice(split));
}

function readFavorites(): ReadonlySet<string> {
  try {
    const values: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    const keys = Array.isArray(values) ? values.filter((v) => typeof v === 'string') : [];
    // Favorites saved under an older identifier also match the current one.
    return new Set(keys.flatMap((key) => [key, currentKey(key)]));
  } catch {
    return new Set();
  }
}

let favorites = readFavorites();
export const favoriteSnapshot = () => favorites;
function publish(next: ReadonlySet<string>) {
  favorites = next;
  listeners.forEach((listener) => listener());
}
function synchronize(event: StorageEvent) {
  if (event.key === storageKey || event.key === null) publish(readFavorites());
}
export function subscribeFavorites(listener: () => void) {
  if (!listeners.size) window.addEventListener('storage', synchronize);
  listeners.add(listener);
  if (listeners.size === 1 && !sessionOnly) publish(readFavorites());
  return () => {
    listeners.delete(listener);
    if (!listeners.size) window.removeEventListener('storage', synchronize);
  };
}
let sessionOnly = false;
export function toggleFavorite(key: string) {
  const next = new Set(sessionOnly ? favorites : readFavorites());
  if (next.has(key)) {
    for (const saved of next) if (currentKey(saved) === currentKey(key)) next.delete(saved);
  } else next.add(key);
  try {
    localStorage.setItem(storageKey, JSON.stringify([...next]));
    sessionOnly = false;
  } catch {
    sessionOnly = true;
  }
  publish(next);
}
