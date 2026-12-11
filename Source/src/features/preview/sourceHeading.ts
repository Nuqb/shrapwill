import type { PreviewSource } from '../../types';
const labels = { filter: 'Filter', effect: 'Effect', transition: 'Transition' };
const libraryLabels = {
  music: 'Music',
  'sound-effects': 'Sound effect',
  elements: 'Element',
  backgrounds: 'Background',
};
export function sourceHeading(source: PreviewSource | null) {
  if (!source) return 'Player';
  if (source.kind === 'title') return 'Title preview';
  if (source.kind === 'template') return 'Template preview';
  if (source.kind === 'preset') return `${labels[source.presetKind]} preview`;
  if (source.kind === 'media' && source.library)
    return `${libraryLabels[source.library.section]} preview`;
  return 'Source';
}
