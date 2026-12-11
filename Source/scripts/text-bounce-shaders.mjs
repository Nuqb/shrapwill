// Sample the original current-frame and prior-frame motion at a requested playhead time.
// This reproduces the host's direction memory on a seek as well as continuous playback.
export const titleSpline = `
float titleSpline(vec4 points,float p) {
  p=clamp(p,0.,1.);
  float low=0.,high=1.;
  for(int i=0;i<18;i++){
    float t=(low+high)*.5, a=1.-t;
    float x=3.*a*a*t*points.x+3.*a*t*t*points.z+t*t*t;
    if(x<p) low=t;else high=t;
  }
  float t=(low+high)*.5,a=1.-t;
  return 3.*a*a*t*points.y+3.*a*t*t*points.w+t*t*t;
}`;

const incoming = '83CA4ADD-E67B-4250-BC36-187E2498BE7C';
const outgoing = '46A6DB4C-8811-4676-9CD8-6EB16F92E401';
export const usesBounce = (guid) => guid === incoming || guid === outgoing;

const inOffset = `float titleOffset(float p) {
  if(p<.8){
    float t=p/.8, up=1.03/1.06;
    float s=t<=up?t/up*1.03:1.03-.03*(t-up)/(1.-up);
    return 1.1*(1.-s);
  }
  float t=(p-.8)/.2;
  return -1.1*.02*(t<=.5?t*2.:2.-2.*t);
}`;
const outOffset = `float titleOffset(float p){
  if(p<.2){float t=p/.2;return .03*sin(t*3.14159)*(1.-t);}
  return 1.5*(p-.2)/.8;
}`;
export function bounceShader(config, source) {
  const isIn = config.GUID.toUpperCase() === incoming;
  const curve = isIn ? 'vec4(.54,.88,.65,.97)' : 'vec4(.55,.68,.94,.56)';
  const prefix =
    titleSpline +
    '\n' +
    (isIn ? inOffset : outOffset) +
    `
float titlePhase(float seconds){return titleSpline(${curve},seconds/max(u_total_time,0.00001));}
float titleDirection(){
  float delta=titleOffset(titlePhase(u_global_time))-titleOffset(titlePhase(max(0.,u_global_time-1./u_frame_rate)));
  return ${isIn ? '(delta>0.?1.:-1.)' : '(delta>0.?-1.:1.)'};
}
#define param_mdirY titleDirection()
#define param_tNorm titlePhase(u_global_time)
#define param_uvShiftY titleOffset(param_tNorm)
#define param_iCenterX 0.5
#define param_iCenterY (param_mdirY>0.?${isIn ? '1.05:-0.15' : '-0.15:1.05'})
#define param_stretchCutoff 0.76
#define param_uStretchP clamp((param_tNorm-.2)/.8,0.,1.)
#define param_nsamples 10
`;
  const body = source.replace(/customize_in\s+vec2\s+vUV\s*;/, '').replace(/\bvUV\b/g, 'tc');
  return {
    kind: 'text_fx_' + config.GUID.replaceAll('-', '').toLowerCase(),
    name: config.NAME,
    status: 'shader',
    family: 'title-animation',
    utility: true,
    sceneInputs: 1,
    textures: [],
    preamble: prefix,
    body,
  };
}
