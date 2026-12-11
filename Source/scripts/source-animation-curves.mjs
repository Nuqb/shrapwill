// Keyframe curve readers shared by the animation catalog and content-pack importers.
// Each key keeps its source time (seconds), value, interpolation flags and Bezier
// derivatives; crates/core/src/model/animation/motion_pack.rs documents their meaning.

/** Parses one serialized `keyFrame.parameter` value into curve keys. */
export function curve(value) {
  return JSON.parse(value).keyframeSets.map((point) => ({
    time: point._time,
    value: point._value,
    leftDerivative: point._leftDerivative,
    rightDerivative: point._rightDerivative,
    leftDerivativeY: point._leftDerivativeY,
    rightDerivativeY: point._rightDerivativeY,
    interpolation: point.Interpolation,
  }));
}

/** Curves of every keyframed parameter in an effect chain, by parameter name. */
export function effectChainCurves(source) {
  const effects = source?.effectChain?.effectList || [];
  return Object.fromEntries(
    effects.flatMap((effect) =>
      (effect.paramMapList || []).map((item) => [item.name, curve(item.keyFrame.parameter)]),
    ),
  );
}
