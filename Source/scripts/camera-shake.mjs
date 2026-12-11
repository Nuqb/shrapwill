// Keep each camera preset's own trajectory. A partial strength samples one
// intermediate position, so both opaque and transparent images keep one outline.
const scaledShake = new Set([
  'Extreme',
  'Mild',
  'Sideways 1',
  'Sideways 2',
  'Up-Down 1',
  'Up-Down 2',
  'Chaos 01',
  'Chaos 02',
  'Chaos 1',
  'Chaos 2',
  'Chaos Shake',
  'Earthquake Shake',
  'Horizontal Shake',
  'Vertical Shake',
  'Mild Shake',
  'Heartbeat Shake',
  'Random Shake',
]);
const simpleShake = new Set([
  'Camera Shake',
  'Gunshot Shake',
  'Filming Shake',
  'Mini Shake',
  'Shake Left and Right',
  'Shake Up and Down',
]);

export function adaptCameraShake(entry) {
  if (entry.family !== 'effect' || (!scaledShake.has(entry.name) && !simpleShake.has(entry.name)))
    return entry;
  const marker = '#define SHRAPWILL_MOTION_STRENGTH';
  const sample = `vec2 sampleUV = mix(tc, uv, host_strength);
    if (hostTransparentEdges && (any(lessThan(sampleUV, vec2(0.0))) || any(greaterThan(sampleUV, vec2(1.0))))) return vec4(0.0);
    return INPUT(sampleUV);`;
  const adapt = (body) => {
    if (body.includes(marker)) return body;
    const end = scaledShake.has(entry.name)
      ? /uv\s*=\s*scaleFunc\([^;]+;/
      : /(?:vec4\s+retCol|resColor)\s*=\s*INPUT\(uv\);/;
    const match = end.exec(body);
    if (!match) throw Error('Unrecognized camera transform in ' + entry.name);
    const cut = match.index + (scaledShake.has(entry.name) ? match[0].length : 0);
    return marker + '\n' + body.slice(0, cut) + '\n    ' + sample + '\n}\n';
  };
  if (entry.passes?.length > 1) throw Error('Unexpected camera pass count in ' + entry.name);
  return {
    ...entry,
    body: adapt(entry.body),
    ...(entry.passes ? { passes: entry.passes.map((p) => ({ ...p, body: adapt(p.body) })) } : {}),
    adaptations: [
      ...new Set([
        ...entry.adaptations,
        'scale the camera displacement and sample the source once',
      ]),
    ],
  };
}
