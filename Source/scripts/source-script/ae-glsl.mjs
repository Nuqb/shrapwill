// GLSL for one After Effects composition drawn as a single stage. Layers are drawn bottom
// to top into premultiplied colour: each output point is mapped back into layer pixels
// through the layer's 2D or perspective (default 50 mm camera) transform, tested against
// the layer bounds and masks, sampled, scaled by opacity and blended.
import { floatLiteral } from './glsl.mjs';
import { unsupported } from './values.mjs';

const helpers = `mat3 shr_rx(float t){float c=cos(t),s=sin(t);return mat3(1.0,0.0,0.0,0.0,c,s,0.0,-s,c);}
mat3 shr_ry(float t){float c=cos(t),s=sin(t);return mat3(c,0.0,-s,0.0,1.0,0.0,s,0.0,c);}
mat3 shr_rz(float t){float c=cos(t),s=sin(t);return mat3(c,s,0.0,-s,c,0.0,0.0,0.0,1.0);}
vec3 shr_toLayer(vec2 q,vec3 a,vec3 p,vec3 s,vec3 r,vec3 o,vec3 comp){
vec3 ro=radians(o),rr=radians(r);
mat3 R=shr_rx(ro.x)*shr_ry(ro.y)*shr_rz(ro.z)*shr_rx(rr.x)*shr_ry(rr.y)*shr_rz(rr.z);
vec3 k=s*0.01;
vec3 cu=R*vec3(k.x,0.0,0.0);
vec3 cv=R*vec3(0.0,k.y,0.0);
vec3 c0=p-R*(k*a);
mat3 H;
if(comp.z<=0.0){H=mat3(vec3(cu.xy,0.0),vec3(cv.xy,0.0),vec3(c0.xy,1.0));}
else{vec2 c=comp.xy*0.5;float z=comp.z;
H=mat3(vec3(cu.xy+c*cu.z/z,cu.z/z),vec3(cv.xy+c*cv.z/z,cv.z/z),vec3(c0.xy-c+c*(c0.z+z)/z,(c0.z+z)/z));}
vec3 r0=cross(H[1],H[2]),r1=cross(H[2],H[0]),r2=cross(H[0],H[1]);
float det=dot(H[0],r0);
if(abs(det)<1e-9)return vec3(0.0,0.0,-1.0);
vec3 l=transpose(mat3(r0,r1,r2))*vec3(q,1.0);
if(abs(l.z)<1e-9)return vec3(0.0,0.0,-1.0);
vec2 uv=l.xy/l.z;
return vec3(uv,H[0].z*uv.x+H[1].z*uv.y+H[2].z);}
bool shr_inside(vec2 p,vec2 size){return p.x>=0.0&&p.y>=0.0&&p.x<size.x&&p.y<size.y;}
vec4 shr_straight(vec4 c){return vec4(c.rgb*c.a,c.a);}
vec3 shr_un(vec4 c){return c.a>0.0?c.rgb/c.a:vec3(0.0);}
vec4 shr_mix(vec4 d,vec4 s,vec3 b){return vec4((1.0-d.a)*s.rgb+(1.0-s.a)*d.rgb+s.a*d.a*b,s.a+d.a-s.a*d.a);}
float shr_lum(vec3 c){return dot(c,vec3(0.3,0.59,0.11));}
vec3 shr_setLum(vec3 c,float l){c+=l-shr_lum(c);float L=shr_lum(c);float n=min(min(c.r,c.g),c.b);float x=max(max(c.r,c.g),c.b);
if(n<0.0)c=L+(c-L)*L/max(L-n,1e-6);if(x>1.0)c=L+(c-L)*(1.0-L)/max(x-L,1e-6);return c;}
vec3 shr_hard(vec3 b,vec3 s){return mix(2.0*b*s,1.0-2.0*(1.0-b)*(1.0-s),step(0.5,s));}
`;

// Lottie blend mode numbers -> blend of premultiplied d (below) and s (layer).
const blends = {
  0: 's+d*(1.0-s.a)',
  1: 'shr_mix(d,s,shr_un(d)*shr_un(s))',
  2: 's+d-s*d',
  3: 'shr_mix(d,s,shr_hard(shr_un(s),shr_un(d)))',
  4: 'shr_mix(d,s,min(shr_un(d),shr_un(s)))',
  5: 'shr_mix(d,s,max(shr_un(d),shr_un(s)))',
  8: 'shr_mix(d,s,shr_hard(shr_un(d),shr_un(s)))',
  10: 'shr_mix(d,s,abs(shr_un(d)-shr_un(s)))',
  14: 'shr_mix(d,s,shr_setLum(shr_un(s),shr_lum(shr_un(d))))',
  16: 'min(d+s,vec4(1.0))',
};

const number = (value) => floatLiteral(Number(value));
const vec2Text = ([x, y]) => `vec2(${number(x)},${number(y)})`;

/** Point-in-polygon test for one mask outline (even-odd rule). */
function maskFunction(name, points) {
  const count = points.length;
  return `bool ${name}(vec2 p){const vec2 v[${count}]=vec2[${count}](${points.map(vec2Text).join(',')});
bool inside=false;for(int i=0,j=${count - 1};i<${count};j=i++){
if((v[i].y>p.y)!=(v[j].y>p.y)&&p.x<(v[j].x-v[i].x)*(p.y-v[i].y)/(v[j].y-v[i].y)+v[i].x)inside=!inside;}
return inside;}`;
}

/** Combined mask condition of a layer, with its helper functions. */
function maskCondition(prefix, masks) {
  const active = masks.filter((mask) => mask.mode !== 'n');
  if (!active.length) return { functions: [], condition: 'true' };
  const functions = active.map((mask, index) => maskFunction(`${prefix}_m${index}`, mask.points));
  let condition = active[0].mode === 'a' ? 'false' : 'true';
  active.forEach((mask, index) => {
    const test = `${mask.inverted ? '!' : ''}${prefix}_m${index}(l.xy)`;
    if (mask.mode === 'a') condition = `(${condition}||${test})`;
    if (mask.mode === 's') condition = `(${condition}&&!${test})`;
    if (mask.mode === 'i') condition = `(${condition}&&${test})`;
  });
  return { functions, condition };
}

/** Statements leaving the layer's premultiplied colour at layer pixel `l.xy` in `c`. */
function sampleStatements(layer) {
  const [w, h] = [number(layer.width), number(layer.height)];
  const input = (y) => `INPUT${layer.slot + 1}(vec2(l.x/${w},${y}))`;
  switch (layer.source) {
    case 'solid':
      return `vec4 c=vec4(${layer.color.map(number).join(',')},1.0);`;
    case 'premultiplied':
      return `vec4 c=${input(`1.0-l.y/${h}`)};`;
    case 'straight':
      return `vec4 c=shr_straight(${input(`1.0-l.y/${h}`)});`;
    case 'opaque':
      return `vec4 c=vec4(${input(`1.0-l.y/${h}`)}.rgb,1.0);`;
    case 'stacked':
      // Colour in the top half of the frame, coverage as grey in the bottom half.
      return `vec4 c=${input(`1.0-l.y/${h}`)};float m=${input(`0.5-l.y/${h}`)}.r;c=vec4(c.rgb*m,m);`;
    default:
      throw Error(`Unknown layer source ${layer.source}`);
  }
}

/**
 * Stage source for a composition. `layers` are bottom-first records with `slot` (input
 * index), `source`, size and masks; their animated values are `param_L<k>_*` defines.
 */
export function compositionSource({ layers, width, height }) {
  const zoom = (width * 50) / 36;
  const functions = [];
  const blocks = layers.map((layer, k) => {
    const blend = blends[layer.blend];
    if (!blend) throw unsupported(`unsupported-script:layout-blend-${layer.blend}`);
    const prefix = `shr_L${k}`;
    const mask = maskCondition(prefix, layer.masks);
    functions.push(...mask.functions);
    const v = (name) => `param_L${k}_${name}`;
    const camera = `vec3(${number(width)},${number(height)},${layer.is3d ? number(zoom) : '0.0'})`;
    // A stacked video layer shows its colour half; the coverage half is not drawn.
    const shown = layer.source === 'stacked' ? layer.height / 2 : layer.height;
    const size = `vec2(${number(layer.width)},${number(shown)})`;
    return `if(${v('on')}){vec3 l=shr_toLayer(q,${v('a')},${v('p')},${v('s')},${v('r')},${v('o')},${camera});
if(l.z>0.0&&shr_inside(l.xy,${size})&&${mask.condition}){${sampleStatements(layer)}
vec4 s=c*${v('op')};vec4 d=acc;acc=${blend};}}`;
  });
  return `${helpers}${functions.join('\n')}
vec4 FUNCNAME(vec2 tc){
vec2 q=vec2(tc.x*${number(width)},(1.0-tc.y)*${number(height)});
vec4 acc=vec4(0.0);
${blocks.join('\n')}
return acc;}`;
}
