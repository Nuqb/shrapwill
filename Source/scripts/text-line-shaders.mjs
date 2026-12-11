import { parameters } from './source-resources.mjs';

// The render graph turns fixed-size targets in portrait projects. Keep the
// glyph tables in logical row/column order in both orientations.
export function glyphTables(passes, tableCount) {
  const coordinates =
    'vec2 tableUV(vec2 p){return originalResolution.x>originalResolution.y?p:p.yx;}';
  return passes.map((stage, index) => {
    let body = stage.body;
    const wrappers = [];
    stage.inputs.forEach((input, slot) => {
      if (input >= 0 || -input > tableCount) return;
      const sampler = 'INPUT' + (slot + 1);
      body = body.replaceAll(sampler + '(', 'table' + slot + '(');
      wrappers.push(`vec4 table${slot}(vec2 p){return ${sampler}(tableUV(p));}`);
    });
    if (index < tableCount) {
      body = body.replace('FUNCNAME(vec2 tc)', 'readTable(vec2 tc)');
      body += '\nvec4 FUNCNAME(vec2 tc){return readTable(tableUV(tc));}';
    }
    return { ...stage, body: [coordinates, ...wrappers, body].join('\n') };
  });
}

// Each horizontal strip records the first and last covered pixel. Merge
// adjacent nonempty strips to recover separate bounds for each line of ink.
const strips = {
  size: [32, 256],
  format: 'rgba16f',
  inputs: [0],
  body: `vec4 FUNCNAME(vec2 tc){
    ivec2 s=textureSize(inputA,0);
    vec2 grid=vec2(32.,256.), tile=floor(tc*grid);
    ivec2 lo=ivec2(floor(tile*vec2(s)/grid));
    ivec2 hi=max(lo+1,ivec2(floor((tile+1.)*vec2(s)/grid)));
    vec2 span=vec2(1.,0.);
    for(int y=lo.y;y<hi.y;y++)for(int x=lo.x;x<hi.x;x++){
      if(INPUT1((vec2(x,y)+.5)/vec2(s)).a>0.){
        span=min(span,vec2(float(x)/float(s.x),-float(x+1)/float(s.x)));
      }
    }
    return vec4(span,0.,1.);
  }`,
};
const rows = {
  size: [1, 256],
  format: 'rgba16f',
  inputs: [-1],
  body: `vec4 FUNCNAME(vec2 tc){
    vec2 span=vec2(1.,0.);
    for(int x=0;x<32;x++)span=min(span,INPUT1(vec2((float(x)+.5)/32.,tc.y)).xy);
    return vec4(span,0.,1.);
  }`,
};
const lines = {
  size: [1, 256],
  format: 'rgba16f',
  inputs: [-2],
  body: `vec4 FUNCNAME(vec2 tc){
    int row=int(tc.y*256.);
    vec2 span=INPUT1(tc).xy;
    if(span.x>=-span.y){
      for(int distance=1;distance<256;distance++){
        int lower=row-distance,upper=row+distance;
        if(lower>=0){vec2 v=INPUT1(vec2(.5,(float(lower)+.5)/256.)).xy;if(v.x < -v.y){row=lower;span=v;break;}}
        if(upper<256){vec2 v=INPUT1(vec2(.5,(float(upper)+.5)/256.)).xy;if(v.x < -v.y){row=upper;span=v;break;}}
      }
    }
    vec2 vertical=vec2(float(row),float(row+1))/256.;
    for(int signY=-1;signY<=1;signY+=2){
      for(int y=row+signY;y>=0&&y<256;y+=signY){
        vec2 r=INPUT1(vec2(.5,(float(y)+.5)/256.)).xy;
        if(r.x>=-r.y)break;
        span=min(span,r);
        vertical=vec2(min(vertical.x,float(y)/256.),max(vertical.y,float(y+1)/256.));
      }
    }
    return vec4(span.x,-span.y,vertical);
  }`,
};
export const linePasses = [strips, rows, lines];

export function lineWipe(config, fragment) {
  const body =
    parameters(config).preamble +
    '\n' +
    fragment
      .replace('customize_in vec2 vUV;', '')
      .replace('vec2 uv = vUV;', 'vec2 uv = tc; vec2 extent=INPUT3(vec2(.5,tc.y)).xy;')
      .replaceAll('PREFIX(uStep)', '0')
      .replaceAll('PREFIX(uLineProgress)', '(u_global_time/max(u_total_time,.0001))')
      .replaceAll('PREFIX(uLineLeft)', 'extent.x')
      .replaceAll('PREFIX(uLineRight)', 'extent.y');
  return {
    kind: 'text_fx_' + config.GUID.replaceAll('-', '').toLowerCase(),
    family: 'title-animation',
    utility: true,
    name: config.NAME,
    status: 'shader',
    sceneInputs: 1,
    textures: [],
    preamble: '',
    body,
    passes: glyphTables([...linePasses, { body, inputs: [0, 0, -3] }], linePasses.length),
  };
}
