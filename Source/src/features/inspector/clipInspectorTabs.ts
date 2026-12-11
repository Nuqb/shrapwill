/** Tabs for the selected clip: titles get text panels instead of media panels. */
export function inspectorTabs(kind: string | undefined, isTitle: boolean): string[] {
  if (kind === 'audio') return ['Audio', 'Speed', 'Keyframes'];
  if (isTitle) return ['Titles', 'Video', 'Animation', 'Keyframes'];
  if (kind === 'image') return ['Video', 'Puppet', 'Speed', 'Animation', 'Color', 'Keyframes'];
  return ['Video', 'Audio', 'Speed', 'Animation', 'Color', 'Keyframes'];
}
