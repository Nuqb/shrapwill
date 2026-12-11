import {
  createContext,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { Heart } from 'lucide-react';
import {
  favoriteSnapshot,
  subscribeFavorites,
  toggleFavorite,
} from '../../services/assetFavorites';
import './favorites.css';

export const FavoritesOnly = createContext(false);
export function useFavoriteFilter(scope: string) {
  const only = useContext(FavoritesOnly);
  const saved = useSyncExternalStore(subscribeFavorites, favoriteSnapshot, favoriteSnapshot);
  return useMemo(() => (id: string) => !only || saved.has(scope + ':' + id), [only, saved, scope]);
}

export function FavoriteToggle({ active, toggle }: { active: boolean; toggle: () => void }) {
  return (
    <button type="button" className="favorite-toggle" aria-pressed={active} onClick={toggle}>
      <Heart size={13} /> Favorites
    </button>
  );
}

export function useSavedFavorites() {
  return useSyncExternalStore(subscribeFavorites, favoriteSnapshot, favoriteSnapshot);
}
export function useInspectorFavorites() {
  const [active, setActive] = useState(false);
  return { active, toggle: () => setActive(!active), favorites: useSavedFavorites() };
}

export function FavoriteCard({
  scope,
  id,
  name,
  children,
}: {
  scope: string;
  id: string;
  name: string;
  children: ReactNode;
}) {
  const key = scope + ':' + id;
  const saved = useSyncExternalStore(
    subscribeFavorites,
    () => favoriteSnapshot().has(key),
    () => false,
  );
  const label = saved ? 'Remove ' + name + ' from favorites' : 'Add ' + name + ' to favorites';
  if (!id) return <>{children}</>;
  return (
    <div className="favorite-card">
      {children}
      <button
        type="button"
        className="favorite-heart"
        aria-label={label}
        aria-pressed={saved}
        title={label}
        onClick={() => toggleFavorite(key)}
      >
        <Heart size={14} fill={saved ? 'currentColor' : 'none'} />
      </button>
    </div>
  );
}
