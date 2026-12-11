import type { PresetCategoryGroup } from '../library/presetOrdering';

const motionCategoryOrder = [
  'Fade',
  'Zoom',
  'Slide',
  'Bounce',
  'Rotate',
  'Flip',
  'Move',
  'Stretch',
  'Flash',
  'Glitch',
  'Shapes & Wipes',
  'Other',
];
const keyframeCategoryOrder = ['Fade', 'Slide', 'Zoom', 'Vortex', 'Other'];

function motionGroup(name: string) {
  const n = name.toLowerCase();
  if (n.includes('fade')) return 'Fade';
  if (n.includes('bounce')) return 'Bounce';
  if (n.startsWith('stretch')) return 'Stretch';
  if (n.includes('move to') || n === 'drop') return 'Move';
  if (/rotate/.test(n) && !/zoom/.test(n)) return 'Rotate';
  if (/zoom|fly to/.test(n)) return 'Zoom';
  // Shelves for the larger downloaded collection; bundled names never reach these.
  if (/glitch|rgb|tv|signal|pixel|digital|data|matrix|scan/.test(n)) return 'Glitch';
  if (/flash|flicker|light|glow|shine|spark|bloom|neon|exposure|overexpos/.test(n)) return 'Flash';
  if (/flip|fold|page|card|cube|turn/.test(n)) return 'Flip';
  if (/spin|swirl|vortex|roll|orbit|ring/.test(n)) return 'Rotate';
  if (/slide|swipe|push|drop|scroll|shift|drift|swing|sway|fall/.test(n)) return 'Slide';
  if (/stretch|strech|distort|warp|wobble|wave|ripple|shake|quake/.test(n)) return 'Stretch';
  if (/wipe|blind|split|slice|grid|tile|panel|circle|iris|open|close|reveal|shatter|bisect/.test(n))
    return 'Shapes & Wipes';
  return 'Other';
}

function keyframeGroup(name: string) {
  const n = name.toLowerCase();
  if (n.includes('fade')) return 'Fade';
  if (n.includes('slide')) return 'Slide';
  if (n.includes('zoom')) return 'Zoom';
  if (n.includes('vortex')) return 'Vortex';
  return 'Other';
}

function buildGroups(names: string[], order: string[], group: (name: string) => string) {
  const buckets = new Map(order.map((name) => [name, [] as string[]]));
  for (const name of names) buckets.get(group(name))!.push(name);
  return order
    .filter((name) => buckets.get(name)!.length > 0)
    .map((name): PresetCategoryGroup => ({ name, names: buckets.get(name)! }));
}

export function motionAnimationCategories(names: string[]) {
  return buildGroups(names, motionCategoryOrder, motionGroup);
}

export function keyframeAnimationCategories(names: string[]) {
  return buildGroups(names, keyframeCategoryOrder, keyframeGroup);
}
