import motions from '../../library/catalog/motion-transitions.json' with { type: 'json' };
import manifest from './manifest.json' with { type: 'json' };
import { knownProgramKind, packProgramKind, unsupportedPackKind } from './registry';
import { revealKinds } from '../transitions';

const imported = new Set([
  ...motions.map((entry) => entry.kind),
  ...manifest.map((entry) => entry.kind),
]);
const supported = new Set(
  manifest
    .filter((entry) => entry.status === 'shader' && !entry.utility)
    .map((entry) => entry.kind),
);
const builtInTransitions = new Set(['fade', 'dissolve', ...revealKinds]);

export const missingContentNotice =
  'Unavailable: this preset needs the content pack, which is not installed.';
export const unsupportedFeatureNotice =
  'Unavailable: this preset needs a rendering feature that this version of Shrapwill does not support.';

/** A content-pack recipe named by a project or list while its pack is not installed. */
export function missingPackRecipe(kind: string) {
  return packProgramKind(kind) && !knownProgramKind(kind) && !builtInTransitions.has(kind);
}
/** An effect or filter recipe that cannot be drawn because its pack is missing. */
export function missingEffectRecipe(kind: string) {
  return !!kind && !knownProgramKind(kind);
}
export function unavailableOriginal(kind: string) {
  return (imported.has(kind) && !supported.has(kind)) || missingPackRecipe(kind);
}
export function originalPortNotice(kind: string) {
  if (unsupportedPackKind(kind)) return unsupportedFeatureNotice;
  if (missingPackRecipe(kind)) return missingContentNotice;
  if (kind === 'local_flip_up')
    return 'This transition is unavailable because its required rendering implementation is missing.';
  const entry = manifest.find((entry) => entry.kind === kind);
  if (entry?.status === 'requires-script')
    return 'Port not finished: Shrapwill does not yet implement all rendering steps for this preset.';
  if (entry?.status === 'requires-textures')
    return 'Not yet ported: requires additional original textures and rendering steps.';
  return 'Not yet ported: no self-contained original shader was found. The earlier approximation is disabled.';
}
