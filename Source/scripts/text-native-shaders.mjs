import { boundsPasses } from './text-material-shaders.mjs';

// These legacy presets store a native identifier and character-property XML.
// The backdrop, outline and trailing highlights are reconstructed from their swatches.
const backdrop = `
  float slide=smoothstep(0.,.7,p);
  float wipe=mix(box.x,box.z,slide);
  float shrink=smoothstep(.65,1.,p);
  vec2 pad=vec2(.14*height,.2*height)*vec2(iResolution.y/iResolution.x,1.);
  vec2 lo=box.xy-pad, hi=box.zw+pad;
  float bar=step(lo.x,tc.x)*step(tc.x,mix(lo.x,hi.x,slide))*step(lo.y,tc.y)*step(tc.y,hi.y);
  vec4 paper=vec4(vec3(bar*(1.-shrink)),bar*(1.-shrink));
  vec4 ink=INPUT1(tc)*step(tc.x,wipe);
  ink.rgb=mix(vec3(0.),ink.rgb,shrink);
  return ink+paper*(1.-ink.a);`;
const flicker = `
  vec2 offset=vec2(1.)/iResolution;
  vec4 src=INPUT1(tc);
  float inner=min(min(INPUT1(tc+vec2(offset.x,0.)).a,INPUT1(tc-vec2(offset.x,0.)).a),min(INPUT1(tc+vec2(0.,offset.y)).a,INPUT1(tc-vec2(0.,offset.y)).a));
  float fill=smoothstep(.32,.72,p);
  float pulse=.45+.55*abs(cos(p*28.));
  float edge=smoothstep(0.,.35,p)*pulse;
  return src*max(fill,edge*(src.a-inner));`;
const glow = `
  float t=smoothstep(0.,1.,p), m=1.-t;
  vec2 uv=tc;
  uv.y-=height*m*.55;
  uv.x=center.x+(uv.x-center.x)/mix(.95,1.,t);
  vec4 src=INPUT1(uv), trail=vec4(0.);
  for(int k=1;k<=20;k++){
    float u=float(k)/20.;
    trail+=INPUT1(uv+vec2(0.,height*u*m*.8))*(1.-u);
  }
  trail*=.1;
  return (src*t+trail*(1.-src.a*t)*m)*smoothstep(0.,.36,p);`;
export function nativeTitleShader(anim, direction) {
  const code =
    anim?.stringParam === 'CharID_01'
      ? backdrop
      : anim?.type === 3
        ? { 'Blur Glow': glow, Flicker: flicker }[anim.name]
        : undefined;
  if (!code) return;
  const id = anim.name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  const body = `vec4 FUNCNAME(vec2 tc){
    vec4 box=INPUT2(vec2(.5));float height=box.w-box.y;
    if(height<=0.)return vec4(0.);
    vec2 center=(box.xy+box.zw)*.5;
    float p=clamp(u_global_time/max(u_total_time-1./u_frame_rate,1./u_frame_rate),0.,1.);
    ${direction === 'out' ? 'p=1.-p;' : ''}
    ${code}
  }`;
  return {
    kind: 'text_native_' + id + '_' + direction,
    family: 'title-animation',
    utility: true,
    name: anim.name,
    status: 'shader',
    sceneInputs: 1,
    preamble: '',
    body,
    textures: [],
    passes: [...boundsPasses, { body, inputs: [0, -2] }],
  };
}
