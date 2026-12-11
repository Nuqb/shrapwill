// Layer blend modes for preview. Formulas match the core `model::blend` and the
// export expressions in `render/blend.rs`: `s` is the layer, `d` what is below it.

/** Blend mode IDs in menu order; the index is the shader's `blendMode`. */
export const blendModes = [
  'normal',
  'darken',
  'multiply',
  'color_burn',
  'linear_burn',
  'lighten',
  'screen',
  'color_dodge',
  'linear_dodge',
  'overlay',
  'soft_light',
  'hard_light',
  'vivid_light',
  'linear_light',
  'pin_light',
  'hard_mix',
  'difference',
  'exclusion',
  'subtract',
  'divide',
] as const;
export type BlendMode = (typeof blendModes)[number];

export const blendModeNames: Record<BlendMode, string> = {
  normal: 'Normal',
  darken: 'Darken',
  multiply: 'Multiply',
  color_burn: 'Color Burn',
  linear_burn: 'Linear Burn',
  lighten: 'Lighten',
  screen: 'Screen',
  color_dodge: 'Color Dodge',
  linear_dodge: 'Linear Dodge',
  overlay: 'Overlay',
  soft_light: 'Soft Light',
  hard_light: 'Hard Light',
  vivid_light: 'Vivid Light',
  linear_light: 'Linear Light',
  pin_light: 'Pin Light',
  hard_mix: 'Hard Mix',
  difference: 'Difference',
  exclusion: 'Exclusion',
  subtract: 'Subtract',
  divide: 'Divide',
};

/** Shader index for a stored mode; empty and unknown values are Normal. */
export function blendIndex(mode: string | undefined) {
  const index = blendModes.indexOf((mode || 'normal') as BlendMode);
  return Math.max(0, index);
}

export const blendShader = `
uniform int blendMode;uniform sampler2D backdrop;uniform vec2 backdropSize;
float burnChannel(float s,float d){return d>=1.?1.:(s<=0.?0.:1.-min(1.,(1.-d)/s));}
float dodgeChannel(float s,float d){return d<=0.?0.:(s>=1.?1.:min(1.,d/(1.-s)));}
float blendChannel(int m,float s,float d){
  if(m==1)return min(s,d);
  if(m==2)return s*d;
  if(m==3)return burnChannel(s,d);
  if(m==4)return max(s+d-1.,0.);
  if(m==5)return max(s,d);
  if(m==6)return s+d-s*d;
  if(m==7)return dodgeChannel(s,d);
  if(m==8)return min(s+d,1.);
  if(m==9)return d<.5?2.*s*d:1.-2.*(1.-s)*(1.-d);
  if(m==10){float D=d<=.25?((16.*d-12.)*d+4.)*d:sqrt(d);return s<=.5?d-(1.-2.*s)*d*(1.-d):d+(2.*s-1.)*(D-d);}
  if(m==11)return s<.5?2.*s*d:1.-2.*(1.-s)*(1.-d);
  if(m==12)return s<.5?burnChannel(2.*s,d):dodgeChannel(2.*(s-.5),d);
  if(m==13)return clamp(d+2.*s-1.,0.,1.);
  if(m==14)return s<.5?min(d,2.*s):max(d,2.*s-1.);
  if(m==15)return s+d>=1.?1.:0.;
  if(m==16)return abs(s-d);
  if(m==17)return s+d-2.*s*d;
  if(m==18)return max(d-s,0.);
  if(m==19)return s<=0.?1.:min(d/s,1.);
  return s;
}
vec3 applyBlend(vec3 s){
  if(blendMode==0)return s;
  vec3 d=texture(backdrop,gl_FragCoord.xy/backdropSize).rgb;
  return clamp(vec3(blendChannel(blendMode,s.r,d.r),blendChannel(blendMode,s.g,d.g),blendChannel(blendMode,s.b,d.b)),0.,1.);
}`;

/** Texture unit holding the copied backdrop while a blended layer draws. */
export const BACKDROP_UNIT = 14;

/** Copies what has been drawn so far, then sets the layer's blend mode uniforms. */
export function bindBlend(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  backdrop: WebGLTexture,
  mode: string | undefined,
) {
  const index = blendIndex(mode);
  gl.uniform1i(gl.getUniformLocation(program, 'blendMode'), index);
  if (!index) return;
  const { width, height } = gl.canvas;
  gl.activeTexture(gl.TEXTURE0 + BACKDROP_UNIT);
  gl.bindTexture(gl.TEXTURE_2D, backdrop);
  gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 0, 0, width, height, 0);
  gl.uniform2f(gl.getUniformLocation(program, 'backdropSize'), width, height);
  gl.activeTexture(gl.TEXTURE0);
}
