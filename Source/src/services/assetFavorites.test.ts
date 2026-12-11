import { afterEach, expect, it, vi } from 'vitest';
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});
it('remembers favorites across restarts and distinguishes matching IDs in different catalogs', async () => {
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  const store = await import('./assetFavorites');
  store.toggleFavorite('motion:fade');
  store.toggleFavorite('Transitions:fade');
  store.toggleFavorite('motion:fade');
  vi.resetModules();
  const reopened = await import('./assetFavorites');
  expect([...reopened.favoriteSnapshot()]).toEqual(['Transitions:fade']);
});
it('keeps favorites usable for the session when storage is unavailable', async () => {
  vi.stubGlobal('localStorage', undefined);
  const store = await import('./assetFavorites');
  store.toggleFavorite('motion:fade');
  store.toggleFavorite('motion:slide');
  expect(store.favoriteSnapshot().size).toBe(2);
  store.toggleFavorite('motion:fade');
  expect([...store.favoriteSnapshot()]).toEqual(['motion:slide']);
});
it('matches and removes favorites saved under an older identifier', async () => {
  const storage = new Map([
    ['shrapwill-asset-favorites-v1', JSON.stringify(['Effects:older_color_glitch_3be6fbfd'])],
  ]);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  const store = await import('./assetFavorites');
  const key = 'Effects:fx_color_glitch_3be6fbfd';
  expect(store.favoriteSnapshot().has(key)).toBe(true);
  store.toggleFavorite(key);
  vi.resetModules();
  expect((await import('./assetFavorites')).favoriteSnapshot().size).toBe(0);
});
