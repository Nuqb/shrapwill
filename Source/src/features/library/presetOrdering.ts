import { compareNames } from '../../displayOrder.ts';
export type PresetCategoryGroup = { name: string; names: string[] };

export function orderedCategoryItems<T extends { name: string }>(
  items: T[],
  groups: PresetCategoryGroup[],
  category = 'All',
) {
  const names =
    category === 'All'
      ? groups.flatMap((group) => group.names)
      : groups.filter((group) => group.name === category).flatMap((group) => group.names);
  // Several items may share a name (a bundled preset and a downloaded one); keep them all.
  const byName = new Map<string, T[]>();
  for (const item of items) byName.set(item.name, [...(byName.get(item.name) ?? []), item]);
  return [...new Set(names)].flatMap((name) => byName.get(name) ?? []).sort(compareNames);
}
