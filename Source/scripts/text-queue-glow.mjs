import { glyphLayout, glyphStage } from './text-glyph-shaders.mjs';
import { glyphTables } from './text-line-shaders.mjs';
import { blurPasses } from './text-material-shaders.mjs';

function sourceFunction(script, name) {
  const body = script.match(new RegExp('^(?:float|void) ' + name + '\\([^]*?^}', 'm'))?.[0];
  if (!body) throw Error('Missing title animation function ' + name);
  return body;
}

// Record the character offset for each line and the full title's character count.
const lineOrder = {
  size: [1, 64],
  format: 'rgba16f',
  inputs: [-3, -5],
  body: `vec4 FUNCNAME(vec2 tc){
    float previous=-1.,before=0.,total=0.;
    vec4 current=INPUT1(vec2(.5,tc.y));
    for(int i=0;i<64;i++){
      float y=(float(i)+.5)/64.;
      vec4 line=INPUT1(vec2(.5,y));
      float row=(floor(clamp((line.z+line.w)*.5,0.,.999)*64.)+.5)/64.;
      if(row==previous)continue;
      previous=row;
      float count=INPUT2(vec2(.5/128.,row)).z;
      if(line.z>current.z+.002)before+=count;
      total+=count;
    }
    return vec4(before,total,0.,1.);
  }`,
};

function gradientFunction(value) {
  const [count, ...values] = value.split(/[,;]/).map(Number);
  if (count < 2 || values.length !== count * 2 || !values.every(Number.isFinite))
    throw Error('Invalid title glow gradient ' + value);
  const colors = [],
    stops = [];
  for (let i = 0; i < values.length; i += 2) {
    const rgb = [16, 8, 0].map((shift) => ((values[i] >> shift) & 255) + '.0');
    colors.push('vec3(' + rgb.join(',') + ')/255.');
    stops.push((values[i + 1] / 100).toFixed(8));
  }
  const code = ['vec3 tint=' + colors[0] + ';'];
  for (let i = 1; i < count; i++)
    code.push(
      `tint=mix(tint,${colors[i]},clamp((y-${stops[i - 1]})/(${stops[i]}-${stops[i - 1]}),0.,1.));`,
    );
  return 'vec3 gradient(float y){' + code.join('\n') + 'return tint;}';
}

function glowStages(script, gradient) {
  const helpers =
    ['mixk', 'evalCharm'].map((n) => sourceFunction(script, n)).join('\n') +
    gradientFunction(gradient);
  const paint = (halo) => {
    const motion = `vec2 orderInfo=INPUT4(vec2(.5,row)).xy;
      float t=.5*(p*orderInfo.y-orderInfo.x-float(index));
      float ox,oy,sc,cover,glow;
      evalCharm(t,ox,oy,sc,cover,glow);
      float size=max(cell.z-cell.x,h);
      color=glyph(tc,cell,vec2(0.,-oy*size/h),vec2(sc),0.)*cover;
      vec3 tint=gradient(clamp((tc.y-cell.y)/h,0.,1.));
      ${halo ? 'color=vec4(tint*color.a,color.a)*glow;' : 'color.rgb=mix(color.rgb,tint*color.a,glow);'}`;
    const stage = glyphStage(motion, halo ? '' : 'in', helpers);
    stage.inputs.push(-6);
    return stage;
  };
  const passes = [...glyphLayout, lineOrder, paint(false), paint(true)];
  passes.push(...blurPasses(-8, 8, '0.95'));
  passes.push({
    inputs: [-7, -14],
    body: `vec4 FUNCNAME(vec2 tc){
      vec4 ink=INPUT1(tc),blur=INPUT2(tc);
      float halo=min(1.,1.05*pow(blur.a,.88))*(1.-ink.a);
      return ink+vec4(blur.rgb/max(blur.a,.00001),1.)*halo;
    }`,
  });
  return glyphTables(passes, 6);
}

function queueStages(script, duration) {
  const helpers = ['queueTilt', 'wrappedCenter', 'slotCover', 'sideCover']
    .map((name) => sourceFunction(script, name))
    .join('\n');
  const stage = glyphStage(
    `float cycles=u_global_time/min(max(.001,${duration.toFixed(6)}),max(1./u_frame_rate,u_total_time-1./u_frame_rate));
    vec2 first=INPUT3(vec2(.5/128.,row)).xy,last=INPUT3(vec2((float(count)-.5)/128.,row)).xy;
    float width=max(first.y-first.x,1./iResolution.x);
    float left=(first.x+first.y)*.5-width;
    float span=(last.x+last.y)*.5+width-left;
    float center=(cell.x+cell.z)*.5;
    // The 100 layout-pixel displacement in the swatch is 0.7 capital heights.
    float travel=cycles*.7*h*iResolution.y/iResolution.x;
    float moved=wrappedCenter(center,travel,left-width,span);
    float rad=radians(queueTilt(cycles,index));
    for(int copy=0;copy<2;copy++){
      float x=moved+float(copy)*span;
      vec2 pivot=vec2(x,(cell.y+cell.w)*.5-.35*h);
      vec2 uv=pivot+turn((tc-pivot)*iResolution,-rad)/iResolution;
      uv.x+=center-x;
      float edge=min(tc.x-left,left+span-tc.x);
      color+=ink(uv,cell)*sideCover(x,left,span,width)*smoothstep(0.,.3*width,edge);
    }`,
    '',
    helpers,
  );
  return glyphTables([...glyphLayout, stage], glyphLayout.length);
}

export function queueOrGlow(config, script) {
  const gradient = config.PARAMS?.find((p) => p.NAME === 'GlowColor');
  let passes;
  if (gradient && script.includes('void evalCharm(')) passes = glowStages(script, gradient.DEFAULT);
  else if (config.GUID === 'ABB28022-AF5F-4727-B3CD-41CFF3E8A98A')
    passes = queueStages(script, config.PARAMS.find((p) => p.NAME === 'AnimationDuration').DEFAULT);
  else return;
  return {
    kind: 'text_fx_' + config.GUID.replaceAll('-', '').toLowerCase(),
    name: config.NAME,
    family: 'title-animation',
    implementation: 'reference-reconstruction',
    utility: true,
    status: 'shader',
    sceneInputs: 1,
    textures: [],
    passes,
    preamble: '',
    body: passes.at(-1).body,
  };
}
