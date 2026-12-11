// The original desktop host hands shaders scenes and images in B,G,R,A channel order and
// shows their output the same way; shaders written only for it swizzle explicitly
// (`.bgra`) or index colour lookups by `.r`. Shaders that also target GL ES branch on
// `GL_ES` and expect R,G,B,A, which is what the Shrapwill hosts provide. For desktop-only
// shaders the recipe reproduces the desktop order itself: scene and texture samples are
// swizzled on read and the final colour on write. Stage results stay in that order.
const comments = /\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;
const desktopSwizzle = /\.\s*bgra?\b/;
const inputCall = /\bINPUT([1-8]?)\s*\(/g;

/** True for stage bodies that assume the desktop channel order and never branch on GL ES. */
export function desktopChannelOrder(passes) {
  const code = passes.map((pass) => pass.body.replace(comments, ''));
  return (
    code.some((body) => desktopSwizzle.test(body)) && !code.some((body) => /\bGL_ES\b/.test(body))
  );
}

function desktopPass(pass, final) {
  const inputs = Array.from({ length: 8 }, (_, slot) => {
    // Unused slots sample scene 0, like the hosts' stage binding.
    const reference = pass.inputs[slot] ?? 0;
    return `#define SHR_INPUT${slot + 1}(p) (INPUT${slot + 1}(p)${reference >= 0 ? '.bgra' : ''})`;
  });
  const body = pass.body.replace(inputCall, (_, slot) => `SHR_INPUT${slot || 1}(`);
  if (!final) return { ...pass, body: `${inputs.join('\n')}\n${body}` };
  return {
    ...pass,
    body: [
      ...inputs,
      '#undef FUNCNAME',
      '#define FUNCNAME shr_desktop_order',
      body,
      '#undef FUNCNAME',
      '#define FUNCNAME transition',
      'vec4 FUNCNAME(vec2 tc){return shr_desktop_order(tc).bgra;}',
    ].join('\n'),
  };
}

/** Passes that reproduce the desktop channel order when the shaders depend on it. */
export function withDesktopChannelOrder(passes) {
  if (!desktopChannelOrder(passes)) return { passes, adapted: false };
  return {
    passes: passes.map((pass, index) => desktopPass(pass, index === passes.length - 1)),
    adapted: true,
  };
}
