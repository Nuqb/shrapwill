import { parameters } from './source-resources.mjs';
import { boundsPasses, blurPasses } from './text-material-shaders.mjs';
import { beam } from './source-stage-kernels.mjs';
import { titleSpline } from './text-bounce-shaders.mjs';

const wipe = 'A8850BCE-9623-4CA4-A3C5-35290E2C3814';
const ghost = '37878C47-D4E1-4F9E-BCF4-31E5B870608B';
const glitch = '952062E5-8D7C-4242-8674-80F903313BD7';
const drift = '6003D531-53A3-49A6-BAFD-D11276289857';
const pixel = '0B0BA126-1F25-4163-9380-DC84C56C3B1D';
const shadow = '84AC335A-4357-4CAB-9C71-62E82AA445D0';
const trail = 'FBCC5234-F758-3661-E34C-3B772BE29CD8';
export const usesTitleBounds = (guid, name) =>
  [wipe, ghost, glitch, drift, pixel, shadow, trail].includes(guid) || /Neon Spin/i.test(name);

export function boundedTitleProgram(config, source) {
  source = source.replace(/\bsample\b/g, 'titleSample');
  const box = 'INPUT4(vec2(0.5))';
  const span = 'max(u_total_time-1./u_frame_rate,1./u_frame_rate)';
  const phase = 'clamp(u_global_time/' + span + ',0.,1.)';
  const isSpin = /Neon Spin/i.test(config.NAME);
  const bindings = {
    RBoxTopLeft: box + '.xw',
    RBoxTopRight: box + '.zw',
    RBoxBottomRight: box + '.zy',
    RBoxBottomLeft: box + '.xy',
    uTextLeft: box + '.x',
    uTextRight: box + '.z',
    uOutSize: 'iResolution',
    uTrailStopL: '0.05',
    uTrailStopR: '0.95',
    transformMatrix4: 'mat4(1.)',
    uDraw: '1',
    uMinX: '(2.*' + box + '.x-1.)',
    uMaxX: '(2.*' + box + '.z-1.)',
    uMinY: '(1.-2.*' + box + '.w)',
    uMaxY: '(1.-2.*' + box + '.y)',
    uProgress:
      '(param_AnimationDuration>' +
      span +
      '?clamp(u_global_time/' +
      span +
      ',0.,1.):fract(u_global_time/max(0.001,param_AnimationDuration)))',
    uPass: 'step(1.,' + phase + ')',
    uCenterX: '((' + box + '.x+' + box + '.z)*.5)',
    uCenterY: '((' + box + '.y+' + box + '.w)*.5)',
    uAxUX: '((' + box + '.z-' + box + '.x)*.5*iResolution.x)',
    uAxUY: '0.',
    uAxVX: '0.',
    uAxVY: '((' + box + '.w-' + box + '.y)*.5*iResolution.y)',
    textCenter: '((' + box + '.xy+' + box + '.zw)*.5)',
    uAngle: isSpin ? 'spinAngle(' + phase + ')' : '0.',
    uFocal: '(.97*min(iResolution.x,iResolution.y))',
    uDropK: 'smoothstep(.70,.80,' + phase + ')',
    uOpacity: '(1.-smoothstep(.90,1.,' + phase + '))',
    uGlow: '(smoothstep(0.,.04,' + phase + ')*(1.-smoothstep(.62,.70,' + phase + ')))',
  };
  if (config.GUID.toUpperCase() === pixel) bindings.uProgress = phase;
  const prefix =
    parameters(config).preamble +
    (isSpin
      ? '\nfloat spinAngle(float p){float u=p/.36,w=(p-.36)/.30;return radians(p<.36?360.*(u*.65+(1.-(1.-u)*(1.-u))*.35):p<.66?360.+25.*sin(3.1415926*w)*(1.-.3*w):0.);}\n'
      : '');
  function stage(step, inputs) {
    const body =
      prefix +
      '\n' +
      source.replace(/PREFIX\((\w+)\)/g, (original, key) =>
        key === 'uStep' ? String(step) : (bindings[key] ?? original),
      );
    return { body, inputs: [...inputs, -2] };
  }
  const passes = [...boundsPasses];
  if (config.GUID.toUpperCase() === trail) {
    const prog =
      'titleSpline(vec4(.19,.25,.51,.93),clamp(u_global_time/max(u_total_time,.0001),0.,1.))';
    const layer = (step, inputs) => ({
      inputs: [...inputs, -2],
      body:
        titleSpline +
        '\n' +
        source
          .replaceAll('PREFIX(textCenter)', '(INPUT5(vec2(.5)).xy+INPUT5(vec2(.5)).zw-1.)')
          .replaceAll('PREFIX(uStep)', String(step))
          .replaceAll('PREFIX(iPro)', prog),
    });
    passes.push(...[1, 2, 3].map((n) => layer(n, [0, 0, 0, 0])), layer(4, [0, -3, -4, -5]));
    const blur = beam(0, 6, { eclosion: 'int(30.*pow(1.-' + prog + ',.4))', size: [548, 308] });
    passes.push(
      ...blur.passes.map((p) => ({ ...p, body: titleSpline + '\n' + p.body })),
      layer(5, [0, -6, -8, 0]),
      layer(6, [-8, -9, 0, 0]),
    );
  } else if (config.GUID.toUpperCase() === ghost)
    passes.push(stage(0, [0, 0, 0]), stage(2, [-3, -3, -3]), stage(1, [0, -3, -4]));
  else if (isSpin)
    passes.push(
      stage(0, [0, 0, 0]),
      ...blurPasses(-3, 3, 'clamp((INPUT2(vec2(.5)).w-INPUT2(vec2(.5)).y)*4.8,1.6,3.2)'),
      stage(1, [-3, -9, 0]),
    );
  else passes.push(stage(0, [0, 0, 0]));
  return {
    kind: 'text_fx_' + config.GUID.replaceAll('-', '').toLowerCase(),
    family: 'title-animation',
    utility: true,
    name: config.NAME,
    status: 'shader',
    sceneInputs: 1,
    textures: [],
    preamble: '',
    body: passes.at(-1).body,
    passes,
  };
}
