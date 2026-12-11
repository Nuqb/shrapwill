import path from 'node:path';
import { read } from './source-resources.mjs';
import { boundsPasses } from './text-material-shaders.mjs';
import { glyphMotions, glyphPasses } from './text-glyph-shaders.mjs';
import { blockMotions } from './text-block-programs.mjs';
import { materialMotions, motionTextures, sampler } from './text-reference-materials.mjs';

const helpers = `
vec4 extent(){return INPUT2(vec2(.5));}
vec4 sampleLine(vec2 uv){
  if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))return vec4(0.);
  vec4 b=extent();return INPUT1(mix(b.xy,b.zw,uv));
}
vec4 over(vec4 a,vec4 b){return a+b*(1.-a.a);}
vec2 rot(vec2 v,float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c)*v;}
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float rect(vec2 p,vec2 lo,vec2 hi){return float(all(greaterThanEqual(p,lo))&&all(lessThanEqual(p,hi)));}
float bloomAt(vec2 uv,float radius){
  vec4 b=extent();vec2 dims=max((b.zw-b.xy)*iResolution,vec2(1.));
  float total=0.;for(int ring=1;ring<=2;ring++)for(int j=0;j<8;j++){
    float a=float(j)*.7853982+.23*float(ring);
    total+=sampleLine(uv+vec2(cos(a)*dims.y/dims.x,sin(a))*radius*float(ring)).a;
  }
  return total/16.;
}
vec4 reflected(vec2 uv){
  vec4 src=sampleLine(uv);float dist=uv.y-1.08;
  vec4 copy=sampleLine(vec2(uv.x,1.-dist));
  return over(src,copy*.65*(1.-smoothstep(0.,1.,dist))*step(0.,dist));
}
`;
function ringCode(repeats, vortex) {
  return `vec2 d=(uv-.5)*vec2(aspect,1.);
  float radius=max(1.,aspect*.62);${vortex ? 'radius*=.45+.55*abs(sin(3.14159*p));' : ''}
  float theta=atan(d.y,d.x)/6.2831853+p;
  float u=fract(theta*${repeats}.),v=(length(d)-radius)/${vortex ? '.58' : '1.'}+.5;
  color=sampleLine(vec2(u,v));`;
}
function beam(color, noise, mirror) {
  return `vec2 pos=uv;float reflection=1.;
    ${mirror ? 'if(pos.y>1.05){reflection=.6*(1.-smoothstep(1.05,2.05,pos.y));pos.y=2.05-pos.y;}' : ''}
    vec4 src=sampleLine(pos);float halo=bloomAt(pos,.10);
    float variation=${noise ? '(.55+.45*hash(floor(pos*vec2(60.,24.))+floor(p*19.)))' : '(.8+.2*cos(p*6.28318))'};
    vec3 tint=${color};float a=clamp(src.a*.75+halo*.9,0.,1.)*variation;
    color=vec4(mix(tint,tint*.68+vec3(.32),src.a)*a,a)*reflection;`;
}
const additional = {
  text_loop_Orbit_II_1: ringCode(2, false),
  text_loop_Vortex_Text: ringCode(4, true),
  text_loop_FireNoise_Beam: beam('vec3(1.,.29,.08)', true, false),
  text_loop_Neon_Twinkle: beam('vec3(1.,.13,.56)', false, false),
  text_loop_Orange_Beam: beam('vec3(1.,.39,.09)', false, false),
  text_loop_Saber_Fire: beam('(.55+.45*cos(vec3(0.,2.,4.)+p*6.28318))', true, false),
  text_loop_Saber_Fire_Reflection: beam('vec3(.89,.25,.08)', true, true),
  text_in_Snow_Glow_Blur: `float r=1.-p;float glow=bloomAt(uv,.16*r);float n=hash(floor(uv*vec2(82.,33.))+floor(p*12.));vec4 src=sampleLine(uv)*smoothstep(0.,.7,p);float speck=glow*step(.84,n)*r; color=over(src,vec4(vec3(.83,.93,1.)*(glow*r+speck),clamp(glow*r+speck,0.,1.)));`,
  text_in_Sweet_Sparkle: `vec4 src=sampleLine(uv)*smoothstep(0.,.65,p);float a=0.;vec3 tint=vec3(0.);
    for(int k=0;k<34;k++){vec2 s=vec2(float(k),3.);vec2 center=vec2(hash(s)*1.18-.09,hash(s+7.)*2.-.5);float phase=fract(p*1.7+hash(s+4.));center.y-=phase*.27;
    vec2 d=abs((uv-center)*vec2(aspect,1.));float flare=exp(-53.*min(d.x,d.y)-13.*max(d.x,d.y))*pow(sin(3.14159*phase),3.)*sin(3.14159*p);
    a+=flare;tint+=flare*(.7+.3*cos(vec3(0.,2.,4.)+float(k)));}color=over(vec4(min(tint,vec3(1.)),min(a,1.)),src);`,
};
export function referenceProgram({ folder, direction, effects, design, index, root }) {
  const key = folder.replace(/^(27_)+/, '');
  const glyph = glyphMotions[key],
    material = materialMotions[key];
  const motion = material ?? blockMotions[key] ?? additional[key];
  if (!glyph && !motion) return;
  let textures = [],
    passes;
  if (glyph) passes = glyphPasses(glyph, direction);
  else {
    if (material) {
      const definition = index.get(effects[0].id.toUpperCase());
      const config = JSON.parse(read(path.join(definition.dir, definition.conf)));
      textures = motionTextures(definition, config, root);
    }
    const body =
      helpers +
      textures.map(sampler).join('\n') +
      `
      vec4 FUNCNAME(vec2 tc){
        vec4 bounds=extent();vec2 size=bounds.zw-bounds.xy;
        if(any(lessThanEqual(size,vec2(0.))))return vec4(0.);
        float p=clamp(u_global_time/max(u_total_time-1./u_frame_rate,1./u_frame_rate),0.,1.);
        vec2 uv=(tc-bounds.xy)/size;float aspect=max(.01,(size.x*iResolution.x)/(size.y*iResolution.y));
        vec4 color=vec4(0.);
        ${direction === 'in' ? 'if(p>=.99999)return INPUT1(tc);if(p<=.00001)return vec4(0.);' : direction === 'out' ? 'if(p<=.00001)return INPUT1(tc);if(p>=.99999)return vec4(0.);' : ''}
        ${motion}
        return color;
      }`;
    passes = [...boundsPasses, { body, inputs: [0, -2, ...textures.map((_, i) => i + 2)] }];
  }
  return {
    kind: 'text_recreated_' + key.toLowerCase(),
    name: effects?.[0]?.display ?? design.animation.name,
    family: 'title-animation',
    utility: true,
    status: 'shader',
    sceneInputs: 1,
    implementation: 'reference-reconstruction',
    preamble: '',
    body: passes.at(-1).body,
    textures,
    passes,
  };
}
