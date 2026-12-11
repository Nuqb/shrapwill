import { glyphTables, linePasses } from './text-line-shaders.mjs';

// Source titles arrive as styled RGBA layers. Determine the connected ink runs
// on each text line once, so the motion follows proportional widths and spacing.
const columns = {
  size: [256, 64],
  inputs: [0, -3],
  body: `vec4 FUNCNAME(vec2 tc){
  vec4 line=INPUT2(vec2(.5,tc.y));
  float x=mix(line.x,line.y,tc.x);
  ivec2 s=textureSize(inputA,0);
  int bottom=int(ceil(line.w*float(s.y)));
  float a=0.;
  for(int y=int(line.z*float(s.y));y<bottom;y++){
    a=max(a,INPUT1(vec2(x,(float(y)+.5)/float(s.y))).a);
    if(a>.01)break;
  }
  return vec4(a);
}`,
};
const cells = {
  size: [128, 64],
  format: 'rgba16f',
  inputs: [-4, -3],
  body: `vec4 FUNCNAME(vec2 tc){
  int target=int(tc.x*128.),count=0;
  vec4 line=INPUT2(vec2(.5,tc.y));vec2 cell=vec2(0.);
  bool previous=false;
  for(int k=0;k<=256;k++){
    bool covered=k<256 && INPUT1(vec2((float(k)+.5)/256.,tc.y)).a>.01;
    if(covered&&!previous){if(count==target)cell.x=float(k)/256.;count++;}
    if(!covered&&previous&&count-1==target)cell.y=float(k)/256.;
    previous=covered;
  }
  return vec4(mix(vec2(line.x),vec2(line.y),cell),float(count),0.);
}`,
};
const shaderHeader = `
float rand1(float i){return fract(sin(i*12.9898)*43758.5453);}
vec4 over(vec4 a,vec4 b){return a+b*(1.-a.a);}
vec2 turn(vec2 xy,float r){float s=sin(r),c=cos(r);return vec2(c*xy.x-s*xy.y,s*xy.x+c*xy.y);}
vec4 ink(vec2 uv,vec4 cell){
  if(any(lessThan(uv,cell.xy))||any(greaterThan(uv,cell.zw)))return vec4(0.);
  return INPUT1(uv);
}
vec4 glyph(vec2 tc,vec4 cell,vec2 delta,vec2 scale,float angle){
  vec2 center=(cell.xy+cell.zw)*.5,dims=max(cell.zw-cell.xy,1./iResolution);
  vec2 xy=(tc-center-delta*dims)*iResolution;
  vec2 uv=center+turn(xy,-angle)/max(scale,vec2(.002))/iResolution;
  return ink(uv,cell);
}
`;
export function glyphStage(motion, direction, helpers = '') {
  const body =
    shaderHeader +
    helpers +
    `
  vec4 FUNCNAME(vec2 tc){
    float p=clamp(u_global_time/max(u_total_time-1./u_frame_rate,1./u_frame_rate),0.,1.);
    ${direction === 'in' ? 'if(p>=.99999)return INPUT1(tc);if(p<=.00001)return vec4(0.);' : direction === 'out' ? 'if(p<=.00001)return INPUT1(tc);if(p>=.99999)return vec4(0.);' : ''}
    vec4 line=INPUT2(vec2(.5,tc.y));
    float row=(floor(clamp((line.z+line.w)*.5,0.,.999)*64.)+.5)/64.;
    line=INPUT2(vec2(.5,row));
    int count=int(INPUT3(vec2(.5/128.,row)).z+.5);
    if(count==0)return vec4(0.);
    vec4 result=vec4(0.);
    for(int index=0;index<min(count,128);index++){
      vec2 run=INPUT3(vec2((float(index)+.5)/128.,row)).xy;
      vec4 cell=vec4(run.x,line.z,run.y,line.w);
      float rank=float(index)/max(1.,float(count-1));
      float order=(float(index)+.5)/float(count);
      float q=clamp(p*1.65-rank*.65,0.,1.);
      float h=max(line.w-line.z,1./iResolution.y);
      float seed=float(index+1);
      vec2 scale=vec2(1.),delta=vec2(0.);
      float angle=0.,alpha=1.;
      vec4 color=vec4(0.);
      ${motion}
      result=over(color,result);
    }
    return result;
  }`;
  return { body, inputs: [0, -3, -5] };
}

export const glyphLayout = [...linePasses, columns, cells];

export function glyphPasses(motion, direction) {
  return glyphTables([...glyphLayout, glyphStage(motion, direction)], glyphLayout.length);
}

const draw = 'color=glyph(tc,cell,delta,scale,angle)*alpha;';
const phase = '6.2831853*p';
function typeWithCursor(bounds, tint) {
  return `int currentGlyph=min(int(p*float(count+1)),count);
    if(index<currentGlyph)color=ink(tc,cell);
    if(index==currentGlyph){
      vec4 rect=${bounds};
      if(all(greaterThanEqual(tc,rect.xy))&&all(lessThanEqual(tc,rect.zw)))color=${tint};
    }`;
}
export const glyphMotions = {
  text_in_New_Year_Typewriter_Text: typeWithCursor(
    'vec4(cell.x,cell.y-.10*h,cell.z,cell.w+.10*h)',
    'over(ink(tc,cell),vec4(.95,.09,.025,1.))',
  ),
  text_in_Preview_Typing_Effect_1: typeWithCursor(
    'vec4(cell.x,cell.y-.12*h,cell.x+max(1./iResolution.x,.045*h*iResolution.y/iResolution.x),cell.w+.12*h)',
    'vec4(1.)',
  ),
  text_in_retro_typewriter: typeWithCursor(
    'vec4(cell.x,cell.w,cell.z,cell.w+max(1./iResolution.y,.065*h))',
    'vec4(1.)',
  ),
  text_loop_Sway_1:
    `float halfCycle=p*2.;float warped=(floor(halfCycle)+smoothstep(0.,1.,fract(halfCycle)))*.5;
    angle=radians(20.)*cos(warped*6.28);delta.x=sin(angle)*.35;` + draw,
  text_loop_Floating_01:
    `delta.x=.03*sin(12.56637*p+6.2831853*rand1(seed*12.9898));delta.y=.05*sin(6.2831853*p+6.2831853*rand1(seed*78.233));angle=radians(5.)*sin(6.2831853*p+6.2831853*rand1(seed*39.346));` +
    draw,
  text_loop_Palpitation_01:
    `float t=fract(p*3.+float(index%3)/3.);scale.y=1.+(.12+.18*rand1(seed))*sin(3.141593*t);delta.y=(scale.y-1.)*.5;` +
    draw,
  text_loop_Text_Zoom:
    `float t=.5+.5*cos(${phase}+float(index)*3.14159);scale=vec2(mix(.57,1.2,t));delta.y=(scale.y-1.)*.25;` +
    draw,
  text_loop_Fade_Type: `float t=.5+.5*cos(${phase}-rank*4.);color=ink(tc,cell);color.rgb=mix(color.rgb,vec3(.81,.76,1.)*color.a,t*.35);color*=.77+.23*t;`,
  text_loop_Wobble_Wave_01:
    `float wave=sin(${phase}+rank*4.7);delta.y=.15*wave;angle=.16*cos(${phase}+rank*4.7);scale.y=1.+.12*wave;` +
    draw,
  text_loop_Letter_Follow_01: `float hot=1.-smoothstep(.0,.17,abs(order-p));scale=vec2(1.+hot*.25);color=glyph(tc,cell,delta,scale,angle);color.rgb=mix(vec3(.275),vec3(1.,1.,.50),hot)*color.a;`,
  text_loop_Word_Pop:
    `float t=fract(p+.12);scale=vec2(1.+.55*sin(t*3.14159)*exp(-4.*t));delta.y=-.12*sin(6.28318*t)*exp(-3.*t);` +
    draw,
  text_in_Citrus_Pop: `float t=clamp(p*float(count+1)-float(index),0.,1.);scale=vec2(.7+.3*t+.32*sin(t*3.14159));color=glyph(tc,cell,delta,scale,angle)*smoothstep(0.,.15,t);color.rgb=mix(mix(vec3(.94,.35,.03),vec3(.59,.92,.02),t),color.rgb/max(.001,color.a),smoothstep(.5,1.,t))*color.a;`,
  text_in_Neon_Flame: `float t=clamp(p*float(count+1)-float(index),0.,1.);scale.y=1.+.23*(1.-t);color=glyph(tc,cell,delta,scale,angle)*smoothstep(0.,.12,t);color.rgb=mix(mix(vec3(1.,.08,.0),vec3(1.,.63,.0),t),color.rgb/max(.001,color.a),smoothstep(.52,1.,t))*color.a;`,
  text_in_Light_Up_1: `float t=clamp(p*float(count+2)-float(index),0.,1.);color=ink(tc,cell)*smoothstep(.0,.35,t);color.rgb+=vec3(.35)*color.a*sin(3.14159*t);`,
  text_in_Blur_Random_In: `float t=clamp(p*2.-rand1(seed),0.,1.);for(int k=-4;k<=4;k++){vec2 off=vec2(float(k)*.035*h*(1.-t));color+=ink(tc+off,cell)/9.;}color*=t;`,
  text_in_Phantom_Possession_01: `float r=1.-q;for(int k=0;k<5;k++){float trail=float(k)/4.;color+=glyph(tc,cell,vec2(trail*r*1.25,trail*r*-.25),vec2(1.+trail*r*.22),0.)*.20;}color*=q;`,
  text_in_Ghost_Merge_01: `float r=1.-q;for(int k=-2;k<=2;k++){color+=glyph(tc,cell,vec2(float(k)*r*(.6+rank),0.),vec2(1.+r*.4),0.)*.2;}color*=smoothstep(0.,.22,q);`,
  text_in_Blur_Shrink: `scale=vec2(1.+(1.-q)*1.5);for(int k=-3;k<=3;k++)color+=glyph(tc+float(k)*.022*h*(1.-q),cell,vec2(0.),scale,0.)/7.;color*=q;`,
  text_in_Slot_Shuffle_1: `float t=smoothstep(0.,1.,q);float n=fract(3.*t+rand1(seed)*(1.-t));delta.y=n;vec4 a=glyph(tc,cell,delta,scale,0.),b=glyph(tc,cell,delta-vec2(0.,1.),scale,0.);color=over(a,b)*step(line.z,tc.y)*step(tc.y,line.w)*smoothstep(0.,.15,q);`,
  text_out_Random_Bounce_Text:
    `float t=clamp(p*1.8-rand1(seed)*.8,0.,1.);delta.y=sin(t*6.28318)*.8+t*t*2.3;angle=(rand1(seed+3.)-.5)*t;alpha=1.-t;` +
    draw,
  text_out_Wave_1:
    `float t=clamp(p*1.8-(1.-rank)*.8,0.,1.);delta.y=sin(t*4.5)*1.1;angle=.45*sin(t*4.);alpha=1.-t;` +
    draw,
  text_out_Letter_Echo_1: `float t=clamp(p*1.8-(1.-rank)*.8,0.,1.);for(int k=0;k<4;k++){float d=float(k)/3.;color+=glyph(tc,cell,vec2(-t*d*.9,0.),vec2(1.+d*t*1.9),0.)*(1.-t)*.25;}`,
  text_loop_Eye_Follow_1:
    `float yaw=.45*sin(${phase}),pitch=.23*sin(${phase}*2.);scale=vec2(cos(yaw),cos(pitch));delta=vec2(.28*sin(yaw),.32*sin(pitch))*(1.+rank*.3);` +
    draw,
};
