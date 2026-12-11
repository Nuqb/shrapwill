import { creativeEffectShader } from './creativeEffects';
import { revealShader } from './transitions';
import { motionShader } from './motionTransitions';
import { effectShader } from './effects';
import { blendShader } from './blend';
import type { Clip } from '../../types';

export function needsEffectProgram(clip: Clip) {
  const p = clip.props;
  return !!(
    clip.transition ||
    p.effectStyle ||
    p.mosaic ||
    p.rgbSplit ||
    p.shake ||
    p.mirror ||
    p.wave ||
    p.vignette ||
    p.scanlines ||
    p.grade?.vignetteSettings?.[3] ||
    p.grade?.sharpen ||
    p.cornerRadius ||
    p.video?.motionBlurEnabled ||
    (p.blendMode && p.blendMode !== 'normal')
  );
}

const pictureInputs = `
    precision highp float; precision highp sampler3D;
    in vec2 uv; uniform sampler2D source; uniform sampler3D lut; uniform float opacity;
    uniform sampler2D clipMask; uniform int masked; out vec4 color;
    vec4 gradeSample(vec4 c) {
      vec3 p=c.rgb*(16./17.)+vec3(.5/17.);
      return vec4(texture(lut,p).rgb,c.a);
    }
    float maskAlpha(){
      if(masked==0) return 1.;
      vec2 size=vec2(textureSize(clipMask,0));
      return texture(clipMask,vec2(gl_FragCoord.x/size.x,1.-gl_FragCoord.y/size.y)).a;
    }`;

const plainPicture = `#version 300 es
    ${pictureInputs}
    void main(){vec4 c=gradeSample(texture(source,uv));color=vec4(c.rgb,c.a*opacity*maskAlpha());}`;

function compile(gl: WebGL2RenderingContext, kind: number, source: string) {
  const shader = gl.createShader(kind)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader) || 'Preview shader failed';
    gl.deleteShader(shader);
    throw Error(message);
  }
  return shader;
}

export function createPictureProgram(gl: WebGL2RenderingContext, effects = true) {
  const vertex = compile(
    gl,
    gl.VERTEX_SHADER,
    `#version 300 es
    layout(location=0) in vec2 position;layout(location=1) in vec2 texcoord;out vec2 uv;out vec2 framePoint;
    void main(){uv=texcoord;framePoint=position;gl_Position=vec4(position,0.,1.);}`,
  );
  const fragment = compile(
    gl,
    gl.FRAGMENT_SHADER,
    !effects
      ? plainPicture
      : `#version 300 es
    ${pictureInputs}
    uniform float effectStrength;uniform float sharpen;
    ${revealShader}
    ${creativeEffectShader}
    ${effectShader}
    const vec2 sharpenOffsets[5]=vec2[5](vec2(0.),vec2(1.,0.),vec2(-1.,0.),vec2(0.,1.),vec2(0.,-1.));
    vec4 effectSample(vec2 point){
      // One effect evaluation site keeps the driver from inlining the entire effect chain
      // separately for each neighbor. Neutral sharpening only samples the center.
      int taps=sharpen>0.?5:1;
      vec2 pixel=1./vec2(textureSize(source,0));
      vec4 c=vec4(0.);
      vec3 neighbors=vec3(0.);
      for(int i=0;i<taps;i++) {
        vec4 sampleColor=rawEffectSample(point+sharpenOffsets[i]*pixel);
        if(i==0) c=sampleColor; else neighbors+=sampleColor.rgb;
      }
      if(effectStrength<1.) c=mix(texture(source,point),c,effectStrength);
      if(sharpen>0.) c.rgb=clamp(c.rgb+sharpen*(4.*c.rgb-neighbors),0.,1.);
      return gradeSample(c);
    }
    ${motionShader}
    in vec2 framePoint;
    uniform int transformSamples;
    uniform mat3 blurSamples[32];
    uniform vec2 blurFlip;
    uniform vec3 roundedPicture;
    float roundedAlpha(vec2 point) {
      if (roundedPicture.z <= 0.) return 1.;
      vec2 size=roundedPicture.xy;
      float radius=roundedPicture.z;
      vec2 corner=max(vec2(0.),abs(point-.5)*size-size*.5+radius);
      return clamp(radius+.5-length(corner),0.,1.);
    }
    vec4 transformedSample() {
      bool blur=transformSamples>1;
      vec4 total=vec4(0.);
      for (int i=0;i<max(1,transformSamples);i++) {
        vec2 tex=uv;
        if (blur) {
          vec2 point=(blurSamples[i]*vec3(framePoint,1.)).xy;
          if (any(lessThan(point,vec2(0.))) || any(greaterThan(point,vec2(1.)))) continue;
          tex=cropRect.xy+mix(point,1.-point,blurFlip)*cropRect.zw;
        }
        vec4 c=motionSample(tex);
        c.a*=roundedAlpha((tex-cropRect.xy)/cropRect.zw)*revealAlpha(tex);
        if (!blur) return c;
        total+=vec4(c.rgb*c.a,c.a);
      }
      return vec4(total.rgb/max(total.a,0.00001),total.a/float(transformSamples));
    }
    ${blendShader}
    void main(){vec4 c=transformedSample();
    color=vec4(applyBlend(c.rgb),c.a*opacity*maskAlpha());}`,
  );
  const program = gl.createProgram()!;
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    throw Error('Could not initialize preview renderer');
  }
  return program;
}
